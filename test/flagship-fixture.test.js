// Row C15 tests: flagship datasets A and B match expected.json, counted independently from the bundles. Run: node --test test/flagship-fixture.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { generate } = require('../tools/make-flagship');
const { table2x2 } = require('../stats');
const DIR = path.join(__dirname, 'fixtures', 'flagship');
const X = JSON.parse(fs.readFileSync(path.join(DIR, 'expected.json'), 'utf8'));
const G = generate();          // rebuilt from the seed, so the test needs no big files on disk
const C = { dm2: '44054006', htn: '38341003', ckd: '709044004', rhinitis: '367498001', sprain: '44465007', cataract: '193570009', oa: '396275006', lipid: '55822004', retino: '4855003' };
const DAY = 86400000;

// per patient: code -> sorted unique onset strings (duplicates with the same code and date count once; null = no date)
function load(name) {
  const res = G[name].bundle.entry.map((e) => e.resource), pts = new Map(), enc = new Map();
  for (const r of res) {
    if (r.resourceType === 'Patient') pts.set(r.id, { birth: r.birthDate, codes: {} });
    if (r.resourceType === 'Encounter') enc.set(r.subject.reference.slice(8), r.period.start);
  }
  for (const r of res.filter((x) => x.resourceType === 'Condition')) {
    const p = pts.get(r.subject.reference.slice(8)), c = r.code.coding[0].code;
    (p.codes[c] = p.codes[c] || new Set()).add(r.onsetDateTime || null);
  }
  return { pts, enc };
}
const has = (p, c) => !!p.codes[c];
const t = (s) => Date.parse(s.length === 7 ? `${s}-01` : s);
const tab = (ids, f, g) => { const a = ids.filter(f).length, ab = ids.filter((i) => f(i) && g(i)).length, b = ids.filter(g).length; return { a_and_b: ab, a_only: a - ab, b_only: b - ab, neither: ids.length - a - b + ab }; };

for (const name of ['A', 'B']) {
  const { pts, enc } = load(name), ids = [...pts.keys()], e = X[name];
  const second = (p) => { const d = [...(p.codes[C.htn] || [])].filter(Boolean).sort(); return d.length >= 2 && (t(d[1]) - t(d[0])) / DAY >= 30 ? d[1] : null; };   // two dated hypertension episodes (gap 30 days)
  const dm = ids.filter((i) => has(pts.get(i), C.dm2));

  test(`${name}: 200 patients, diabetes 100, duplicates collapse to the planted counts`, () => {
    assert.strictEqual(ids.length, 200); assert.strictEqual(dm.length, 100);
    const raw = G[name].bundle.entry.filter((x) => x.resource.code && x.resource.code.coding[0].code === C.ckd).length;
    const unique = ids.reduce((n, i) => n + (pts.get(i).codes[C.ckd] ? pts.get(i).codes[C.ckd].size : 0), 0);
    assert.strictEqual(raw - unique, e.flagship_dm2_repeated_htn_then_ckd.duplicate_ckd_resources);
  });

  test(`${name}: flagship table, odds ratio and lag, counted from the bundle`, () => {
    const f = e.flagship_dm2_repeated_htn_then_ckd;
    const rep = (i) => !!second(pts.get(i)), ckdAfter = (i) => { const p = pts.get(i), s = second(p); return !!s && has(p, C.ckd) && [...p.codes[C.ckd]].some((o) => o && t(o) > t(s)); };
    const hasCkd = (i) => has(pts.get(i), C.ckd), table = tab(dm, rep, hasCkd);
    assert.ok(dm.filter((i) => rep(i) && hasCkd(i)).every(ckdAfter));   // every repeated-hypertension patient with CKD has it after the second episode
    assert.deepStrictEqual(table, f.table);
    assert.strictEqual(table2x2(table.a_and_b, table.a_only, table.b_only, table.neither).odds_ratio, f.odds_ratio);
    const lags = dm.filter((i) => ckdAfter(i)).map((i) => { const p = pts.get(i); const o = [...p.codes[C.ckd]].find((x) => x && x.length === 10); return o ? (t(o) - t(second(p))) / DAY : null; }).filter((x) => x !== null).sort((a, b) => a - b);
    assert.strictEqual(lags.length, f.lag_days_n_day_precision);
    assert.strictEqual((lags[(lags.length - 1) >> 1] + lags[lags.length >> 1]) / 2, f.lag_days_median_day_precision);
    assert.strictEqual(dm.filter((i) => ckdAfter(i) && [...pts.get(i).codes[C.ckd]].every((o) => o && o.length === 7)).length, f.ckd_onset_month_only);
  });

  test(`${name}: short follow-up, undated hypertension, no-effect pair`, () => {
    const f = e.flagship_dm2_repeated_htn_then_ckd;
    const short = dm.filter((i) => { const p = pts.get(i), s = second(p); return s && !has(p, C.ckd) && (t(enc.get(i)) - t(s)) / DAY < 365; });
    assert.strictEqual(short.length, f.short_follow_up_no_ckd);
    assert.strictEqual(ids.filter((i) => pts.get(i).codes[C.htn] && pts.get(i).codes[C.htn].has(null)).length, f.undated_htn_patients);
    const ne = tab(ids, (i) => has(pts.get(i), C.rhinitis), (i) => has(pts.get(i), C.sprain));
    assert.deepStrictEqual(ne, e.no_effect_rhinitis_sprain.table); assert.strictEqual(table2x2(ne.a_and_b, ne.a_only, ne.b_only, ne.neither).odds_ratio, 1);
  });

  test(`${name}: age-only pair is linked crudely (OR 2) and unlinked inside each age band (OR 1)`, () => {
    const age = (i) => (Date.parse('2022-01-01') - t(pts.get(i).birth)) / (365.25 * DAY), oldIds = ids.filter((i) => age(i) >= 65), youngIds = ids.filter((i) => age(i) < 65);
    const cat = (i) => has(pts.get(i), C.cataract), oa = (i) => has(pts.get(i), C.oa), a = e.age_only_cataract_oa;
    for (const [tb, key] of [[tab(ids, cat, oa), 'crude'], [tab(oldIds, cat, oa), 'old'], [tab(youngIds, cat, oa), 'young']]) assert.deepStrictEqual(tb, a[key], key);
    assert.strictEqual(a.crude_odds_ratio, 2); assert.strictEqual(a.old_odds_ratio, 1); assert.strictEqual(a.young_odds_ratio, 1);
  });
}

test('one effect in A and none in B; the flagship sequence is in both', () => {
  assert.strictEqual(X.A.lipid_retinopathy.odds_ratio, 5); assert.strictEqual(X.B.lipid_retinopathy.odds_ratio, 1);
  for (const n of ['A', 'B']) assert.ok(X[n].flagship_dm2_repeated_htn_then_ckd.odds_ratio > 10);
});

test('seeded and repeatable: same seed gives the same bundle, A and B differ', () => {
  assert.strictEqual(JSON.stringify(generate().A.bundle), JSON.stringify(G.A.bundle));
  assert.notStrictEqual(JSON.stringify(G.A.bundle), JSON.stringify(G.B.bundle));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(G.A.expected)), X.A);
});
