// VibeRounds Pattern Analytics: time between cascade steps (row N2c, plan CS4). Pure functions, no database.
// Input per patient: the reach times of the steps, e.g. matchPatient(...).steps.map((s) => s.at) = [{ t, t_precision } | null, ...].
// - A gap between two steps is measured in whole days only when both dates are day precision or finer (diffDays of cce-time.js).
// - A coarser date (month, year) or a missing step makes that gap "not measurable". It is counted, never guessed or rounded.
// - Quartiles use linear interpolation between ranks (R type 7): position = (n - 1) * q on the sorted values. Hand-checked in the selftest.
// - Small cells (PD-10) are the caller's rule; this module reports n so the caller can hide a cell.
// Self-test: node cascade-intervals.js --selftest
'use strict';
const { diffDays } = require('./cce-time');

// Quantile q (0..1) of a list of numbers, linear interpolation; null for an empty list.
function quantile(xs, q) {
  if (!Array.isArray(xs) || !xs.every((x) => typeof x === 'number' && Number.isFinite(x))) throw new Error('values must be finite numbers');
  if (!(q >= 0 && q <= 1)) throw new Error('q must be between 0 and 1');
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), pos = (s.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

// One patient: gaps between consecutive steps. Returns [{ from, to, days, status }] with status
// 'measured' (days is a whole number, may be 0 or negative for same-day or reverse order), 'not_measurable' (a date is coarser than a day) or 'not_reached' (a step has no time).
function stepGaps(ats) {
  if (!Array.isArray(ats) || ats.length < 2) throw new Error('need the times of at least 2 steps');
  const gaps = [];
  for (let k = 1; k < ats.length; k++) {
    const a = ats[k - 1], b = ats[k];
    if (!a || !b || !a.t || !b.t) { gaps.push({ from: k - 1, to: k, days: null, status: 'not_reached' }); continue; }
    const d = diffDays(a, b);
    gaps.push(d === null ? { from: k - 1, to: k, days: null, status: 'not_measurable' } : { from: k - 1, to: k, days: d, status: 'measured' });
  }
  return gaps;
}

// Many patients -> per gap { n_measured, n_not_measurable, n_not_reached, median, q1, q3, min, max } (null values when nothing was measured).
// Only gaps between steps that were both reached enter the statistics. Total span (step 1 to last step) is reported as the last entry, key 'span'.
function summarize(perPatientAts) {
  if (!Array.isArray(perPatientAts)) throw new Error('perPatientAts must be a list');
  const nGaps = perPatientAts.length ? perPatientAts[0].length - 1 : 0;
  const one = (days, nm, nr) => ({ n_measured: days.length, n_not_measurable: nm, n_not_reached: nr, median: quantile(days, 0.5), q1: quantile(days, 0.25), q3: quantile(days, 0.75), min: days.length ? Math.min(...days) : null, max: days.length ? Math.max(...days) : null });
  const per = Array.from({ length: nGaps }, () => ({ days: [], nm: 0, nr: 0 })), span = { days: [], nm: 0, nr: 0 };
  for (const ats of perPatientAts) {
    if (ats.length - 1 !== nGaps) throw new Error('every patient needs the same number of steps');
    stepGaps(ats).forEach((g, i) => { if (g.status === 'measured') per[i].days.push(g.days); else if (g.status === 'not_measurable') per[i].nm += 1; else per[i].nr += 1; });
    const first = ats[0], last = ats[ats.length - 1];
    if (!first || !last || !first.t || !last.t) span.nr += 1;
    else { const d = diffDays(first, last); if (d === null) span.nm += 1; else span.days.push(d); }
  }
  return { gaps: per.map((p, i) => ({ from: i, to: i + 1, ...one(p.days, p.nm, p.nr) })), span: one(span.days, span.nm, span.nr) };
}

module.exports = { quantile, stepGaps, summarize };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  const D = (t) => ({ t, t_precision: 'day' }), M = (t) => ({ t, t_precision: 'month' });
  // quantiles, hand-computed: [1,2,3,4] -> median 2.5, q1 = 1 + 0.75 = 1.75, q3 = 3 + 0.25 = 3.25
  assert.strictEqual(quantile([4, 1, 3, 2], 0.5), 2.5);
  assert.strictEqual(quantile([4, 1, 3, 2], 0.25), 1.75);
  assert.strictEqual(quantile([4, 1, 3, 2], 0.75), 3.25);
  assert.strictEqual(quantile([7], 0.25), 7);
  assert.strictEqual(quantile([], 0.5), null);
  assert.throws(() => quantile([1, NaN], 0.5)); assert.throws(() => quantile([1], 2));
  // gaps: 2020 is a leap year (Feb 27 to Mar 1 is 3 days); a month date is not measurable; a missing step is not reached
  assert.deepStrictEqual(stepGaps([D('2020-02-27'), D('2020-03-01')]), [{ from: 0, to: 1, days: 3, status: 'measured' }]);
  assert.strictEqual(stepGaps([D('2020-01-01'), M('2020-03-01')])[0].status, 'not_measurable');
  assert.strictEqual(stepGaps([D('2020-01-01'), null])[0].status, 'not_reached');
  assert.strictEqual(stepGaps([D('2020-03-05'), D('2020-03-01')])[0].days, -4);      // reverse order stays visible, not clipped
  assert.throws(() => stepGaps([D('2020-01-01')]));
  // summary over 5 patients, 3 steps. gap 0->1 days: 10, 20, 30, 40 measured; one patient has a month date (not measurable)
  const P = [
    [D('2020-01-01'), D('2020-01-11'), D('2020-02-10')],   // 10, 30, span 40
    [D('2020-01-01'), D('2020-01-21'), D('2020-03-01')],   // 20, 40 (Jan 21 -> Mar 1 = 10+29+1... see below), span
    [D('2020-01-01'), D('2020-01-31'), null],              // 30, not reached
    [D('2020-01-01'), D('2020-02-10'), D('2020-02-11')],   // 40, 1
    [D('2020-01-01'), M('2020-02-01'), D('2020-04-01')]    // not measurable, not measurable
  ];
  const s = summarize(P);
  assert.deepStrictEqual([s.gaps[0].n_measured, s.gaps[0].n_not_measurable, s.gaps[0].n_not_reached], [4, 1, 0]);
  assert.deepStrictEqual([s.gaps[0].median, s.gaps[0].q1, s.gaps[0].q3, s.gaps[0].min, s.gaps[0].max], [25, 17.5, 32.5, 10, 40]);
  // gap 1->2: 30 (Jan 11 -> Feb 10), 40 (Jan 21 -> Mar 1: 10 days to Jan 31 + 29 of Feb + 1 = 40), 1; one not reached; one not measurable
  assert.deepStrictEqual([s.gaps[1].n_measured, s.gaps[1].n_not_measurable, s.gaps[1].n_not_reached], [3, 1, 1]);
  assert.deepStrictEqual([s.gaps[1].median, s.gaps[1].min, s.gaps[1].max], [30, 1, 40]);
  // span first to last step: 40, 60 (Jan 1 -> Mar 1, leap year), 41 (Jan 1 -> Feb 11), not reached (null), 91 (Jan 1 -> Apr 1)
  assert.deepStrictEqual([s.span.n_measured, s.span.n_not_reached, s.span.n_not_measurable], [4, 1, 0]);
  assert.deepStrictEqual([s.span.median, s.span.min, s.span.max], [50.5, 40, 91]);
  assert.deepStrictEqual(summarize([]).gaps, []);
  assert.throws(() => summarize([[D('2020-01-01'), D('2020-01-02')], [D('2020-01-01')]]));
  console.log('cascade-intervals.js selftest: ok');
}
