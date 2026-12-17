// VibeRounds Pattern Analytics: match one patient's events to a hypothesis (row N2a, plan CS2 and CS4). Pure functions, no database.
// Events are rows of cce-events.js: { patient, resource, system, code, t, t_precision, value_num, unit, status }.
// Per step the result says one of: matched | absent | undated | too_few_episodes | value_not_met. Missing data is never a negative finding:
//   "absent" means no matching event at all; "undated" means matching events exist but their dates cannot be used;
//   "value_not_met" means the lab was measured in the rule's unit and no value met the rule (a real finding, unlike a missing record).
// - Element match: same system and code; entered-in-error never counts; a value rule needs a number with exactly the rule's unit (no conversion).
// - Episodes (PD-25): matching dated events of one code are grouped with the episode gap of their resource type.
// - A step with min_episodes k is reached at the START of its k-th episode ("repeated hypertension" is reached at the second episode).
// classifyPatient (row N2b) puts each patient in one class: complete | partial | alternative_order | not_followed_up | no_first_step | excluded (+ reason).
// Self-test: node cascade-match.js --selftest
'use strict';
const { validateHypothesis } = require('./cascade-def');
const { groupEpisodes, EPISODE_GAP, DEFAULT_GAP, windowOf } = require('./cascade-time');
const { compare, diffDays } = require('./cce-time');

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

const CLASSES = Object.freeze(['complete', 'partial', 'alternative_order', 'not_followed_up', 'no_first_step', 'excluded']);
const REASONS = Object.freeze(['cohort_missing', 'cohort_filter', 'cohort_unknown', 'unusable_dates', 'imprecise_dates', 'not_recorded', 'outside_window']);
const lastOf = (events) => events.filter((e) => e.t && usable(e)).reduce((m, e) => (m === null || compare(m, e) === 'before' ? e : m), null);

// Age and sex filter of scope. patient = { birth, gender }, indexDate = the date age is counted at. Anything that cannot be evaluated is "cohort_unknown", never a pass.
function cohortFilter(scope, patient, indexDate) {
  const needAge = scope.age_min !== undefined || scope.age_max !== undefined;
  if (scope.sex !== undefined) { if (!patient || !patient.gender) return 'cohort_unknown'; if (patient.gender !== scope.sex) return 'cohort_filter'; }
  if (needAge) {
    const b = patient && patient.birth && /^\d{4}-\d{2}-\d{2}/.test(patient.birth) ? Date.parse(patient.birth.slice(0, 10)) : NaN, i = indexDate ? Date.parse(indexDate) : NaN;
    if (Number.isNaN(b) || Number.isNaN(i)) return 'cohort_unknown';
    const age = (i - b) / (365.25 * 86400000);
    if ((scope.age_min !== undefined && age < scope.age_min) || (scope.age_max !== undefined && age >= scope.age_max + 1)) return 'cohort_filter';
  }
  return null;
}

// One patient -> { class, reason, stopped_at, steps }. opts: { patient: { birth, gender }, indexDate, lastDated } where lastDated is { t, t_precision }
// (default: the patient's last dated event). Window runs from step 1 to the last step; max_gap_days applies between consecutive steps.
// A step reached late (outside window or gap) counts as not reached. Same time or reverse order of two steps is "alternative_order", not a miss.
function classifyPatient(events, hypothesis, opts = {}) {
  const m = matchPatient(events, hypothesis), d = validateHypothesis(hypothesis).definition, n = d.steps.length;
  const out = (cls, reason, extra) => ({ class: cls, reason: reason || null, stopped_at: null, steps: m.steps.map((s) => s.status), ...extra });
  if (!m.cohort.ok) return out('excluded', 'cohort_missing');
  const bad = cohortFilter(d.scope, opts.patient, opts.indexDate);
  if (bad) return out('excluded', bad);
  const st = m.steps;
  if (st[0].status === 'undated') return out('excluded', 'unusable_dates', { stopped_at: 0 });
  if (st[0].status !== 'matched') return out('no_first_step', null);
  const w = windowOf(d.window), limited = typeof w === 'number' && Number.isFinite(w), gapLimit = d.max_gap_days !== undefined;
  const last = opts.lastDated === undefined ? lastOf(events) : opts.lastDated;
  let reached = 0, why = 'not_recorded';
  for (let k = 1; k < n; k++) {
    if (st[k].status === 'undated') return out('excluded', 'unusable_dates', { stopped_at: k });
    if (st[k].status !== 'matched') { why = 'not_recorded'; break; }
    const c = compare(st[k - 1].at, st[k].at);
    if (c === 'indeterminate' || c === 'unknown') return out('excluded', 'imprecise_dates', { stopped_at: k });
    if (c !== 'before') return out('alternative_order', null, { stopped_at: null });
    const fromFirst = diffDays(st[0].at, st[k].at), fromPrev = diffDays(st[k - 1].at, st[k].at);
    if ((limited && fromFirst === null) || (gapLimit && fromPrev === null)) return out('excluded', 'imprecise_dates', { stopped_at: k });
    if ((limited && fromFirst > w) || (gapLimit && fromPrev > d.max_gap_days)) { why = 'outside_window'; break; }
    reached = k;
  }
  if (reached === n - 1 && st.slice(1).every((s, i) => i + 1 <= reached && s.status === 'matched')) return out('complete', null);
  const stopped = reached + 1;
  if (why === 'outside_window') return out('partial', why, { stopped_at: stopped });
  // not recorded: follow-up long enough? from step 1 to the window, or from the last reached step to the maximum gap
  let ok = w === Infinity || w === 'encounter';
  if (!ok && last) {
    const a = diffDays(st[0].at, last), b = diffDays(st[reached].at, last);
    ok = (limited && a !== null && a >= w) || (gapLimit && b !== null && b >= d.max_gap_days);
  }
  return ok ? out('partial', 'not_recorded', { stopped_at: stopped }) : out('not_followed_up', null, { stopped_at: stopped });
}

// Counts by class, and by reason for excluded and partial patients.
function tally(results) {
  const t = { total: results.length, by_class: Object.fromEntries(CLASSES.map((c) => [c, 0])), excluded_by_reason: {}, partial_by_stop: {} };
  for (const r of results) {
    t.by_class[r.class] += 1;
    if (r.class === 'excluded') t.excluded_by_reason[r.reason] = (t.excluded_by_reason[r.reason] || 0) + 1;
    if (r.class === 'partial') t.partial_by_stop[r.stopped_at] = (t.partial_by_stop[r.stopped_at] || 0) + 1;
  }
  return t;
}

module.exports = { CLASSES, REASONS, matchElement, matchPatient, classifyPatient, tally };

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
  // classification (row N2b)
  const C = (e, h, o) => classifyPatient(e, h, o);
  const seq = { scope: { require: [el('DM')] }, steps: [el('A'), el('B'), el('C')], window: 100, max_gap_days: 60 };
  const base = [ev('DM', '2019-01-01')];
  const cls = (list, o) => C([...base, ...list], seq, o);
  assert.strictEqual(cls([ev('A', '2020-01-01'), ev('B', '2020-02-01'), ev('C', '2020-03-01')]).class, 'complete');
  assert.strictEqual(cls([ev('A', '2020-01-01')], { lastDated: { t: '2021-01-01', t_precision: 'day' } }).class, 'partial');           // follow-up past the window: really stopped at step 2
  assert.strictEqual(cls([ev('A', '2020-01-01')], { lastDated: { t: '2020-01-20', t_precision: 'day' } }).class, 'not_followed_up');   // follow-up too short to tell
  assert.strictEqual(cls([ev('A', '2020-01-01'), ev('B', '2020-02-01')], { lastDated: { t: '2020-03-15', t_precision: 'day' } }).stopped_at, 2);
  assert.strictEqual(cls([ev('A', '2020-01-01'), ev('B', '2020-02-01')], { lastDated: { t: '2020-03-15', t_precision: 'day' } }).class, 'not_followed_up');   // last record 43 days after B (gap limit 60) and 74 after A (window 100): too early to say C did not happen
  assert.strictEqual(cls([ev('A', '2020-01-01'), ev('B', '2020-02-01')], { lastDated: { t: '2020-04-15', t_precision: 'day' } }).class, 'partial');   // 74 days after B: past the gap limit, so C really did not follow
  assert.strictEqual(cls([ev('A', '2020-01-01'), ev('B', '2020-04-15')], { lastDated: { t: '2020-12-01', t_precision: 'day' } }).reason, 'outside_window');   // 105 days after A
  assert.strictEqual(cls([ev('A', '2020-01-01'), ev('B', '2020-02-15'), ev('C', '2020-03-20')]).class, 'complete');   // A to B 45 days, B to C 34 days, A to C 79: inside gap 60 and window 100
  assert.strictEqual(cls([ev('A', '2020-01-01'), ev('B', '2020-03-15'), ev('C', '2020-04-01')], { lastDated: { t: '2021-01-01', t_precision: 'day' } }).reason, 'outside_window');   // A to B 74 days is over the gap limit 60
  assert.strictEqual(cls([ev('A', '2020-01-01'), ev('B', '2019-12-01'), ev('C', '2020-03-01')]).class, 'alternative_order');
  assert.strictEqual(cls([ev('A', '2020-01-01'), ev('B', '2020-01-01'), ev('C', '2020-03-01')]).class, 'alternative_order');   // same day is not "followed by"
  assert.strictEqual(cls([ev('B', '2020-01-01')]).class, 'no_first_step');
  assert.deepStrictEqual([C([ev('A', '2020-01-01')], seq).class, C([ev('A', '2020-01-01')], seq).reason], ['excluded', 'cohort_missing']);
  assert.deepStrictEqual(cls([ev('A', null)]).reason, 'unusable_dates');
  assert.deepStrictEqual(cls([ev('A', '2020-01-01'), ev('B', null)]).reason, 'unusable_dates');
  assert.strictEqual(cls([ev('A', '2020-01-01'), ev('B', '2020-02')]).reason, 'imprecise_dates');   // a month cannot give a day count
  assert.strictEqual(C([...base, ev('A', '2020-01-01'), ev('B', '2020-02')], { ...seq, window: 'lifetime', max_gap_days: undefined, steps: [el('A'), el('B')] }).class, 'complete');   // no limit, no day count needed
  // age and sex filters need what they use
  const aged = { ...seq, scope: { require: [el('DM')], age_min: 40, sex: 'female' } };
  const full = [...base, ev('A', '2020-01-01'), ev('B', '2020-02-01'), ev('C', '2020-03-01')];
  assert.strictEqual(C(full, aged, { patient: { birth: '1970-06-01', gender: 'female' }, indexDate: '2020-01-01' }).class, 'complete');
  assert.strictEqual(C(full, aged, { patient: { birth: '1985-06-01', gender: 'female' }, indexDate: '2020-01-01' }).reason, 'cohort_filter');
  assert.strictEqual(C(full, aged, { patient: { birth: '1970-06-01', gender: 'male' }, indexDate: '2020-01-01' }).reason, 'cohort_filter');
  assert.strictEqual(C(full, aged, { patient: { birth: '1970-06-01', gender: 'female' } }).reason, 'cohort_unknown');
  assert.strictEqual(tally([{ class: 'excluded', reason: 'unusable_dates' }, { class: 'partial', stopped_at: 2 }, { class: 'complete' }]).by_class.partial, 1);
  console.log('cascade-match.js selftest: ok');
}
