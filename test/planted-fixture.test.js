// Row C0 tests: the planted fixture matches expected.json, counted independently from the bundle. Run: node --test test/planted-fixture.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const DIR = path.join(__dirname, 'fixtures', 'planted');
const bundle = JSON.parse(fs.readFileSync(path.join(DIR, 'bundle.json'), 'utf8'));
const X = JSON.parse(fs.readFileSync(path.join(DIR, 'expected.json'), 'utf8'));
const res = bundle.entry.map((e) => e.resource);
const pat = (r) => r.subject.reference.replace('Patient/', '');
const codeOf = (r) => r.code.coding[0].code;
// patients having an element with this code -> earliest date (null when the element has no date)
function byCode(code) {
  const m = new Map();
  for (const r of res.filter((x) => x.resourceType !== 'Patient' && codeOf(x) === code)) m.set(pat(r), r.onsetDateTime || r.effectiveDateTime || null);
  return m;
}
const table = (a, b) => { const ab = [...a.keys()].filter((p) => b.has(p)).length; return { a_and_b: ab, a_only: a.size - ab, b_only: b.size - ab, neither: X.patients - a.size - b.size + ab }; };
const odds = (t) => (t.a_and_b * t.neither) / (t.a_only * t.b_only);

test('fixture is small, synthetic and tagged on every resource', () => {
  assert.strictEqual(res.filter((r) => r.resourceType === 'Patient').length, X.patients);
  for (const r of res) assert.strictEqual(r.meta.tag[0].code, 'synthetic', r.id);
});

test('association: DM2 with HbA1c, counted from the bundle, odds ratio 16', () => {
  const t = table(byCode(X.codes.dm2.code), byCode(X.association_dm2_hba1c.loinc));
  assert.deepStrictEqual(t, X.association_dm2_hba1c.table);
  assert.deepStrictEqual(t, { a_and_b: 16, a_only: 4, b_only: 4, neither: 16 });
  assert.strictEqual(odds(t), X.association_dm2_hba1c.odds_ratio);
});

test('order: obesity before HTN in all 12 patients that have both; the undated HTN is not counted', () => {
  const ob = byCode(X.codes.obesity.code), ht = byCode(X.codes.htn.code);
  const both = [...ob.keys()].filter((p) => ht.has(p));
  assert.strictEqual(both.length, X.order_obesity_before_htn.both);
  assert.strictEqual(both.filter((p) => ob.get(p) < ht.get(p)).length, X.order_obesity_before_htn.obesity_first);
  assert.strictEqual(both.filter((p) => ob.get(p) >= ht.get(p)).length, X.order_obesity_before_htn.htn_first);
  assert.strictEqual(ht.get(X.missing_date.patient), null);
  assert.strictEqual([...ht.values()].filter((v) => v === null).length, 1);
});

test('sequence: every CKD patient has obesity, then HTN, then CKD', () => {
  const ob = byCode(X.codes.obesity.code), ht = byCode(X.codes.htn.code), ck = byCode(X.codes.ckd.code);
  const ok = [...ck.keys()].filter((p) => ob.get(p) < ht.get(p) && ht.get(p) < ck.get(p));
  assert.deepStrictEqual(ok.sort(), X.sequence_obesity_htn_ckd.patient_numbers.map((n) => `pp${String(n).padStart(2, '0')}`));
});

test('no-effect pair: rhinitis and sprain have odds ratio exactly 1', () => {
  const t = table(byCode(X.codes.rhinitis.code), byCode(X.codes.sprain.code));
  assert.deepStrictEqual(t, X.no_effect_rhinitis_sprain.table);
  assert.deepStrictEqual(t, { a_and_b: 10, a_only: 10, b_only: 10, neither: 10 });
  assert.strictEqual(odds(t), 1);
  assert.strictEqual(X.no_effect_rhinitis_sprain.must_not_be_supported, true);
});

test('anomaly: only pp05 has fever and hypothermia on the same day', () => {
  const f = byCode(X.codes.fever.code), h = byCode(X.codes.hypothermia.code);
  assert.deepStrictEqual([...f.keys()], [X.patient_anomaly.patient]);
  assert.deepStrictEqual([...h.keys()], [X.patient_anomaly.patient]);
  assert.strictEqual(f.get('pp05'), h.get('pp05'));
});

test('generator is deterministic: rebuilding gives the committed files', () => {
  const before = [fs.readFileSync(path.join(DIR, 'bundle.json'), 'utf8'), fs.readFileSync(path.join(DIR, 'expected.json'), 'utf8')];
  execFileSync('node', [path.join(__dirname, '..', 'tools', 'make-planted.js')]);
  assert.deepStrictEqual([fs.readFileSync(path.join(DIR, 'bundle.json'), 'utf8'), fs.readFileSync(path.join(DIR, 'expected.json'), 'utf8')], before);
});
