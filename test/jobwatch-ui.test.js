// Row PJ4 tests: the watchJob progress widget in index.html. A fake page and a fake fetch; timers are injected. Run: node --test test/jobwatch-ui.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const code = html.slice(html.indexOf('// BEGIN:watchjob'), html.indexOf('// END:watchjob'));

class El {
  constructor(tag) { this.tag = tag; this.kids = []; this.on = {}; this.attrs = {}; this.hidden = false; this.disabled = false; this._text = ''; this.max = 1; this.value = 0; }
  get textContent() { return this._text + this.kids.map((k) => k.textContent).join(''); }
  set textContent(v) { this._text = String(v); this.kids = []; }
  appendChild(k) { this.kids.push(k); return k; }
  addEventListener(n, f) { this.on[n] = f; }
  setAttribute(k, v) { this.attrs[k] = v; }
  removeAttribute(k) { if (k === 'value') this.value = null; }
}
const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });
const tick = () => new Promise((r) => setImmediate(r));

// `answers` is a list used in order (the last repeats); a function answer may throw to fake a network error.
function start(answers, opts = {}) {
  const calls = [], timers = [], done = [], partials = [];
  const queue = [...answers];
  const fetch = async (u, init) => { calls.push([u, init && init.method]); const a = queue.length > 1 ? queue.shift() : queue[0]; if (a instanceof Error) throw a; return a; };
  const window = {}, document = { createElement: (t) => new El(t) };
  const setTimeoutF = (f, ms) => { timers.push([f, ms]); return timers.length; };
  new Function('window', 'document', 'fetch', 'setTimeout', 'clearTimeout', code)(window, document, fetch, setTimeoutF, () => {});
  const w = window.watchJob('abcd1234-0123456789abcdef', (j) => done.push(j), { onPartial: (p) => partials.push(p), ...opts });
  const [bar, text, cancel] = w.el.kids;
  const next = async () => { const t = timers.pop(); t[0](); await tick(); await tick(); return t[1]; };
  return { w, bar, text, cancel, calls, timers, done, partials, next };
}
const job = (state, extra = {}) => reply(200, { success: true, job: { id: 'x', kind: 'cascade-test', state, done: 0, total: 0, step: 'load', partial: null, error: null, ...extra } });

test('the code parses, writes text only and polls the encoded job id', async () => {
  assert.ok(code.includes('window.watchJob') && !/innerHTML|insertAdjacentHTML|eval\(/.test(code));
  const t = start([job('running', { done: 3, total: 10 })]);
  await tick(); await tick();
  assert.deepStrictEqual(t.calls[0], ['/api/jobs/abcd1234-0123456789abcdef', undefined]);
  assert.deepStrictEqual([t.w.el.attrs.role, t.text.attrs.role, t.cancel.tag], ['group', 'status', 'button']);
});

test('running: shows the step and "n of N", moves the bar, keeps polling, passes the masked partial on', async () => {
  const t = start([job('running', { done: 4, total: 10, step: 'count-steps', partial: { counts: ['<5'] } }), job('running', { done: 7, total: 10, step: 'count-steps' })], { interval: 250 });
  await tick(); await tick();
  assert.deepStrictEqual([t.text.textContent, t.bar.max, t.bar.value], ['count steps: 4 of 10', 10, 4]);
  assert.deepStrictEqual(t.partials, [{ counts: ['<5'] }]);
  assert.strictEqual(await t.next(), 250);
  assert.deepStrictEqual([t.text.textContent, t.bar.value], ['count steps: 7 of 10', 7]);
  assert.strictEqual(t.done.length, 0);
});

test('no total yet: an indeterminate bar and "working"', async () => {
  const t = start([job('running', { done: 0, total: 0 })]);
  await tick(); await tick();
  assert.deepStrictEqual([t.bar.value, t.text.textContent], [null, 'load: working']);
});

test('done: the bar is full, Cancel is hidden, onDone gets the job once, polling stops', async () => {
  const t = start([job('running', { done: 1, total: 2 }), job('done', { done: 2, total: 2, result: { patients: '<5' } })]);
  await tick(); await tick(); await t.next();
  assert.deepStrictEqual([t.text.textContent, t.bar.value, t.cancel.hidden, t.done.length, t.done[0].state, t.done[0].result], ['Done.', 1, true, 1, 'done', { patients: '<5' }]);
  assert.strictEqual(t.timers.length, 0, 'no more polling');
});

test('failed, cancelled and lost each end with their own message', async () => {
  for (const [state, extra, msg] of [['failed', { error: 'STALLED' }, 'Failed (STALLED).'], ['cancelled', {}, 'Cancelled.'], ['lost', {}, 'The server was restarted, so this job was lost. Start it again.']]) {
    const t = start([reply(200, { success: true, job: { id: 'x', state, ...extra } })]);
    await tick(); await tick();
    assert.deepStrictEqual([t.text.textContent, t.done.map((j) => j.state), t.cancel.hidden], [msg, [state], true], state);
  }
});

test('Cancel posts to the cancel route once, shows "Cancelling" and leaves the outcome to the next poll', async () => {
  const t = start([job('running', { done: 1, total: 5 }), job('cancelled')]);
  await tick(); await tick();
  t.cancel.on.click(); t.cancel.on.click();
  await tick();
  assert.deepStrictEqual(t.calls.filter((c) => c[1] === 'POST'), [['/api/jobs/abcd1234-0123456789abcdef/cancel', 'POST']]);
  assert.deepStrictEqual([t.cancel.disabled, t.text.textContent], [true, 'Cancelling...']);
  await t.next();
  assert.deepStrictEqual([t.text.textContent, t.done.map((j) => j.state)], ['Cancelled.', ['cancelled']]);
});

test('an unknown job (404) ends as missing; three failed reads in a row end as unreachable, one failure is retried', async () => {
  const m = start([reply(404, { code: 'NO_JOB' })]);
  await tick(); await tick();
  assert.deepStrictEqual([m.done[0].state, m.text.textContent], ['missing', 'This job does not exist any more.']);
  const flaky = start([new Error('net'), job('running', { done: 1, total: 4 }), new Error('net'), new Error('net'), new Error('net')]);
  await tick(); await tick(); assert.strictEqual(flaky.done.length, 0);
  await flaky.next(); assert.strictEqual(flaky.text.textContent, 'load: 1 of 4', 'recovered, and the count of failures starts again');
  await flaky.next(); await flaky.next(); assert.strictEqual(flaky.done.length, 0);
  await flaky.next();
  assert.deepStrictEqual([flaky.done.map((j) => j.state), flaky.text.textContent], [['unreachable'], 'The job could not be read. It may still be running.']);
  const server = start([reply(500, {})]);
  await tick(); await tick(); await server.next(); await server.next();
  assert.deepStrictEqual(server.done.map((j) => j.state), ['unreachable']);
});

test('stop() ends polling without calling onDone; a name or message from the server is only ever text', async () => {
  const t = start([job('running', { done: 1, total: 2, step: 'a' })]);
  await tick(); await tick();
  t.w.stop(); await t.next();
  assert.strictEqual(t.done.length, 0);
  const x = start([reply(200, { success: true, job: { state: 'failed', error: '<img src=x onerror=1>' } })]);
  await tick(); await tick();
  assert.strictEqual(x.text.textContent, 'Failed (<img src=x onerror=1>).');   // shown as text; the server only sends a short code anyway
});
