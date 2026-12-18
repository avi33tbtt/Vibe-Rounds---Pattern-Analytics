// VibeRounds Pattern Analytics: timings of the steps of a request (row PF1, plan section 4). Measure before changing anything.
// attach(res, { logger, route }) returns timed(name, fn): runs fn, records its milliseconds under a name, and returns fn's result (errors pass through, still timed).
// The durations go out in the Server-Timing response header (set just before the body is sent) and in one log line per request: route, names and milliseconds only.
// Names are fixed words chosen in code. No record value, patient id, query text or SQL error text is ever put in the header or the log.
// Self-test: node perf.js --selftest
'use strict';

const safe = (name) => String(name).toLowerCase().replace(/[^a-z0-9_-]/g, '_').slice(0, 40) || 'step';
const round = (ms) => Math.round(ms * 10) / 10;

function attach(res, { logger = console, route = 'request', now = () => Number(process.hrtime.bigint()) / 1e6 } = {}) {
  const steps = [], start = now();
  const timed = async (name, fn) => {
    const t0 = now();
    try { return await fn(); } finally { steps.push([safe(name), round(now() - t0)]); }
  };
  const header = () => [...steps, ['total', round(now() - start)]].map(([n, ms]) => `${n};dur=${ms}`).join(', ');
  const json = res.json.bind(res);
  res.json = (body) => { if (!res.headersSent) res.set('Server-Timing', header()); return json(body); };
  res.once('finish', () => logger.log(`perf ${safe(route)} status=${res.statusCode} ${[...steps, ['total', round(now() - start)]].map(([n, ms]) => `${n}=${ms}ms`).join(' ')}`));
  return timed;
}

module.exports = { attach };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  const { EventEmitter } = require('events');
  let tick = 0;
  const now = () => (tick += 10);                                           // every reading is 10 ms later
  const res = Object.assign(new EventEmitter(), { headers: {}, statusCode: 200, headersSent: false, set(k, v) { this.headers[k] = v; }, json(b) { this.body = b; } });
  const lines = [];
  const timed = attach(res, { logger: { log: (l) => lines.push(l) }, route: 'Elements/List', now });
  (async () => {
    assert.strictEqual(await timed('dictionary', async () => 7), 7);       // the result passes through
    await assert.rejects(timed('bad name; x="1"', async () => { throw new Error('secret value'); }), /secret value/);   // errors pass through and are still timed
    res.json({ ok: true });
    assert.deepStrictEqual(res.body, { ok: true });
    assert.strictEqual(res.headers['Server-Timing'], 'dictionary;dur=10, bad_name__x__1_;dur=10, total;dur=50');
    res.emit('finish');
    assert.strictEqual(lines.length, 1);
    assert.ok(/^perf elements_list status=200 dictionary=10ms bad_name__x__1_=10ms total=\d+ms$/.test(lines[0]), lines[0]);
    assert.ok(!lines[0].includes('secret'));
    console.log('perf.js selftest: ok');
  })().catch((e) => { console.error(e); process.exit(1); });
}
