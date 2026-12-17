// Row N2a tests: per-patient step matching. Run: node --test test/cascade-match.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const M = require('../cascade-match');
const { generate } = require('../tools/make-flagship');
const X = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'flagship', 'expected.json'), 'utf8'));
const S = 'http://snomed.info/sct', el = (code, more) => ({ system: S, code, ...more });
const FLAG = { scope: { require: [el('44054006')] }, steps: [el('38341003', { min_episodes: 2 }), el('709044004')], window: 730 };

test('selftest passes', () => {
  assert.match(execFileSync('node', [path.join(__dirname, '..', 'cascade-match.js'), '--selftest']).toString(), /selftest: ok/);
});

// events per patient from a planted bundle (rows shaped like cce-events.js)
function eventsOf(name) {
  const by = new Map();
  for (const { resource: r } of generate()[name].bundle.entry) {
    if (r.resourceType !== 'Condition') continue;
    const p = r.subject.reference.slice(8), t = r.onsetDateTime || null;
    if (!by.has(p)) by.set(p, []);
    by.get(p).push({ patient: p, resource: 'Condition', system: S, code: r.code.coding[0].code, t, t_precision: t ? (t.length === 10 ? 'day' : 'month') : null, value_num: null, unit: null, status: 'active' });
  }
  return by;
}

for (const name of ['A', 'B']) {
  test(`${name}: step statuses over 200 patients agree with the planted counts`, () => {
    const by = eventsOf(name), f = X[name].flagship_dm2_repeated_htn_then_ckd;
    const res = [...Array(200).keys()].map((i) => M.matchPatient(by.get(`${name.toLowerCase()}${String(i + 1).padStart(3, '0')}`) || [], FLAG));
    const cohort = res.filter((r) => r.cohort.ok);
    assert.strictEqual(cohort.length, 100);
    const count = (k, st) => cohort.filter((r) => r.steps[k].status === st).length;
    assert.strictEqual(count(0, 'matched'), f.table.a_and_b + f.table.a_only);          // repeated hypertension
    assert.strictEqual(count(0, 'undated'), f.undated_htn_patients);                    // single undated record: not "absent", not counted as repeated
    assert.strictEqual(count(1, 'matched'), f.table.a_and_b + f.table.b_only);          // CKD with a usable date: duplicates count once
    assert.strictEqual(cohort.filter((r) => r.steps[1].status === 'matched' && r.steps[1].at.t_precision === 'month').length, f.ckd_onset_month_only);
    assert.ok(cohort.every((r) => r.steps[1].n_events <= 2 && r.steps[1].n_episodes <= 1));   // a duplicated CKD record is still one episode
  });
}

test('the step time is the start of the k-th episode, with its precision kept', () => {
  const e = (t) => ({ patient: 'p', resource: 'Condition', system: S, code: '38341003', t, t_precision: 'day', status: 'active' });
  const r = M.matchElement([e('2020-01-01'), e('2020-01-01'), e('2020-03-01'), e('2020-09-01')], el('38341003', { min_episodes: 3 }));
  assert.strictEqual(r.n_episodes, 3); assert.deepStrictEqual(r.at, { t: '2020-09-01', t_precision: 'day' });
  assert.strictEqual(M.matchElement([e('2020-01-01')], el('38341003', { min_episodes: 2 })).status, 'too_few_episodes');
});

test('Observation episodes use the 1-day gap: ten readings in a day are one episode', () => {
  const o = (h) => ({ patient: 'p', resource: 'Observation', system: 'http://loinc.org', code: 'BP', t: `2020-03-05T${String(h).padStart(2, '0')}:00:00.000Z`, t_precision: 'instant', value_num: 150, unit: 'mm[Hg]', status: 'final' });
  const el1 = { system: 'http://loinc.org', code: 'BP', value_rule: { op: '>', value: 140, unit: 'mm[Hg]' }, min_episodes: 2 };
  const day = Array.from({ length: 10 }, (_, i) => o(8 + i));
  assert.strictEqual(M.matchElement(day, el1).n_episodes, 1);
  assert.strictEqual(M.matchElement([...day, { ...o(9), t: '2020-03-07T09:00:00.000Z' }], el1).status, 'matched');
});

test('missing data is never a negative finding', () => {
  const none = M.matchPatient([], FLAG);
  assert.strictEqual(none.steps[0].status, 'absent'); assert.deepStrictEqual(none.cohort, { ok: false, missing: [0] });
  assert.strictEqual(M.matchElement([{ patient: 'p', resource: 'Condition', system: S, code: 'x', t: null, t_precision: null, status: 'active' }], el('x')).status, 'undated');
});

// ---- Row N2b: classification over the planted datasets (window 600 days, so the planted lags of 150 to 490 days fit) ----
const HYP = { ...FLAG, window: 600 };
function patientsOf(name) {
  const by = eventsOf(name), out = [], last = new Map();
  for (const { resource: r } of generate()[name].bundle.entry) if (r.resourceType === 'Encounter') last.set(r.subject.reference.slice(8), { t: r.period.start, t_precision: 'day' });
  for (let i = 1; i <= 200; i++) { const id = `${name.toLowerCase()}${String(i).padStart(3, '0')}`; out.push(M.classifyPatient(by.get(id) || [], HYP, { lastDated: last.get(id) || null })); }
  return out;
}
for (const name of ['A', 'B']) {
  test(`${name}: every patient gets one class and the counts equal the planted answers`, () => {
    const f = X[name].flagship_dm2_repeated_htn_then_ckd, t = M.tally(patientsOf(name)), a = f.table.a_and_b, rep = a + f.table.a_only;
    assert.strictEqual(t.total, 200); assert.strictEqual(Object.values(t.by_class).reduce((x, y) => x + y, 0), 200);
    assert.strictEqual(t.by_class.excluded, 100 + f.ckd_onset_month_only + f.undated_htn_patients);             // 100 outside the diabetes cohort, month-only CKD dates, undated hypertension
    assert.strictEqual(t.excluded_by_reason.cohort_missing, 100);
    assert.strictEqual(t.excluded_by_reason.imprecise_dates, f.ckd_onset_month_only);
    assert.strictEqual(t.excluded_by_reason.unusable_dates, f.undated_htn_patients);
    assert.strictEqual(t.by_class.complete, a - f.ckd_onset_month_only);
    assert.strictEqual(t.by_class.not_followed_up, f.short_follow_up_no_ckd);                                   // last record 100 days after the second episode: too early to say
    assert.strictEqual(t.by_class.partial, rep - a - f.short_follow_up_no_ckd);                                 // followed long enough, no CKD recorded: stopped at step 2
    assert.deepStrictEqual(t.partial_by_stop, { 1: rep - a - f.short_follow_up_no_ckd });
    assert.strictEqual(t.by_class.no_first_step, 100 - rep - f.undated_htn_patients);                 // diabetes patients without repeated hypertension, minus the undated ones
    assert.strictEqual(t.by_class.alternative_order, 0);
  });
}

test('classes are fixed and the six classes cover every outcome', () => {
  assert.deepStrictEqual([...M.CLASSES], ['complete', 'partial', 'alternative_order', 'not_followed_up', 'no_first_step', 'excluded']);
  assert.ok(M.REASONS.includes('imprecise_dates') && M.REASONS.includes('unusable_dates'));
});
