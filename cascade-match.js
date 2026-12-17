// VibeRounds Pattern Analytics: match one patient's events to a hypothesis (row N2a, plan CS2 and CS4). Pure functions, no database.
// Events are rows of cce-events.js: { patient, resource, system, code, t, t_precision, value_num, unit, status }.
// Per step the result says one of: matched | absent | undated | too_few_episodes | value_not_met. Missing data is never a negative finding:
//   "absent" means no matching event at all; "undated" means matching events exist but their dates cannot be used;
//   "value_not_met" means the lab was measured in the rule's unit and no value met the rule (a real finding, unlike a missing record).
// - Element match: same system and code; entered-in-error never counts; a value rule needs a number with exactly the rule's unit (no conversion).
// - Episodes (PD-25): matching dated events of one code are grouped with the episode gap of their resource type.
// - A step with min_episodes k is reached at the START of its k-th episode ("repeated hypertension" is reached at the second episode).
// Classification of patients (complete, partial, alternative order, not followed up) comes in row N2b, in this same file.
// Self-test: node cascade-match.js --selftest
'use strict';
const { validateHypothesis } = require('./cascade-def');
const { groupEpisodes, EPISODE_GAP, DEFAULT_GAP } = require('./cascade-time');

const OPS = { '<': (a, b) => a < b, '<=': (a, b) => a <= b, '>': (a, b) => a > b, '>=': (a, b) => a >= b, '=': (a, b) => a === b, '!=': (a, b) => a !== b };
const usable = (e) => e && e.status !== 'entered-in-error';
const sameCode = (e, el) => usable(e) && e.system === el.system && e.code === el.code;
const valueOk = (e, rule) => !rule || (typeof e.value_num === 'number' && Number.isFinite(e.value_num) && e.unit === rule.unit && OPS[rule.op](e.value_num, rule.value));

// One element against one patient's events. Returns the step result described above.
function matchElement(events, el) {
  const same = events.filter((e) => sameCode(e, el));
  const hit = same.filter((e) => valueOk(e, el.value_rule));
  const unitMismatch = el.value_rule ? same.filter((e) => e.value_num !== null && e.value_num !== undefined && e.unit !== el.value_rule.unit).length : 0;
  const measured = el.value_rule ? same.filter((e) => typeof e.value_num === 'number' && e.unit === el.value_rule.unit).length : 0;
  const need = el.min_episodes || 1;
  const dated = hit.filter((e) => e.t), undated = hit.length - dated.length;
  // each dated event is one candidate; episodes use the gap of the first event's resource type
  const gap = dated.length ? (EPISODE_GAP[dated[0].resource] || DEFAULT_GAP) : DEFAULT_GAP;
  const { episodes, undated: unusableDates } = groupEpisodes(dated.map((e) => ({ ...e, patient: e.patient || 'p', code: e.code })), gap);
  const nUndated = undated + unusableDates.length;
  const base = { n_events: hit.length, n_episodes: episodes.length, n_undated: nUndated, unit_mismatch: unitMismatch, at: null };
  if (episodes.length >= need) { const s = episodes[need - 1].start; return { ...base, status: 'matched', at: { t: s.t, t_precision: s.t_precision } }; }
  if (nUndated > 0) return { ...base, status: 'undated' };
  if (hit.length === 0) return { ...base, status: measured > 0 ? 'value_not_met' : 'absent' };
  return { ...base, status: 'too_few_episodes' };
}

// A cohort requirement is met by presence, with or without a usable date (a diagnosis needs no date to define the cohort).
const hasElement = (events, el) => { const need = el.min_episodes || 1; return events.filter((e) => sameCode(e, el) && valueOk(e, el.value_rule)).length >= need; };

// hypothesis: input of cascade-def.js. events: one patient's events. Returns { cohort: { ok, missing }, steps }.
function matchPatient(events, hypothesis) {
  const v = validateHypothesis(hypothesis);
  if (!v.ok) throw new Error(`invalid hypothesis: ${v.errors.join('; ')}`);
  const d = v.definition, req = d.scope.require || [];
  const missing = req.map((el, i) => (hasElement(events, el) ? -1 : i)).filter((i) => i >= 0);
  return { cohort: { ok: missing.length === 0, missing }, steps: d.steps.map((el, index) => ({ index, ...matchElement(events, el) })) };
}

module.exports = { matchElement, matchPatient };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  const S = 'http://snomed.info/sct', L = 'http://loinc.org';
  const ev = (code, t, more) => ({ patient: 'p', resource: 'Condition', system: S, code, t, t_precision: t && t.length === 10 ? 'day' : t ? 'month' : null, value_num: null, unit: null, status: 'active', ...more });
  const el = (code, more) => ({ system: S, code, ...more });
  const hyp = { scope: { require: [el('DM')] }, steps: [el('HTN', { min_episodes: 2 }), el('CKD')], window: 730 };
  const evs = [ev('DM', '2018-01-01'), ev('HTN', '2019-01-01'), ev('HTN', '2019-01-01'), ev('HTN', '2019-04-01'), ev('CKD', '2020-02-01')];
  let r = matchPatient(evs, hyp);
  assert.strictEqual(r.cohort.ok, true);
  assert.deepStrictEqual(r.steps.map((s) => s.status), ['matched', 'matched']);
  assert.deepStrictEqual(r.steps[0].at, { t: '2019-04-01', t_precision: 'day' });   // two episodes (the same-day pair is one, 90 days later is the second): reached at the second one
  assert.strictEqual(r.steps[0].n_episodes, 2); assert.strictEqual(r.steps[1].at.t, '2020-02-01');
  // one episode only -> too_few_episodes; none -> absent; undated only -> undated (not absent)
  assert.strictEqual(matchPatient([ev('DM', '2018-01-01'), ev('HTN', '2019-01-01')], hyp).steps[0].status, 'too_few_episodes');
  assert.strictEqual(matchPatient([ev('DM', '2018-01-01')], hyp).steps[1].status, 'absent');
  assert.strictEqual(matchPatient([ev('DM', '2018-01-01'), ev('CKD', null)], hyp).steps[1].status, 'undated');
  assert.strictEqual(matchPatient([ev('DM', '2018-01-01'), ev('HTN', '2019-01-01'), ev('HTN', null)], hyp).steps[0].status, 'undated');
  // cohort: missing requirement is reported, not guessed; entered-in-error does not count
  r = matchPatient([ev('DM', '2018-01-01', { status: 'entered-in-error' }), ev('CKD', '2020-01-01')], hyp);
  assert.deepStrictEqual(r.cohort, { ok: false, missing: [0] }); assert.strictEqual(r.steps[1].status, 'matched');
  assert.strictEqual(matchPatient([ev('DM', null), ev('CKD', '2020-01-01')], hyp).cohort.ok, true);   // cohort needs presence, not a date
  // value rule: unit must match exactly, 6.5 % is not 6.5 mmol/mol
  const lab = (v, u, t) => ({ ...ev('A1C', t), resource: 'Observation', system: L, value_num: v, unit: u });
  const h2 = { steps: [{ system: L, code: 'A1C', value_rule: { op: '>=', value: 6.5, unit: '%' } }, el('CKD')], window: 365 };
  assert.strictEqual(matchPatient([lab(7, '%', '2019-01-01')], h2).steps[0].status, 'matched');
  assert.strictEqual(matchPatient([lab(6, '%', '2019-01-01')], h2).steps[0].status, 'value_not_met');
  const wrongUnit = matchPatient([lab(70, 'mmol/mol', '2019-01-01')], h2).steps[0];
  assert.strictEqual(wrongUnit.status, 'absent'); assert.strictEqual(wrongUnit.unit_mismatch, 1);
  assert.strictEqual(matchPatient([lab(null, '%', '2019-01-01')], h2).steps[0].status, 'absent');
  assert.throws(() => matchPatient([], { steps: [el('1')] }));
  console.log('cascade-match.js selftest: ok');
}
