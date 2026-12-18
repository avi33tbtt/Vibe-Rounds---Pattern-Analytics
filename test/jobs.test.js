// Row PJ1 tests: in-memory job registry. Run: node --test test/jobs.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execFileSync } = require('child_process');
const { createJobs } = require('../jobs');

const mk = (o = {}) => { const clock = { t: 1000 }; return { clock, J: createJobs({ now: () => clock.t, ...o }) }; };
const spec = (o = {}) => ({ owner: 'u1', kind: 'cascade-test', steps: ['load', 'count'], total: 4, ...o });

test('selftest passes', () => {
  assert.match(execFileSync('node', [path.join(__dirname, '..', 'jobs.js'), '--selftest']).toString(), /selftest: ok/);
});

test('progress is n of N with a declared step; bad values are refused; the answer never shows the owner', () => {
  const { J } = mk();
  const id = J.create(spec());
  assert.ok(J.progress(id, { done: 2, step: 'count' }));
  const s = J.get(id, 'u1');
  assert.deepStrictEqual([s.state, s.done, s.total, s.step], ['running', 2, 4, 'count']);
  assert.ok(!JSON.stringify(s).includes('u1') && !('owner' in s));
  assert.throws(() => J.progress(id, { done: 5 }), /Done must be/);                 // past the total
  assert.throws(() => J.progress(id, { done: -1 }), /Done must be/);
  assert.throws(() => J.progress(id, { step: 'free text with a value 7.2' }), /Unknown step/);
  assert.throws(() => J.create(spec({ steps: ['ok', 'has space and 7.2'] })), /step names/);
  assert.throws(() => J.create(spec({ owner: '' })), /owner/);
});

test('a masked partial is shown while running; the result only when done; records are refused; stored copies are not shared', () => {
  const { J } = mk();
  const id = J.create(spec());
  const part = { strata: [{ label: 'all', n: 3 }] };
  assert.ok(J.partial(id, part));
  part.strata[0].n = 99;                                                             // the caller changes its object later
  assert.strictEqual(J.get(id, 'u1').partial.strata[0].n, 3);
  assert.strictEqual(J.get(id, 'u1').result, null);
  assert.throws(() => J.partial(id, { x: [{ fhir_resource_id: 'a' }] }), /counts and labels only/);
  assert.throws(() => J.finish(id, 'text'), /object or an array/);
  assert.ok(J.finish(id, { n: 3 }));
  assert.deepStrictEqual([J.get(id, 'u1').state, J.get(id, 'u1').result, J.get(id, 'u1').done], ['done', { n: 3 }, 4]);
});

test('cancel is for the owner; the worker is told to stop; a finished job cannot be cancelled', () => {
  const { J } = mk();
  const id = J.create(spec());
  assert.strictEqual(J.cancel(id, 'u2'), null);
  assert.strictEqual(J.shouldStop(id), false);
  assert.strictEqual(J.cancel(id, 'u1').state, 'cancelled');
  assert.deepStrictEqual([J.shouldStop(id), J.progress(id, { done: 1 }), J.partial(id, {}), J.finish(id, {}), J.fail(id, 'X')], [true, false, false, false, false]);
  assert.strictEqual(J.get(id, 'u1').state, 'cancelled');
  const id2 = J.create(spec());
  J.finish(id2, { n: 1 });
  assert.strictEqual(J.cancel(id2, 'u1').state, 'done');
});

test('caps: running jobs per owner and stored jobs in total; finished jobs make room, running ones do not', () => {
  const { J, clock } = mk({ maxRunningPerOwner: 2, maxTotal: 3 });
  const a = J.create(spec()), b = J.create(spec());
  assert.throws(() => J.create(spec()), (e) => e.code === 'JOB_LIMIT_USER');
  J.create(spec({ owner: 'u2' }));
  assert.throws(() => J.create(spec({ owner: 'u3' })), (e) => e.code === 'JOB_LIMIT_TOTAL');   // three running: nothing to evict
  clock.t += 10; J.finish(a, {});
  const d = J.create(spec({ owner: 'u3' }));                                                    // the finished one made room
  assert.strictEqual(J.get(a, 'u1'), null);
  assert.ok(J.get(d, 'u3') && J.get(b, 'u1'));
  assert.strictEqual(J.size(), 3);
});

test('finished jobs expire after the TTL, silent running jobs stall, and a restart reports lost', () => {
  const { J, clock } = mk({ ttlMs: 100, staleMs: 500 });
  const done = J.create(spec()), silent = J.create(spec()), busy = J.create(spec());
  J.finish(done, {});
  clock.t += 99; assert.ok(J.get(done, 'u1'));
  clock.t += 2; assert.strictEqual(J.get(done, 'u1'), null);
  clock.t += 200; J.progress(busy, { done: 1 });                                               // still reporting
  clock.t += 400;
  assert.deepStrictEqual([J.get(silent, 'u1').state, J.get(silent, 'u1').error, J.get(busy, 'u1').state], ['failed', 'STALLED', 'running']);
  const old = createJobs().create(spec());                                                       // another process start
  assert.deepStrictEqual(J.get(old, 'u1'), { id: old, state: 'lost' });
  assert.strictEqual(J.get('not-an-id', 'u1'), null);
});

test('an error is a short code, never a message that could quote a value', () => {
  const { J } = mk();
  const id = J.create(spec());
  J.fail(id, 'column "value" = 7.2 is bad');
  assert.strictEqual(J.get(id, 'u1').error, 'JOB_FAILED');
  const id2 = J.create(spec());
  J.fail(id2, 'DB_TIMEOUT');
  assert.strictEqual(J.get(id2, 'u1').error, 'DB_TIMEOUT');
});
