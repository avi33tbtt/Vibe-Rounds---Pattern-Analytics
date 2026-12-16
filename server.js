// VibeRounds Pattern Analytics: server skeleton (row A2).
// Express 5. Only /health and the page shell so far. No data routes, no database, no sign-in yet
// (security.js comes in row A3, the database in row A5).
// Self-test:  node server.js --selftest
'use strict';

const path = require('path');
const fs = require('fs');
const express = require('express');

const APP_NAME = 'VibeRounds Pattern Analytics';
const APP_VERSION = require('./package.json').version;
const PAGE = path.join(__dirname, 'index.html');

function createApp() {
  const app = express();
  app.disable('x-powered-by');

  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'no-referrer');
    next();
  });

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
  return app.listen(port, host, () => console.log(`${APP_NAME} running at http://${host}:${port}`));
}

async function selftest() {
  const assert = require('assert');
  const srv = createApp().listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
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
  } finally {
    srv.close();
  }
  console.log('server.js selftest: ok');
}

module.exports = { createApp, APP_NAME, APP_VERSION };

if (require.main === module) {
  if (process.argv.includes('--selftest')) selftest().catch((e) => { console.error(e); process.exit(1); });
  else start();
}
