// VibeRounds Pattern Analytics: server (rows A2, A3f).
// Express 5. /health is public. Everything else sits behind the sign-in gate from security.js (audit recorder first, then
// the gate, then the audit viewer routes). Only /health and the page shell exist so far; the database comes in row A5,
// so until then nobody can sign in and the gate stays closed.
// Self-test:  node server.js --selftest
'use strict';

const path = require('path');
const fs = require('fs');
const express = require('express');
const security = require('./security');

const APP_NAME = 'VibeRounds Pattern Analytics';
const APP_VERSION = require('./package.json').version;
const PAGE = path.join(__dirname, 'index.html');

// Options are for tests and for row A5: `auditStore` and `authStore` replace the database stores (no database needed),
// `getPool` is where A5 plugs in the pool, `env` and `logger` default to the process ones.
function createApp({ auditStore, authStore, getPool = () => null, env = process.env, logger = console } = {}) {
  const app = express();
  app.disable('x-powered-by');
  // Express matches /API/x to the route /api/x by default, but the gate and the audit recorder only look at /api/.
  // Case sensitive routing makes a different spelling a 404 instead of a way round the gate.
  app.set('case sensitive routing', true);

  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'no-referrer');
    next();
  });

  // Order matters (see security.js): the audit recorder FIRST so it also sees what the gate refuses, then the sign-in gate,
  // then the audit viewer routes (they need the gate's req.user), then every other route. No body parser yet: when one is
  // added (row B1) it goes after audit.routes(), so an anonymous request never has its body read.
  const audit = security.audit(app, getPool, { store: auditStore, env, logger });
  const auth = security.auth(app, getPool, { store: authStore, env, logger, audit });
  audit.routes();
  // Row A5 calls `await app.locals.security.ready()` once the database pool exists (creates the tables and the first admin).
  app.locals.security = { audit, auth, ready: async () => { await audit.ready(); await auth.ready(); } };

  app.get('/health', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ ok: true, app: APP_NAME, version: APP_VERSION });
  });

  app.get('/', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.type('html').send(fs.readFileSync(PAGE, 'utf8'));
  });

  return app;
}

function start() {
  require('dotenv').config({ quiet: true });
  const port = Number(process.env.PORT) || 3057;
  const host = process.env.HOST || '127.0.0.1';
  const app = createApp();
  console.warn('No database is wired up yet (row A5): nobody can sign in, so the page and the API stay closed. /health is open.');
  return app.listen(port, host, () => console.log(`${APP_NAME} running at http://${host}:${port}`));
}

async function selftest() {
  const assert = require('assert');
  const quiet = { log() {}, warn() {}, error() {} };
  // the A2 checks run with the module's own development switch (the gate is covered by test/auth-wiring.test.js)
  const srv = createApp({ env: { AUTH_DISABLED: 'true' }, logger: quiet }).listen(0, '127.0.0.1');
  const closed = createApp({ env: {}, logger: quiet }).listen(0, '127.0.0.1');
  await Promise.all([srv, closed].map((x) => new Promise((r) => x.once('listening', r))));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const gated = `http://127.0.0.1:${closed.address().port}`;
  try {
    const h = await fetch(base + '/health');
    assert.strictEqual(h.status, 200);
    const hj = await h.json();
    assert.strictEqual(hj.ok, true);
    assert.strictEqual(hj.version, APP_VERSION);
    const p = await fetch(base + '/');
    assert.strictEqual(p.status, 200);
    assert.ok((await p.text()).includes('<!-- BEGIN:data -->'));
    const n = await fetch(base + '/api/anything');
    assert.strictEqual(n.status, 404, 'no data routes exist yet');
    assert.strictEqual((await fetch(gated + '/health')).status, 200, '/health stays public');
    const g = await fetch(gated + '/', { redirect: 'manual' });
    assert.ok(g.status === 302 && g.headers.get('location') === '/login', 'signed out: / redirects to /login');
    assert.strictEqual((await fetch(gated + '/api/anything')).status, 401, 'signed out: the API is closed');
  } finally {
    srv.close();
    closed.close();
  }
  console.log('server.js selftest: ok');
}

module.exports = { createApp, APP_NAME, APP_VERSION };

if (require.main === module) {
  if (process.argv.includes('--selftest')) selftest().catch((e) => { console.error(e); process.exit(1); });
  else start();
}
