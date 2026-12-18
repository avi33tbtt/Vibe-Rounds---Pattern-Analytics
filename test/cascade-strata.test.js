// Row N12 tests: strata beside the crude result, disagreement flag, reverse order. Run: node --test test/cascade-strata.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const Sa = require('../cascade-strata');
const St = require('../cascade-strength');
const T = require('../cascade-test');
const X = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'flagship', 'expected.json'), 'utf8'));
const S = 'http://snomed.info/sct', el = (code, more) => ({ system: S, code, ...more });
const HYP = { steps: [el('CAT'), el('OA')], window: 100 };   // cataract then osteoarthritis, the pair linked only through age (plan 17)

// Planted by hand from expected.json: counts per age band, every patient with a late visit so follow-up is long enough.
function planted(name) {
  const f = X[name].age_only_cataract_oa, events = [], patients = [];
  let n = 0;
  const add = (t, birth, tbl) => {
    for (const [k, count] of Object.entries({ both: tbl.a_and_b, a: tbl.a_only, b: tbl.b_only, none: tbl.neither })) {
      for (let i = 0; i < count; i++) {
        const id = `${name}${++n}`;
        patients.push({ id, birth, gender: n % 2 ? 'female' : 'male' });
        if (k === 'both' || k === 'a') events.push({ patient: id, resource: 'Condition', system: S, code: 'CAT', t: '2020-01-01', t_precision: 'day', value_num: null, unit: null, status: 'active' });
        if (k === 'both' || k === 'b') events.push({ patient: id, resource: 'Condition', system: S, code: 'OA', t: k === 'both' ? '2020-01-11' : '2020-01-01', t_precision: 'day', value_num: null, unit: null, status: 'active' });
        events.push({ patient: id, resource: 'Encounter', system: null, code: null, t: '2024-01-01', t_precision: 'day', value_num: null, unit: null, status: 'finished' });
      }
    }
  };
  add('old', '1950-01-01', f.old); add('young', '1990-01-01', f.young);
  return { events, patients, f };
}

test('selftest passes', () => {
  assert.match(execFileSync('node', [path.join(__dirname, '..', 'cascade-strata.js'), '--selftest']).toString(), /selftest: ok/);
});

for (const name of ['A', 'B']) {
  if (!X[name] || !X[name].age_only_cataract_oa) continue;
  test(`${name}: planted age confounder is exposed (crude association, none inside the age bands)`, () => {
    const { events, patients, f } = planted(name), r = Sa.stratify(events, patients, HYP, { mask: false });
    const crude = St.strength(T.runCascade(events, patients, HYP), { mask: false });
    assert.deepStrictEqual(r.crude.table, crude.table);
    assert.ok(Math.abs(r.crude.measures.odds_ratio - f.crude_odds_ratio) < 1e-9);       // crude OR 2 by hand: (40*80)/(40*40)
    assert.strictEqual(r.crude_direction, 'positive');
    const old = r.strata.age_band.find((s) => s.stratum === '65 and over'), young = r.strata.age_band.find((s) => s.stratum === '18 to 44');
    assert.deepStrictEqual(old.table, { a: f.old.a_and_b, b: f.old.a_only, c: f.old.b_only, d: f.old.neither });
    assert.deepStrictEqual(young.table, { a: f.young.a_and_b, b: f.young.a_only, c: f.young.b_only, d: f.young.neither });
    assert.ok(Math.abs(old.measures.odds_ratio - f.old_odds_ratio) < 1e-9 && Math.abs(young.measures.odds_ratio - f.young_odds_ratio) < 1e-9);
    assert.strictEqual(old.direction, 'none'); assert.strictEqual(old.disagrees, true);
    assert.strictEqual(r.disagreement, true); assert.match(r.disagreement_note, /other way/);
  });
}

test('masked: small strata are withheld and cannot be assessed; the old stratum still shows the disagreement', () => {
  const { events, patients } = planted('A'), r = Sa.stratify(events, patients, HYP), young = r.strata.age_band.find((s) => s.stratum === '18 to 44'), old = r.strata.age_band.find((s) => s.stratum === '65 and over');
  assert.strictEqual(young.table.a, '<5'); assert.strictEqual(young.measures, null); assert.strictEqual(young.assessable, false); assert.strictEqual(young.disagrees, null);
  assert.strictEqual(old.disagrees, true); assert.strictEqual(r.disagreement, true);
});

test('a real association stays in every stratum: no disagreement flagged', () => {
  const events = [], patients = [];
  for (let i = 0; i < 400; i++) {
    const id = `r${i}`, both = i % 2 === 0, old = i % 4 < 2;
    patients.push({ id, birth: old ? '1950-01-01' : '1990-01-01', gender: i % 2 ? 'female' : 'male' });
    // exposed (even i) always get the second step, unexposed (odd i) never do
    if (both) { events.push({ patient: id, resource: 'Condition', system: S, code: 'CAT', t: '2020-01-01', t_precision: 'day', value_num: null, unit: null, status: 'active' }, { patient: id, resource: 'Condition', system: S, code: 'OA', t: '2020-01-11', t_precision: 'day', value_num: null, unit: null, status: 'active' }); }
    events.push({ patient: id, resource: 'Encounter', system: null, code: null, t: '2024-01-01', t_precision: 'day', value_num: null, unit: null, status: 'finished' });
  }
  const r = Sa.stratify(events, patients, HYP, { mask: false });
  assert.strictEqual(r.disagreement, false); assert.strictEqual(r.disagreement_note, null);
});

test('reverse order count, other dimensions and unknown strata', () => {
  const { events, patients } = planted('A');
  const r = Sa.stratify(events, patients, HYP, { mask: false });
  assert.deepStrictEqual(r.reverse_order, { steps: ['OA', 'CAT'], complete: 0 });       // OA never precedes CAT in the planted data
  assert.deepStrictEqual(r.strata.sex.map((s) => s.stratum), ['female', 'male']);
  assert.strictEqual(r.strata.encounters.length, 1); assert.strictEqual(r.strata.encounters[0].stratum, '1 to 2');
  assert.strictEqual(r.strata.observation.find((s) => s.stratum === '3 years or more').table.a, 40);
  const u = Sa.stratify(events, [...patients, { id: 'nobody' }], HYP, { mask: false });
  assert.ok(u.strata.age_band.some((s) => s.stratum === 'unknown'));
  assert.ok(Sa.stratify(events, patients, HYP).limitations.length >= 2);
});

test('a stratum with no patient in any 2x2 cell (no odds ratio) is not assessable and does not throw (real-data TypeError in direction)', () => {
  const { events, patients } = planted('A');
  for (let i = 0; i < 6; i++) {   // sex "other": first step seen, nothing after it and no later visit, so every one is not followed up
    patients.push({ id: `solo${i}`, birth: '1970-01-01', gender: 'other' });
    events.push({ patient: `solo${i}`, resource: 'Condition', system: S, code: 'CAT', t: '2024-01-01', t_precision: 'day', value_num: null, unit: null, status: 'active' });
  }
  for (const mask of [true, false]) {
    const r = Sa.stratify(events, patients, HYP, { mask }), other = r.strata.sex.find((s) => s.stratum === 'other');
    assert.ok(other, 'the stratum is listed');
    assert.strictEqual(other.assessable, false); assert.strictEqual(other.disagrees, null);
  }
});
