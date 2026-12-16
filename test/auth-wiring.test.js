// Row A3f tests: security.js is wired into server.js. In-memory stores, no database. Run: node --test test/auth-wiring.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { audit } = require('../security.js');
const { createApp } = require('../server.js');
const { hashRow, GENESIS } = audit.pure;

const quiet = { log() {}, warn() {}, error() {} };
const ENV = { ADMIN_EMAIL: 'admin@example.org', ADMIN_PASSWORD: 'a very long password' };

function memoryStores() {
  const rows = [], users = [], sessions = new Map();
  const auditStore = {
    async init() {},
    async append(r) { const prev = rows.length ? rows[rows.length - 1].row_hash : GENESIS; rows.push({ id: rows.length + 1, prev_hash: prev, row_hash: hashRow(prev, r), ...JSON.parse(JSON.stringify(r)) }); },
    async list(f, limit) { return rows.slice().reverse().slice(0, limit); },
    async facets() { return { actions: [], actors: [] }; },
    async chain(after, limit) { return rows.filter((r) => r.id > after).slice(0, limit); }
  };
  const authStore = {
    async init() {}, async purgeExpired() {}, async countUsers() { return users.length; },
    async findByEmail(e) { return users.find((u) => u.email === e) || null; },
    async createUser({ email, hash, role }) { users.push({ id: users.length + 1, email, password_hash: hash, role, is_active: true }); return users.length; },
    async setPassword(id, hash) { users.find((u) => u.id === id).password_hash = hash; }, async touchLogin() {},
    async createSession({ tokenHash, userId }) { sessions.set(tokenHash, userId); },
    async findSession(th) { const u = users.find((x) => x.id === sessions.get(th)); return u && u.is_active ? { id: u.id, email: u.email, role: u.role } : null; },
    async deleteSession(th) { sessions.delete(th); },
    async deleteUserSessions(id, except) { for (const [k, v] of sessions) if (v === id && k !== except) sessions.delete(k); }
  };
  return { rows, users, auditStore, authStore };
}

async function boot() {
  const m = memoryStores();
  const app = createApp({ auditStore: m.auditStore, authStore: m.authStore, env: { ...ENV }, logger: quiet });
  await app.locals.security.ready();
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const get = (p, cookie) => fetch(base + p, { redirect: 'manual', headers: cookie ? { cookie } : {} });
  const login = async () => {
    const r = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: ENV.ADMIN_EMAIL, password: ENV.ADMIN_PASSWORD }) });
    assert.strictEqual(r.status, 200);
    return r.headers.getSetCookie()[0].split(';')[0];
  };
  return { ...m, app, base, get, login, close: () => srv.close() };
}

test('signed out: /health and /login are public, the page redirects and the API is closed', async () => {
  const t = await boot();
  try {
    const h = await t.get('/health');
    assert.strictEqual(h.status, 200);
    assert.strictEqual(h.headers.get('x-content-type-options'), 'nosniff');
    const r = await t.get('/');
    assert.ok(r.status === 302 && r.headers.get('location') === '/login');
    const l = await t.get('/login');
    assert.ok(l.status === 200 && (await l.text()).includes('<form'));
    for (const p of ['/api/anything', '/api/audit', '/api/audit/verify']) assert.strictEqual((await t.get(p)).status, 401, p);
  } finally { t.close(); }
});

test('first admin comes from the environment; signed in, the page opens and the audit log is admin only', async () => {
  const t = await boot();
  try {
    assert.ok(t.users.length === 1 && t.users[0].email === ENV.ADMIN_EMAIL && t.users[0].role === 'admin');
    const bad = await fetch(t.base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: ENV.ADMIN_EMAIL, password: 'wrong wrong wrong' }) });
    assert.strictEqual(bad.status, 401);
    const cookie = await t.login();
    const page = await t.get('/', cookie);
    assert.ok(page.status === 200 && (await page.text()).includes('<!-- BEGIN:data -->'));
    assert.strictEqual((await t.get('/api/anything', cookie)).status, 404, 'signed in, an unknown route is a plain 404');
    const a = await t.get('/api/audit', cookie);
    assert.ok(a.status === 200 && Array.isArray((await a.json()).rows));
    t.users[0].role = 'reviewer';
    assert.strictEqual((await t.get('/api/audit', cookie)).status, 403);
    assert.strictEqual((await t.get('/api/audit/verify', cookie)).status, 403);
    t.users[0].role = 'user';
    assert.strictEqual((await t.get('/api/audit', cookie)).status, 403);
  } finally { t.close(); }
});

test('another letter case or a doubled slash is never a way round the gate', async () => {
  const t = await boot();
  try {
    const cookie = await t.login();
    for (const p of ['/API/audit', '/Api/audit', '/api/AUDIT', '//api/audit', '/api//audit']) {
      for (const c of [undefined, cookie]) {
        const r = await t.get(p, c);
        assert.notStrictEqual(r.status, 200, `${p} ${c ? 'signed in' : 'signed out'}`);
        assert.ok(!(await r.text()).includes('"rows"'), `${p} serves no audit rows`);
      }
    }
    assert.strictEqual((await t.get('/API/audit')).status, 404);
    assert.strictEqual((await t.get('/api/AUDIT')).status, 401, 'still inside /api/, so still gated');
  } finally { t.close(); }
});

test('the audit recorder sees what the gate refuses', async () => {
  const t = await boot();
  try {
    await t.get('/api/anything');
    await t.app.locals.security.audit.flush();
    const row = t.rows.find((r) => r.action === 'access.unauthenticated');
    assert.ok(row && row.status === 401 && row.path === '/api/anything');
    assert.ok(t.rows.some((r) => r.action === 'user.create'), 'first admin creation is recorded');
  } finally { t.close(); }
});

test('with no stores (the state until row A5) the app starts, /health works and the gate stays closed', async () => {
  const srv = createApp({ env: {}, logger: quiet }).listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    assert.strictEqual((await fetch(base + '/health')).status, 200);
    assert.strictEqual((await fetch(base + '/', { redirect: 'manual' })).status, 302);
    assert.strictEqual((await fetch(base + '/api/anything')).status, 401);
    const r = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'a@example.org', password: 'whatever whatever' }) });
    assert.strictEqual(r.status, 500, 'nobody can sign in without a database');
    assert.strictEqual((await fetch(base + '/api/anything')).status, 401);
  } finally { srv.close(); }
});
