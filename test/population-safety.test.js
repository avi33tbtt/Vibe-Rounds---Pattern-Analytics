// Row PP8 safety tests: who may delete a population, what reaches SQL, what a delete leaves behind. In-memory stores and a fake owner pool;
// the PostgreSQL part needs SMOKE_DATABASE_URL (throwaway database). Run: node --test test/population-safety.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { audit } = require('../security.js');
const { createApp } = require('../server.js');
const D = require('../population-delete');
const { hashRow, GENESIS } = audit.pure;

const quiet = { log() {}, warn() {}, error() {} };
const ENV = { ADMIN_EMAIL: 'admin@example.org', ADMIN_PASSWORD: 'a very long password' };
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

function stores() {
  const rows = [], users = [], sessions = new Map();
  const auditStore = {
    async init() {},
    async append(r) { const prev = rows.length ? rows[rows.length - 1].row_hash : GENESIS; rows.push({ id: rows.length + 1, prev_hash: prev, row_hash: hashRow(prev, r), ...JSON.parse(JSON.stringify(r)) }); },
    async list() { return rows.slice().reverse(); }, async facets() { return { actions: [], actors: [] }; }, async chain(a, l) { return rows.filter((r) => r.id > a).slice(0, l); }
  };
  const authStore = {
    async init() {}, async purgeExpired() {}, async countUsers() { return users.length; },
    async findByEmail(e) { return users.find((u) => u.email === e) || null; },
    async createUser({ email, hash, role }) { users.push({ id: users.length + 1, email, password_hash: hash, role, is_active: true }); return users.length; },
    async setPassword() {}, async touchLogin() {},
    async createSession({ tokenHash, userId }) { sessions.set(tokenHash, userId); },
    async findSession(th) { const u = users.find((x) => x.id === sessions.get(th)); return u && u.is_active ? { id: u.id, email: u.email, role: u.role } : null; },
    async deleteSession(th) { sessions.delete(th); }, async deleteUserSessions() {}
  };
  return { rows, users, auditStore, authStore };
}

// An owner pool with two batches of one group and the reserved EMR feed. It records every statement.
function ownerPool(seen = []) {
  const client = {
    async query(sql, params) {
      const t = sql.trim(); seen.push(t);
      if (/^(BEGIN|COMMIT|ROLLBACK|DROP|DELETE|SELECT pg_advisory)/.test(t)) return { rows: [] };
      if (t.startsWith('INSERT INTO population_deleted')) return { rows: [{ id: 9, deleted_at: 't' }] };
      if (sql.includes("c.relkind = 'r' AND left(")) return { rows: [{ batch: 'demo_1' }, { batch: 'demo_2' }, { batch: 'emr' }] };
      if (sql.includes('relname = ANY')) return { rows: ['fhir_patient_demo_1', 'fhir_patient_demo_2'].filter((n) => params[0].includes(n)).map((name) => ({ name, kind: 'r' })) };
      if (sql.includes('FROM batch_summary')) return { rows: [{ n: 0 }] };
      return { rows: [{ n: 7 }] };
    },
    release() {}
  };
  return { seen, connect: async () => client, query: client.query };
}

async function boot(pool, readonly) {
  const m = stores();
  const app = createApp({ auditStore: m.auditStore, authStore: m.authStore, getPool: () => pool, env: { ...ENV }, logger: quiet });
  app.locals.readonly = readonly || null;
  await app.locals.security.ready();
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const login = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: ENV.ADMIN_EMAIL, password: ENV.ADMIN_PASSWORD }) });
  const cookie = login.headers.getSetCookie()[0].split(';')[0];
  const call = async (method, p, body) => {
    const r = await fetch(base + p, { method, headers: { cookie, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, json: await r.json().catch(() => ({})) };
  };
  return { ...m, call, flush: () => app.locals.security.audit.flush(), close: () => srv.close() };
}

test('a reviewer and an ordinary user cannot see the delete plan or delete: 403, nothing reaches the database, the refusal is audited', async () => {
  const pool = ownerPool(), ro = { seen: [], async query(s) { this.seen.push(s); return { rows: [] }; } };
  const t = await boot(pool, ro);
  try {
    for (const role of ['reviewer', 'user']) {
      t.users[0].role = role;
      const a = await t.call('GET', '/api/populations/group:demo/delete-plan');
      const b = await t.call('DELETE', '/api/populations/group:demo', { confirm: 'group:demo' });
      assert.deepStrictEqual([a.status, b.status], [403, 403], role);
    }
    assert.deepStrictEqual([pool.seen, ro.seen], [[], []], 'no statement ran on either pool');
    await t.flush();
    const denied = t.rows.filter((r) => r.outcome === 'denied' && /^population\.delete/.test(r.action));
    assert.strictEqual(denied.length, 4, 'every refusal is in the audit log, with the route\'s own action');
  } finally { t.close(); }
});

test('an admin can delete; the audit entry holds the key and counts, never the confirm text; the read-only pool is never used', async () => {
  const pool = ownerPool(), ro = { seen: [], async query(s) { this.seen.push(s); return { rows: [] }; } };
  const t = await boot(pool, ro);
  try {
    assert.strictEqual((await t.call('DELETE', '/api/populations/group:demo', { confirm: 'group:other' })).status, 400);
    assert.ok(!pool.seen.length, 'a wrong confirm ran no SQL');
    const r = await t.call('DELETE', '/api/populations/group:demo', { confirm: 'group:demo' });
    assert.deepStrictEqual([r.status, r.json.success, r.json.tombstone_id], [200, true, 9]);
    assert.deepStrictEqual(ro.seen, [], 'the delete never touches the read-only pool');
    await t.flush();
    const e = t.rows.find((x) => x.action === 'population.delete');
    assert.ok(e, 'population.delete is audited');
    const text = JSON.stringify(e.details);
    assert.ok(text.includes('group:demo') && !/confirm/i.test(JSON.stringify(e)), 'the key is recorded, the confirm text is not');
    assert.ok(Object.values(e.details).every((v) => typeof v === 'number' || typeof v === 'string' && v.length < 40), 'scalar counts and the key only');
  } finally { t.close(); }
});

test('with no owner pool (read-only deployment) the delete routes answer 503 and run nothing', async () => {
  const ro = { seen: [], async query(s) { this.seen.push(s); return { rows: [] }; } };
  const t = await boot(null, ro);
  try {
    assert.strictEqual((await t.call('DELETE', '/api/populations/group:demo', { confirm: 'group:demo' })).status, 503);
    assert.strictEqual((await t.call('GET', '/api/populations/group:demo/delete-plan')).status, 503);
    assert.deepStrictEqual(ro.seen, []);
  } finally { t.close(); }
  const grants = read('db-readonly.sql').split('\n').filter((l) => /^\s*GRANT/i.test(l) && /pa_readonly/.test(l)).join('\n');
  assert.ok(!/INSERT|UPDATE|DELETE|TRUNCATE|DROP|ALL PRIVILEGES/i.test(grants.replace(/GRANT (CONNECT|USAGE|SELECT)/gi, '')), 'the read-only role is only granted connect, usage and select');
});

test('bad and reserved names never reach SQL text; a refused delete runs no DROP, DELETE or INSERT', async () => {
  const bad = ['', 'demo', 'batch:', "batch:x'; DROP TABLE users;--", 'group:a b', 'batch:Demo_1', 'batch:../x', 'group:demo\nDROP', null, 7, 'batch:' + 'a'.repeat(300)];
  for (const k of bad) {
    const pool = ownerPool();
    const r = await D.remove(pool, k, 'admin@example.org', { busy: () => false });
    assert.strictEqual(r.ok, false, String(k));
    assert.ok(['BAD_KEY', 'NO_POPULATION'].includes(r.refused.code), `${k}: refused (a long but well-formed name is simply unknown; the route also caps the length)`);
    if (r.refused.code === 'BAD_KEY') assert.deepStrictEqual(pool.seen, [], `${k}: a malformed key runs no SQL at all, not even BEGIN`);
    assert.ok(!pool.seen.some((s) => /DROP|DELETE|INSERT/.test(s)) && !pool.seen.join('\n').includes('users'), `${k}: nothing changed`);
  }
  for (const [k, code] of [['batch:emr', 'RESERVED'], ['group:emr', 'RESERVED'], ['batch:nope', 'NO_POPULATION']]) {
    const pool = ownerPool(), r = await D.remove(pool, k, 'admin@example.org', { busy: () => false });
    assert.strictEqual(r.refused.code, code, k);
    assert.ok(!pool.seen.some((s) => /^(DROP|DELETE|INSERT)/.test(s)), `${k}: no write`);
  }
});

test('a delete touches only the batch tables, views and summaries: never a pattern, evidence or run table, and never the tombstone except to add a row', async () => {
  const pool = ownerPool();
  assert.strictEqual((await D.remove(pool, 'group:demo', 'admin@example.org', { busy: () => false })).ok, true);
  const writes = pool.seen.filter((s) => /^(DROP|DELETE|INSERT|UPDATE|TRUNCATE|ALTER)/.test(s));
  assert.ok(writes.length > 3);
  for (const w of writes) {
    assert.ok(!/\bpa_|pa_pattern|pa_evidence|pa_run|users|sessions|audit/i.test(w), `untouched: ${w.split('\n')[0]}`);
    assert.ok(/^DROP VIEW IF EXISTS cce_[a-z0-9_]+$|^DROP TABLE IF EXISTS fhir_[a-z_]+_[a-z0-9_]+$|^DELETE FROM batch_summary WHERE batch = ANY|^INSERT INTO population_deleted /.test(w.split('\n')[0]) || /^INSERT INTO population_deleted/.test(w), `allowed statement: ${w.split('\n')[0]}`);
    assert.ok(!/CASCADE/i.test(w), 'no CASCADE: a drop never takes another object with it');
  }
  const src = read('population-delete.js').replace(/\/\/.*$/gm, '');
  assert.ok(!/(DROP|DELETE FROM|TRUNCATE|UPDATE)[^`'\n]*\bpa_/.test(src), 'the module never names a pattern table in a write');
});

test('the tombstone is append-only: guarded by triggers, and remove only inserts into it', () => {
  const ddl = D.STATEMENTS.join('\n');
  assert.ok(/BEFORE UPDATE OR DELETE ON population_deleted FOR EACH ROW/.test(ddl) && /BEFORE TRUNCATE ON population_deleted/.test(ddl));
  const src = read('population-delete.js').replace(/\/\/.*$/gm, '');
  assert.ok(!/(UPDATE|DELETE FROM|TRUNCATE)\s+population_deleted/.test(src), 'no write to the tombstone but an insert');
});

const url = process.env.SMOKE_DATABASE_URL;
test('PostgreSQL: after a delete the tombstone cannot be changed, and no other batch or table is touched', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const { Pool } = require('pg');
  const { createSchema } = require('../schema');
  const { ddlFor } = require('../fhir-tables');
  const { viewSql } = require('../cce');
  const pool = new Pool({ connectionString: url });
  const base = `psaf${process.pid}`, a = `${base}_1`, b = `${base}_2`;
  try {
    await pool.query('CREATE TABLE IF NOT EXISTS batch_summary (batch text NOT NULL, kind text NOT NULL, dataset_hash text NOT NULL, payload jsonb NOT NULL, computed_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (batch, kind))');
    await pool.query('CREATE TABLE IF NOT EXISTS pa_safety_probe (id int)');
    await pool.query('DELETE FROM pa_safety_probe'); await pool.query('INSERT INTO pa_safety_probe VALUES (1)');
    await D.register(createSchema()).run(pool);
    for (const x of [a, b]) { for (const sql of ddlFor(x)) await pool.query(sql); await pool.query(viewSql(x)); }
    const r = await D.remove(pool, `batch:${a}`, 'admin@example.org', { busy: () => false });
    assert.strictEqual(r.ok, true);
    for (const sql of ['UPDATE population_deleted SET deleted_by = \'x\'', 'DELETE FROM population_deleted', 'TRUNCATE population_deleted']) await assert.rejects(pool.query(sql), /append-only/, sql);
    assert.strictEqual((await pool.query('SELECT count(*)::int AS n FROM pa_safety_probe')).rows[0].n, 1, 'an unrelated pa_ table is untouched');
    assert.strictEqual((await pool.query('SELECT to_regclass($1) AS t', [`fhir_patient_${b}`])).rows[0].t !== null, true, 'the other batch is still there');
    const refused = await D.remove(pool, `batch:${base}_1`, 'admin@example.org', { busy: () => false });
    assert.strictEqual(refused.refused.code, 'NO_POPULATION', 'the same population cannot be deleted twice');
  } finally {
    await pool.query('DROP TABLE IF EXISTS pa_safety_probe').catch(() => {});
    for (const r of (await pool.query('SELECT tablename FROM pg_tables WHERE tablename LIKE $1 OR tablename LIKE $2', [`%\\_${a}`, `%\\_${b}`])).rows) await pool.query(`DROP TABLE ${r.tablename} CASCADE`);
    await pool.end();
  }
});
