// Row N3 tests: strength against patients without step 1, small cells, alternative orders. Run: node --test test/cascade-strength.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const St = require('../cascade-strength');
const T = require('../cascade-test');
const { generate } = require('../tools/make-flagship');
const X = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'flagship', 'expected.json'), 'utf8'));
const S = 'http://snomed.info/sct', el = (code, more) => ({ system: S, code, ...more });
const HYP = { scope: { require: [el('44054006')] }, steps: [el('38341003', { min_episodes: 2 }), el('709044004')], window: 600 };

test('selftest passes', () => {
  assert.match(execFileSync('node', [path.join(__dirname, '..', 'cascade-strength.js'), '--selftest']).toString(), /selftest: ok/);
});

function fromBundle(name) {
  const events = [], patients = [];
  for (const { resource: r } of generate()[name].bundle.entry) {
    if (r.resourceType === 'Patient') patients.push({ id: r.id, birth: r.birthDate, gender: r.gender || null });
    if (r.resourceType === 'Condition') { const t = r.onsetDateTime || null; events.push({ patient: r.subject.reference.slice(8), resource: 'Condition', system: S, code: r.code.coding[0].code, t, t_precision: t ? (t.length === 10 ? 'day' : 'month') : null, value_num: null, unit: null, status: 'active' }); }
    if (r.resourceType === 'Encounter') events.push({ patient: r.subject.reference.slice(8), resource: 'Encounter', system: null, code: null, t: r.period.start, t_precision: 'day', value_num: null, unit: null, status: 'finished' });
  }
  return { events, patients };
}

for (const name of ['A', 'B']) {
  test(`${name}: table equals the planted counts, derived by hand from expected.json`, () => {
    const f = X[name].flagship_dm2_repeated_htn_then_ckd, { events, patients } = fromBundle(name);
    const s = St.strength(T.runCascade(events, patients, HYP), { mask: false });
    const a = f.table.a_and_b - f.ckd_onset_month_only, b = f.table.a_only - f.short_follow_up_no_ckd, c = f.table.b_only, d = (100 - 40 - f.undated_htn_patients) - c;
    assert.deepStrictEqual(s.table, { a, b, c, d });
    assert.deepStrictEqual(s.left_out, { not_followed_up: f.short_follow_up_no_ckd, alternative_order: 0, excluded: 100 + f.ckd_onset_month_only + f.undated_htn_patients, unexposed_undated: 0 });
    assert.ok(Math.abs(s.measures.odds_ratio - (a * d) / (b * c)) < 1e-9);
    assert.ok(s.measures.or_ci95[0] > 1 && s.measures.fisher_p < 1e-4);   // a planted strong association
    assert.strictEqual(s.status, 'ok');
  });
}

test('alternative orders: the reverse order is not complete for any patient; original comes first', () => {
  const { events, patients } = fromBundle('A');
  const o = St.compareOrders(events, patients, HYP, { mask: false });
  assert.strictEqual(o.length, 2);
  assert.strictEqual(o[0].is_original, true); assert.strictEqual(o[1].is_original, false);
  assert.strictEqual(o[0].by_class.complete, 24);
  assert.strictEqual(o[1].by_class.complete, 0);                       // CKD never comes before the second hypertension episode in the planted data
  assert.ok(o[1].by_class.alternative_order >= 24);                    // the same patients are seen in the other order, not lost
  assert.notStrictEqual(o[0].hash, o[1].hash);
});

test('masking hides counts under 5 in orders and withholds derived measures', () => {
  const { events, patients } = fromBundle('A');
  const o = St.compareOrders(events, patients, HYP);
  assert.strictEqual(o[1].by_class.complete, '<5');
  assert.strictEqual(o[1].strength.status, 'insufficient_data');
  assert.strictEqual(o[1].strength.measures, null);
  assert.strictEqual(o[0].by_class.complete, 24);
});
