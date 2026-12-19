// VibeRounds Pattern Analytics: server (rows A2, A3f).
// Express 5. /health is public. Everything else sits behind the sign-in gate from security.js (audit recorder first, then
// the gate, then the audit viewer routes). Data routes so far: FHIR import (row B1d). At start (row A5d) the server
// makes the database pools, creates the tables and the first admin, and checks the read-only role before it listens.
// Self-test:  node server.js --selftest
'use strict';

const path = require('path');
const fs = require('fs');
const express = require('express');
const security = require('./security');
const db = require('./db');
const { schema } = require('./schema');
require('./registry-schema').register(schema);   // pattern registry tables (row D1)
require('./human-review').register(schema);      // append-only human review decisions (row F1); after the registry: it needs pa_append_only()
require('./ai-review').register(schema);         // append-only AI reviews (row E2a); after the registry: it needs pa_append_only()
require('./run-schema').register(schema);       // pa_run, the run record (row C11a); after the registry: it needs pa_evidence
require('./revalidation-schema').register(schema); // pa_revalidation, append-only comparison of runs (row G2); after the registry
require('./batch-summary').register(schema);     // stored batch summaries (row PF6)
require('./population-delete').register(schema); // deleted-population tombstones (row PP4)

const APP_NAME = 'VibeRounds Pattern Analytics';
const APP_VERSION = require('./package.json').version;
const PAGE = path.join(__dirname, 'index.html');
const CLIENT = path.join(__dirname, 'import-client.js');
const TERM = require('./terminology');

// Counts of the copied demo dictionary, by code system (row B3c). Static data, nothing from the database.
function terminologyStatus() {
  const n = (o) => Object.keys(o).length;
  const bySystem = { snomed: n(TERM.CONDITIONS) + n(TERM.PROCEDURES) + n(TERM.ALLERGENS) + n(TERM.REACTIONS), rxnorm: n(TERM.MEDICATIONS), loinc: n(TERM.LABS), cvx: n(TERM.IMMUNIZATIONS) };
  const systems = Object.keys(TERM.SYSTEMS).map((k) => ({ key: k, uri: TERM.SYSTEMS[k], codes: bySystem[k] || 0 }));
  return { kind: 'demo', label: 'Demo dictionary: representative codes, not a terminology server. Verify codes before any use beyond demos.', systems, total: systems.reduce((a, s) => a + s.codes, 0) };
}

// Options: `auditStore` and `authStore` replace the database stores (tests, no database), `getPool` returns the owner pool, `env` and `logger` default to the process ones.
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
  // Data routes come after the gate and the audit viewer. The import route reads its own body, after its password check.
  require('./import-routes').register(app, { getPool, getReadonly: () => app.locals.readonly, env, logger });
  require('./elements-routes').register(app, { getReadonly: () => app.locals.readonly, logger });
  require('./explorer-routes').register(app, { getReadonly: () => app.locals.readonly, logger });   // GET /api/explorer/patients (row OA1)
  require('./cascade-routes').register(app, { getReadonly: () => app.locals.readonly, getPool, logger });
  require('./discover-routes').register(app, { getReadonly: () => app.locals.readonly, getPool, logger });   // POST /api/discover (row C12c)
  require('./discover-routes').registerRuns(app, { getPool, logger });   // GET /api/runs, GET /api/runs/:id (row C12d)
  require('./revalidate-routes').register(app, { getReadonly: () => app.locals.readonly, getPool, logger });   // POST /api/revalidate (row G2)
  require('./jobs-routes').register(app, { logger });
  require('./populations-routes').register(app, { getReadonly: () => app.locals.readonly, getPool, logger });
  require('./patterns-routes').register(app, { getPool, logger });      // POST/GET /api/patterns, GET /api/patterns/:id (row D4)
  require('./human-review-routes').register(app, { getPool, logger });   // POST /api/patterns/:id/human-review (row F2)
  require('./ai-review-routes').register(app, { getPool, logger });      // POST /api/patterns/:id/ai-preview (row E2c)
  // initDatabase() calls `ready()` once the pool exists (creates the sign-in and audit tables and the first admin).
  app.locals.security = { audit, auth, ready: async () => { await audit.ready(); await auth.ready(); } };

  app.get('/health', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ ok: true, app: APP_NAME, version: APP_VERSION });
  });

  app.get('/', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.type('html').send(fs.readFileSync(PAGE, 'utf8'));
  });

  app.get('/api/terminology/status', (req, res) => {   // read by every signed-in user (app:access)
    res.set('Cache-Control', 'no-store');
    res.json({ success: true, ...terminologyStatus() });
  });

  app.get('/import-client.js', (req, res) => {   // browser helpers for the Import tab: code only, no data
    res.set('Cache-Control', 'no-store');
    res.type('js').send(fs.readFileSync(CLIENT, 'utf8'));
  });

  return app;
}

// Row PERF1: a stored batch keeps the view it was imported with, so a faster view definition only reaches it when the view is made again.
// At start every cce_<batch> view is re-created from the current definition (CREATE OR REPLACE keeps its owner and grants; no data is touched).
// One batch failing is logged by name and skipped: it never stops the server.
async function refreshViews(pool, { logger = console } = {}) {
  const { viewSql } = require('./cce');
  const { validSuffix } = require('./fhir-tables');
  const { BATCHES_SQL } = require('./elements-routes');
  let done = 0, failed = 0;
  for (const { batch } of (await pool.query(BATCHES_SQL)).rows) {
    if (!validSuffix(batch)) continue;
    try { await pool.query(viewSql(batch)); done++; } catch (e) { failed++; logger.warn('View not refreshed for a batch:', e.code || e.name); }
  }
  if (done || failed) logger.log(`Element views refreshed: ${done}${failed ? `, failed: ${failed}` : ''}`);
  return { done, failed };
}

// Order matters: the app's tables, then the sign-in and audit tables, then the read-only check (it needs them to exist).
async function initDatabase(app, pools, { steps = schema, logger = console } = {}) {
  await steps.run(pools.pool);
  await app.locals.security.ready();
  await refreshViews(pools.pool, { logger }).catch((e) => logger.warn('Element views not refreshed:', e.code || e.name));
  await db.verifyReadonly(pools, logger);
  app.locals.readonly = pools.readonly;          // the only pool analytics may use
}

// Listens only after the database is ready, so a failed check never serves a request.
async function start({ env = process.env, Pool, logger = console, app: given, ...stores } = {}) {
  const pools = db.makePools({ env, Pool, logger });
  const app = given || createApp({ getPool: () => pools.pool, env, logger, ...stores });
  try {
    await initDatabase(app, pools, { logger });
  } catch (e) {
    await Promise.allSettled([...new Set([pools.pool, pools.readonly])].map((p) => p.end && p.end()));
    throw e;
  }
  const port = env.PORT === undefined || env.PORT === '' ? 3057 : Number(env.PORT);
  // Render only reaches a server that listens on all interfaces; elsewhere stay local unless HOST says otherwise.
  const host = env.HOST || (env.RENDER ? '0.0.0.0' : '127.0.0.1');
  return new Promise((resolve, reject) => {
    const srv = app.listen(port, host, (err) => {
      if (err) return reject(err);
      logger.log(`${APP_NAME} running at http://${host}:${srv.address().port}`);
      resolve(srv);
    });
  });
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

module.exports = { createApp, initDatabase, refreshViews, start, APP_NAME, APP_VERSION };

if (require.main === module) {
  if (process.argv.includes('--selftest')) selftest().catch((e) => { console.error(e); process.exit(1); });
  else {
    require('dotenv').config({ quiet: true });
    // Owner's choice (2026-12-18, synthetic data only): off unless the environment or .env sets it. db.js still fails closed by itself.
    process.env.REQUIRE_READONLY ??= 'false';
    start().catch((e) => { console.error('Start failed:', e.message); process.exit(1); });
  }
}
