// VibeRounds Pattern Analytics: timeline model of one cascade pattern (row R3a, plan CS5 view 3). Pure functions, no database.
// Input: one list per patient of that patient's step results, i.e. matchPatient(events, hypothesis).steps (cascade-match.js).
// - A step is "reached" when its status is 'matched' and it has a date (at.t). "first_occurrence" counts patients with at least one event
//   that fits the step (n_events > 0), reached or not, so a step with too few episodes still shows that something was recorded.
// - Transition share = patients reaching step k / patients who reached step k-1. It describes order of records, never a cause.
// - Gaps between steps come from cascade-intervals.js (whole days only when both dates are day precision or finer; the rest is counted as not measurable).
// - Small cells (PD-10): with mask (the default) every count under 5 becomes "<5", a share is hidden (null) when its numerator or denominator
//   is under 5, and median and quartiles are hidden when fewer than 5 gaps were measured. Pass { mask: false } only for the owner's own signed-in view.
// Self-test: node cascade-timeline.js --selftest
'use strict';
const { summarize } = require('./cascade-intervals');

const MIN_CELL = 5;
const hide = (n, mask) => (mask && n < MIN_CELL ? '<5' : n);
const reached = (s) => !!(s && s.status === 'matched' && s.at && s.at.t);

// perPatientSteps: [[stepResult, ...], ...], all patients with the same number of steps (at least 2).
function timeline(perPatientSteps, opts = {}) {
  const mask = opts.mask !== false;
  if (!Array.isArray(perPatientSteps)) throw new Error('perPatientSteps must be a list');
  const k = perPatientSteps.length ? perPatientSteps[0].length : (Number.isInteger(opts.steps) ? opts.steps : 0);
  if (k < 2) throw new Error('need at least 2 steps');
  for (const p of perPatientSteps) if (!Array.isArray(p) || p.length !== k) throw new Error('every patient needs the same number of steps');
  const n = perPatientSteps.length;
  const reach = Array(k).fill(0), first = Array(k).fill(0), both = Array(k).fill(0);
  for (const p of perPatientSteps) {
    p.forEach((s, i) => {
      if (reached(s)) reach[i] += 1;
      if (s && s.n_events > 0) first[i] += 1;
      if (i > 0 && reached(s) && reached(p[i - 1])) both[i] += 1;
    });
  }
  const sum = summarize(perPatientSteps.map((p) => p.map((s) => (reached(s) ? s.at : null))));
  const steps = reach.map((r, i) => {
    const prev = i === 0 ? null : reach[i - 1];
    const ok = prev !== null && prev >= MIN_CELL && r >= MIN_CELL;
    return {
      index: i,
      reached: hide(r, mask),
      first_occurrence: hide(first[i], mask),
      of_previous: prev === null ? null : hide(prev, mask),
      transition_share: prev === null ? null : (mask && !ok ? null : (prev === 0 ? null : r / prev)),
    };
  });
  const cell = (g) => {
    const shown = !mask || g.n_measured >= MIN_CELL;
    return { n_measured: hide(g.n_measured, mask), n_not_measurable: hide(g.n_not_measurable, mask), n_not_reached: hide(g.n_not_reached, mask), median: shown ? g.median : null, q1: shown ? g.q1 : null, q3: shown ? g.q3 : null };
  };
  const transitions = sum.gaps.map((g) => ({ from: g.from, to: g.to, ...cell(g) }));
  return { patients: hide(n, mask), masked: mask, steps, transitions, span: cell(sum.span) };
}

module.exports = { MIN_CELL, timeline };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  const D = (t) => ({ t, t_precision: 'day' });
  const M = (t, more) => ({ status: 'matched', n_events: 1, at: t.length === 10 ? D(t) : { t, t_precision: 'month' }, ...more });
  const A = { status: 'absent', n_events: 0, at: null };
  const T = { status: 'too_few_episodes', n_events: 1, at: null };
  // 6 patients, 3 steps: all reach step 0; 5 reach step 1 (gaps 10, 20, 30, 40, 50 days); 2 reach step 2.
  const day = (d) => new Date(Date.UTC(2020, 0, 1 + d)).toISOString().slice(0, 10);
  const rows = [10, 20, 30, 40, 50].map((d) => [M('2020-01-01'), M(day(d)), A]);
  rows[0][2] = M('2021-01-01'); rows[1][2] = M('2021-01-01');
  rows.push([M('2020-01-01'), T, A]);
  const o = timeline(rows, { mask: false });
  assert.strictEqual(o.patients, 6);
  assert.deepStrictEqual(o.steps.map((s) => s.reached), [6, 5, 2]);
  assert.strictEqual(o.steps[1].first_occurrence, 6);        // the too-few-episodes patient still had an event
  assert.strictEqual(o.steps[1].transition_share, 5 / 6);
  assert.strictEqual(o.steps[2].transition_share, 2 / 5);
  assert.strictEqual(o.steps[0].transition_share, null);
  assert.strictEqual(o.transitions[0].median, 30); assert.strictEqual(o.transitions[0].q1, 20); assert.strictEqual(o.transitions[0].q3, 40);
  assert.strictEqual(o.transitions[0].n_not_reached, 1); assert.strictEqual(o.transitions[1].n_measured, 2);
  // masked: counts under 5 are "<5"; a share or a median over fewer than 5 is hidden
  const m = timeline(rows);
  assert.strictEqual(m.steps[2].reached, '<5'); assert.strictEqual(m.steps[2].transition_share, null);
  assert.strictEqual(m.steps[1].transition_share, 5 / 6);
  assert.strictEqual(m.transitions[1].median, null); assert.strictEqual(m.transitions[1].n_measured, '<5');
  assert.strictEqual(m.transitions[0].median, 30);
  // month precision is not measurable, counted and never guessed
  const c = timeline([[M('2020-01'), M('2020-03')], [M('2020-01-01'), M('2020-02-01')]], { mask: false });
  assert.strictEqual(c.transitions[0].n_not_measurable, 1); assert.strictEqual(c.transitions[0].n_measured, 1);
  // bad input
  assert.throws(() => timeline([[M('2020-01-01')]]), /at least 2 steps/);
  assert.throws(() => timeline([[A, A], [A]]), /same number/);
  assert.strictEqual(timeline([], { steps: 2 }).steps[1].transition_share, null);
  console.log('cascade-timeline.js selftest: ok');
}
