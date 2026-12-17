// VibeRounds Pattern Analytics: the answer state of a tested question (row N8, plan section 17, PD-32). Pure functions.
// The first rule that applies wins: unusable_dates, insufficient_follow_up, insufficient_data, found, not_found, inconclusive.
// Thresholds are demo values: the hypothesis parameters, plus the two shares below. Reasons never hold a count, so small cells stay hidden (PD-10).
// A missing record is never "did not happen": patients with short follow-up or unusable dates are not in the 2x2 table.
// Self-test: node cascade-state.js --selftest
'use strict';
const { table2x2, fisherExact } = require('./stats');
const { DEFAULT_PARAMS } = require('./pattern-def');

const STATES = Object.freeze(['found', 'not_found', 'inconclusive', 'insufficient_data', 'insufficient_follow_up', 'unusable_dates']);
const DEFAULT_SHARES = Object.freeze({ max_not_followed_share: 0.3 });

// counts: { a, b, c, d, not_followed_up, unusable_dates, eligible } as true (unmasked) patient counts. parameters: from the definition.
function answerState(counts, parameters = {}) {
  const p = { ...DEFAULT_PARAMS, ...DEFAULT_SHARES, ...parameters };
  const { a, b, c, d, not_followed_up: short, unusable_dates: undated, eligible } = counts;
  const out = (state, reason) => ({ state, reason, thresholds: { min_exposed: p.min_exposed, min_cell: p.min_cell, q_max: p.q_max, lift_min: p.lift_min, lift_max: p.lift_max, min_usable_time_share: p.min_usable_time_share, max_not_followed_share: p.max_not_followed_share } });
  if (undated && undated / (eligible + undated) > 1 - p.min_usable_time_share) return out('unusable_dates', 'Too many patients have dates that are missing or too imprecise to order.');
  const exposed = a + b;
  if (short && (short / (exposed + short) > p.max_not_followed_share || (exposed < p.min_exposed && exposed + short >= p.min_exposed))) return out('insufficient_follow_up', 'Too many patients with step 1 were not followed up long enough.');
  if (exposed < p.min_exposed || a < p.min_cell || c + d < p.min_exposed) return out('insufficient_data', 'Too few patients to answer. This is not the same as no association.');
  const t = table2x2(a, b, c, d), pValue = fisherExact(a, b, c, d);
  const lift = c === 0 ? Infinity : (a / exposed) / (c / (c + d));
  if (pValue <= p.q_max && lift >= p.lift_min) return out('found', 'The last step is followed or recorded clearly more often with step 1 than without it. This is an association, not a cause.');
  if (pValue <= p.q_max && lift <= p.lift_max) return out('inconclusive', 'The association runs the other way: the last step is less frequent with step 1.');
  if (t.or_ci95[0] > p.lift_max && t.or_ci95[1] < p.lift_min) return out('not_found', 'There is enough data, and the interval rules out an association of the size looked for.');
  return out('inconclusive', 'The data does not show an association and cannot rule one out.');
}

module.exports = { STATES, DEFAULT_SHARES, answerState };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  const x = { a: 24, b: 6, c: 6, d: 46, not_followed_up: 0, unusable_dates: 0, eligible: 82 };
  assert.strictEqual(answerState(x).state, 'found');
  assert.strictEqual(answerState({ ...x, a: 4, b: 26 }).state, 'insufficient_data');
  console.log('cascade-state.js selftest: ok');
}
