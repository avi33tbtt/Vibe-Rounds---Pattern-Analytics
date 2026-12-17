// VibeRounds Pattern Analytics: strength of a tested cascade against patients without step 1, and alternative orders (row N3, plan CS4, PD-9, PD-10).
// Pure functions over the result of runCascade (cascade-test.js).
// The 2x2 table (crude, unadjusted; an association in this dataset, not a cause and not a clinical usefulness claim):
//   exposed   = step 1 reached.   a = complete (the last step followed within the window)   b = partial (followed up long enough, last step not recorded in time)
//   unexposed = no step 1.        c = the last step is recorded (any time)                  d = the last step is absent
// Left out of the table and counted in left_out, never guessed into a cell (missing data is not a negative finding):
//   not_followed_up (follow-up too short), alternative_order (steps seen in another order), excluded (cohort, dates), unexposed_undated (last step only undated).
// Measures: odds ratio with 95% CI (Woolf, Haldane when a cell is 0), Fisher exact p, the share complete among exposed and the share with the last step among unexposed.
// Small cells (PD-10): with mask on, any count under 5 shows as "<5"; the odds ratio, CI, p and shares are withheld when any table cell is under 5,
// because they would give the hidden count back; the status is then "insufficient_data" when the key cell a is under 5. The owner's own session may use mask off.
// Self-test: node cascade-strength.js --selftest
'use strict';
const { table2x2, fisherExact } = require('./stats');
const { alternativeOrders, validateHypothesis } = require('./cascade-def');
const { runCascade } = require('./cascade-test');

const MIN_CELL = 5;
const hide = (n) => (n < MIN_CELL ? '<5' : n);
const NOT_THERE = new Set(['absent', 'too_few_episodes', 'value_not_met']);   // last step truly not recorded (not "undated")
const LIMITS = Object.freeze(['An association in this dataset, not a cause (PD-9).', 'Crude: not adjusted for age, sex or follow-up time.',
  'Patients without step 1 are not checked for follow-up length.', 'Patients with too short follow-up, other step order or unusable dates are left out of the table and counted separately.']);

// run: the object returned by runCascade. opts: { mask }.
function strength(run, opts = {}) {
  const mask = opts.mask !== false;   // masked unless the caller says otherwise
  const n = run.patients.length ? run.patients[0].steps.length : 0;
  const cnt = { a: 0, b: 0, c: 0, d: 0, not_followed_up: 0, alternative_order: 0, excluded: 0, unexposed_undated: 0 };
  for (const p of run.patients) {
    const last = p.steps[n - 1];
    if (p.class === 'complete') cnt.a += 1;
    else if (p.class === 'partial') cnt.b += 1;
    else if (p.class === 'not_followed_up') cnt.not_followed_up += 1;
    else if (p.class === 'alternative_order') cnt.alternative_order += 1;
    else if (p.class === 'excluded') cnt.excluded += 1;
    else if (p.class === 'no_first_step') { if (last === 'matched') cnt.c += 1; else if (NOT_THERE.has(last)) cnt.d += 1; else cnt.unexposed_undated += 1; }
  }
  const { a, b, c, d } = cnt, cells = [a, b, c, d], small = cells.some((x) => x < MIN_CELL);
  const t = table2x2(a, b, c, d), p = fisherExact(a, b, c, d);
  const full = { odds_ratio: t.odds_ratio, or_ci95: t.or_ci95, haldane_corrected: t.haldane_corrected, fisher_p: p, share_complete_exposed: a + b ? a / (a + b) : null, share_last_step_unexposed: c + d ? c / (c + d) : null };
  const left = { not_followed_up: cnt.not_followed_up, alternative_order: cnt.alternative_order, excluded: cnt.excluded, unexposed_undated: cnt.unexposed_undated };
  const show = (x) => (mask ? hide(x) : x);
  return {
    status: a < MIN_CELL ? 'insufficient_data' : 'ok', pre_specified: true,
    table: { a: show(a), b: show(b), c: show(c), d: show(d) },
    left_out: Object.fromEntries(Object.entries(left).map(([k, v]) => [k, show(v)])),
    measures: mask && small ? null : full, limitations: [...LIMITS]
  };
}

// The same steps in every order, side by side. The original order comes first. Each order has its own run and its own table.
function compareOrders(events, patients, hypothesis, opts = {}) {
  const v = validateHypothesis(hypothesis);
  if (!v.ok) throw new Error(`invalid hypothesis: ${v.errors.join('; ')}`);
  return alternativeOrders(hypothesis).map((o) => {
    const run = runCascade(events, patients, o.definition, opts), by = run.by_class, mask = opts.mask !== false;
    return { order: o.order, hash: o.hash, is_original: o.is_original, steps: o.definition.steps.map((s) => s.code),
      by_class: mask ? Object.fromEntries(Object.entries(by).map(([k, x]) => [k, hide(x)])) : by, strength: strength(run, opts) };
  });
}

module.exports = { MIN_CELL, LIMITS, hide, strength, compareOrders };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  const fake = (cls, steps) => ({ class: cls, steps, reason: null, stopped_at: null, at: [] });
  const rep = (cls, steps, k) => Array.from({ length: k }, () => fake(cls, steps));
  // hand table: a=20 (complete), b=10 (partial), c=5 (no step 1, last step recorded), d=45 (no step 1, last step absent)
  const patients = [...rep('complete', ['matched', 'matched'], 20), ...rep('partial', ['matched', 'absent'], 10), ...rep('no_first_step', ['absent', 'matched'], 5), ...rep('no_first_step', ['absent', 'absent'], 45),
    ...rep('not_followed_up', ['matched', 'absent'], 3), ...rep('alternative_order', ['matched', 'matched'], 2), ...rep('excluded', ['absent', 'absent'], 7), ...rep('no_first_step', ['absent', 'undated'], 1)];
  const s = strength({ patients }, { mask: false });
  assert.deepStrictEqual(s.table, { a: 20, b: 10, c: 5, d: 45 });
  assert.deepStrictEqual(s.left_out, { not_followed_up: 3, alternative_order: 2, excluded: 7, unexposed_undated: 1 });
  assert.strictEqual(s.measures.odds_ratio, (20 * 45) / (10 * 5));                                    // 900 / 50 = 18
  assert.strictEqual(s.measures.share_complete_exposed, 20 / 30); assert.strictEqual(s.measures.share_last_step_unexposed, 5 / 50);
  const se = Math.sqrt(1 / 20 + 1 / 10 + 1 / 5 + 1 / 45);                                             // Woolf standard error of ln(OR)
  assert.ok(Math.abs(s.measures.or_ci95[0] - Math.exp(Math.log(18) - 1.959964 * se)) < 1e-9);
  assert.ok(Math.abs(s.measures.or_ci95[1] - Math.exp(Math.log(18) + 1.959964 * se)) < 1e-9);
  assert.ok(s.measures.fisher_p > 0 && s.measures.fisher_p < 0.001);
  assert.strictEqual(s.status, 'ok'); assert.strictEqual(s.pre_specified, true);
  // masked: all cells are 5 or more, so everything shows; a cell of 4 hides the cell, the measures and sets nothing else free
  assert.deepStrictEqual(strength({ patients }).table, { a: 20, b: 10, c: 5, d: 45 });
  const small = strength({ patients: patients.filter((p, i) => !(p.class === 'no_first_step' && p.steps[1] === 'matched' && i % 5 === 0)) });   // c becomes 4
  assert.strictEqual(small.table.c, '<5'); assert.strictEqual(small.measures, null); assert.strictEqual(small.left_out.unexposed_undated, '<5');
  // key cell under 5 -> insufficient_data, not "no effect"
  assert.strictEqual(strength({ patients: [...rep('complete', ['matched', 'matched'], 4), ...rep('partial', ['matched', 'absent'], 9)] }).status, 'insufficient_data');
  // zero cells: Haldane correction, still finite
  const z = strength({ patients: [...rep('complete', ['matched', 'matched'], 6), ...rep('partial', ['matched', 'absent'], 6), ...rep('no_first_step', ['absent', 'absent'], 6), ...rep('no_first_step', ['absent', 'matched'], 0)] }, { mask: false });
  assert.strictEqual(z.measures.haldane_corrected, true); assert.ok(Number.isFinite(z.measures.odds_ratio));
  assert.strictEqual(hide(4), '<5'); assert.strictEqual(hide(5), 5); assert.strictEqual(strength({ patients: [] }, { mask: false }).status, 'insufficient_data');
  console.log('cascade-strength.js selftest: ok');
}
