// VibeRounds Pattern Analytics: in-memory job registry for heavy work (row PJ1, TRACKER rule 10).
// A job has an owner, a state (running, done, failed, cancelled, lost), progress done of total, a step name, a masked partial result and a result.
// - Owner-scoped: get and cancel answer null for anyone but the owner, the same as for an unknown id.
// - No record values in progress: the step is one of the names the job declared when it was created, never free text; an error is a short code, never a message.
// - Partials and results must hold counts and labels only (batch-summary.js checkPayload). Small-cell masking is the caller's job and happens before.
// - Caps: running jobs per owner and stored jobs in total. Finished jobs expire after `ttlMs`; a running job that reports nothing for `staleMs` fails as STALLED.
// - Memory only. A restart empties it; an id from an earlier start is answered as `lost` (ids carry the boot id of the process that made them).
// Self-test: node jobs.js --selftest
'use strict';

const crypto = require('crypto');
const { checkPayload } = require('./batch-summary');

class JobError extends Error { constructor(code, message) { super(message); this.name = 'JobError'; this.code = code; } }

const NAME = /^[a-z][a-z0-9_-]{0,39}$/;
const CODE = /^[A-Z][A-Z0-9_]{0,39}$/;
const ID = /^([0-9a-f]{8})-[0-9a-f]{16}$/;
const FINISHED = Object.freeze(['done', 'failed', 'cancelled']);

function createJobs({ ttlMs = 30 * 60 * 1000, staleMs = 15 * 60 * 1000, maxRunningPerOwner = 3, maxTotal = 200, now = Date.now } = {}) {
  const boot = crypto.randomBytes(4).toString('hex');
  const jobs = new Map();

  function sweep() {
    const t = now();
    for (const [id, j] of jobs) {
      if (j.state === 'running' && t - j.updated >= staleMs) { j.state = 'failed'; j.error = 'STALLED'; j.updated = t; }
      else if (j.state !== 'running' && t - j.updated >= ttlMs) jobs.delete(id);
    }
  }
  function running(id) { const j = jobs.get(id); return j && j.state === 'running' ? j : null; }
  const snapshot = (j) => ({
    id: j.id, kind: j.kind, state: j.state, done: j.done, total: j.total, step: j.step, partial: j.partial,
    result: j.state === 'done' ? j.result : null, error: j.error, created_at: new Date(j.created).toISOString(), updated_at: new Date(j.updated).toISOString()
  });

  // steps: the only names progress may report. total: units of work (0 when unknown yet).
  function create({ owner, kind, steps = [], total = 0 }) {
    if (!owner || typeof owner !== 'string') throw new JobError('BAD_JOB', 'A job needs an owner');
    if (!NAME.test(kind || '') || !steps.length || !steps.every((s) => NAME.test(s))) throw new JobError('BAD_JOB', 'A job needs a kind and step names');
    if (!Number.isInteger(total) || total < 0) throw new JobError('BAD_JOB', 'Total must be a whole number');
    sweep();
    if ([...jobs.values()].filter((j) => j.owner === owner && j.state === 'running').length >= maxRunningPerOwner) throw new JobError('JOB_LIMIT_USER', 'Too many jobs running for this user');
    if (jobs.size >= maxTotal) {   // make room: oldest finished first
      const old = [...jobs.values()].filter((j) => j.state !== 'running').sort((a, b) => a.updated - b.updated)[0];
      if (old) jobs.delete(old.id); else throw new JobError('JOB_LIMIT_TOTAL', 'Too many jobs on the server');
    }
    const id = `${boot}-${crypto.randomBytes(8).toString('hex')}`, t = now();
    jobs.set(id, { id, owner, kind, steps: [...steps], state: 'running', done: 0, total, step: steps[0], partial: null, result: null, error: null, created: t, updated: t });
    return id;
  }

  // The worker calls these. Each returns false once the job is no longer running (cancelled, stalled, finished): the worker should stop.
  function progress(id, { done, total, step } = {}) {
    const j = running(id);
    if (!j) return false;
    if (step !== undefined) { if (!j.steps.includes(step)) throw new JobError('BAD_STEP', 'Unknown step'); j.step = step; }
    if (total !== undefined) { if (!Number.isInteger(total) || total < 0) throw new JobError('BAD_JOB', 'Total must be a whole number'); j.total = total; }
    if (done !== undefined) { if (!Number.isInteger(done) || done < 0 || (j.total && done > j.total)) throw new JobError('BAD_JOB', 'Done must be a whole number up to the total'); j.done = done; }
    j.updated = now();
    return true;
  }
  function partial(id, masked) { const j = running(id); if (!j) return false; checkPayload(masked); j.partial = JSON.parse(JSON.stringify(masked)); j.updated = now(); return true; }
  function finish(id, result) { const j = running(id); if (!j) return false; checkPayload(result); j.result = JSON.parse(JSON.stringify(result)); j.state = 'done'; if (j.total) j.done = j.total; j.updated = now(); return true; }
  function fail(id, code) { const j = running(id); if (!j) return false; j.state = 'failed'; j.error = CODE.test(code || '') ? code : 'JOB_FAILED'; j.updated = now(); return true; }
  const shouldStop = (id) => !running(id);

  // The owner's views.
  function get(id, owner) {
    sweep();
    const j = jobs.get(id);
    if (j) return j.owner === owner ? snapshot(j) : null;
    const m = ID.exec(String(id));
    return m && m[1] !== boot ? { id, state: 'lost' } : null;   // made before the last restart; everything else is simply not found
  }
  function cancel(id, owner) {
    sweep();
    const j = jobs.get(id);
    if (!j || j.owner !== owner) return null;
    if (j.state === 'running') { j.state = 'cancelled'; j.updated = now(); }   // the worker sees it on its next call
    return snapshot(j);
  }

  return { create, progress, partial, finish, fail, shouldStop, get, cancel, sweep, size: () => jobs.size, FINISHED };
}

module.exports = { createJobs, JobError };

function selftest() {
  const assert = require('assert');
  let t = 1000;
  const J = createJobs({ now: () => t, ttlMs: 100, staleMs: 500, maxRunningPerOwner: 2, maxTotal: 3 });
  const a = J.create({ owner: 'u1', kind: 'cascade-test', steps: ['load', 'count'], total: 10 });
  assert.deepStrictEqual([J.get(a, 'u1').state, J.get(a, 'u1').done, J.get(a, 'u1').total, J.get(a, 'u1').step], ['running', 0, 10, 'load']);
  assert.strictEqual(J.get(a, 'u2'), null);                                   // owner only
  assert.ok(J.progress(a, { done: 4, step: 'count' }));
  assert.throws(() => J.progress(a, { step: 'patient 7 has HbA1c 9' }), /Unknown step/);
  assert.ok(J.partial(a, { counts: [3, 1] }));
  assert.throws(() => J.partial(a, { rows: [{ patient_id: 'p1' }] }), /counts and labels only/);
  assert.strictEqual(J.get(a, 'u1').result, null);                            // no result before done
  assert.ok(J.finish(a, { total: 9 }));
  assert.deepStrictEqual([J.get(a, 'u1').state, J.get(a, 'u1').done, J.get(a, 'u1').result], ['done', 10, { total: 9 }]);
  assert.strictEqual(J.progress(a, { done: 1 }), false);                      // finished: the worker is told to stop
  const b = J.create({ owner: 'u1', kind: 'x', steps: ['s'] });
  assert.strictEqual(J.cancel(b, 'u2'), null);
  assert.strictEqual(J.cancel(b, 'u1').state, 'cancelled');
  assert.strictEqual(J.shouldStop(b), true);
  const c = J.create({ owner: 'u1', kind: 'x', steps: ['s'] }), d = J.create({ owner: 'u1', kind: 'x', steps: ['s'] });
  assert.throws(() => J.create({ owner: 'u1', kind: 'x', steps: ['s'] }), (e) => e.code === 'JOB_LIMIT_USER');
  assert.ok(J.fail(c, 'cannot read'), 'a bad code becomes a safe one'); assert.strictEqual(J.get(c, 'u1').error, 'JOB_FAILED');
  t += 200; J.sweep(); assert.strictEqual(J.get(a, 'u1'), null);              // expired
  t += 600; assert.strictEqual(J.get(d, 'u1').error, 'STALLED');             // silent too long
  const other = createJobs().create({ owner: 'u1', kind: 'x', steps: ['s'] });
  assert.deepStrictEqual(J.get(other, 'u1'), { id: other, state: 'lost' });   // made by another start of the server
  assert.strictEqual(J.get('nonsense', 'u1'), null);
  console.log('jobs.js selftest: ok');
}

if (require.main === module && process.argv.includes('--selftest')) { try { selftest(); } catch (e) { console.error(e); process.exit(1); } }
