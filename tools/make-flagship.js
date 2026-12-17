// Row C15: seeded generator for the flagship datasets A and B (200 synthetic patients each) with planted answers (plan 17, PD-34).
// Run: node tools/make-flagship.js   Writes test/fixtures/flagship/expected.json (committed) and A.json, B.json (gitignored, rebuilt on demand).
// Counts are exact by construction (random choice of WHICH patients, never of how many). Only dates and ages vary with the seed.
// Synthetic and not clinical (PD-8): codes and wording are demo values.
'use strict';
const fs = require('fs');
const path = require('path');

const N = 200;
const SEEDS = { A: 20261218, B: 20261219 };
const SNOMED = 'http://snomed.info/sct';
const C = { dm2: '44054006', htn: '38341003', ckd: '709044004', rhinitis: '367498001', sprain: '44465007', cataract: '193570009', oa: '396275006', lipid: '55822004', retino: '4855003' };
// Planted counts per dataset. flagship: among diabetes patients (100): repeated hypertension 40, with CKD after it a; no repeated hypertension 60, with CKD c.
const CFG = {
  A: { flag: { a: 30, c: 6, lag0: 200 }, shortFollowUp: 4, lipidRetino: { both: 40, lipid: 80, retino: 60 } },   // OR 5 in A
  B: { flag: { a: 24, c: 5, lag0: 150 }, shortFollowUp: 4, lipidRetino: { both: 24, lipid: 80, retino: 60 } }    // OR 1 in B
};
const REPEAT = 40, DM2 = 100, UNDATED = 8, MONTH_ONLY = 6, DUPLICATES = 6;

function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const day = (base, plus) => new Date(Date.parse(`${base}T00:00:00Z`) + plus * 86400000).toISOString().slice(0, 10);
const pid = (prefix, i) => `${prefix}${String(i).padStart(3, '0')}`;
const TAG = { tag: [{ system: 'urn:vcf:tag', code: 'synthetic', display: 'Synthetic test data, not a real patient' }] };
const median = (xs) => { const s = [...xs].sort((p, q) => p - q), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
const odds = (t) => (t.a_and_b * t.neither) / (t.a_only * t.b_only);

function build(name) {
  const r = rng(SEEDS[name]), cfg = CFG[name], prefix = name.toLowerCase();
  const shuffle = (xs) => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const all = Array.from({ length: N }, (_, i) => i + 1);
  // two attributes with an exact joint table: first `both`, then A-only, then B-only, the rest neither
  const joint = (pool, both, aTotal, bTotal) => { const s = shuffle(pool); return { A: new Set(s.slice(0, aTotal)), B: new Set([...s.slice(0, both), ...s.slice(aTotal, aTotal + bTotal - both)]) }; };

  const old = new Set(shuffle(all).slice(0, 100));                       // age 65 or more at 2022-01-01
  const dm2 = new Set(shuffle(all).slice(0, DM2));
  const dmList = shuffle([...dm2]), others = shuffle(all.filter((i) => !dm2.has(i)));
  const repeatDm = dmList.slice(0, REPEAT), noRepDm = dmList.slice(REPEAT);
  const ckdAfter = repeatDm.slice(0, cfg.flag.a), repeatNoCkd = repeatDm.slice(cfg.flag.a);
  const ckdOther = noRepDm.slice(0, cfg.flag.c), undated = noRepDm.slice(cfg.flag.c, cfg.flag.c + UNDATED);
  const monthOnly = new Set(ckdAfter.slice(-MONTH_ONLY)), dupes = new Set(ckdAfter.slice(0, DUPLICATES));
  const shortSet = new Set(repeatNoCkd.slice(0, cfg.shortFollowUp));
  const repeatNonDm = others.slice(0, 20), ckdNonDm = new Set([...repeatNonDm.slice(0, 2), ...others.slice(20, 23)]);

  // independent pairs by exact tables over all 200 patients
  const noEffect = joint(all, 50, 100, 100);                                       // rhinitis, sprain: 50/50/50/50
  const lr = cfg.lipidRetino, lipRet = joint(all, lr.both, lr.lipid, lr.retino);
  const oldL = shuffle([...old]), youngL = shuffle(all.filter((i) => !old.has(i)));
  const co = joint(oldL, 36, 60, 60), cy = joint(youngL, 4, 20, 20);               // cataract, osteoarthritis: independent inside each age band
  const cataract = new Set([...co.A, ...cy.A]), oa = new Set([...co.B, ...cy.B]);

  const res = [], add = (x) => res.push({ ...x, meta: TAG });
  const cond = (i, code, onset, tag = '') => add({ resourceType: 'Condition', id: `c-${code}-${pid(prefix, i)}${tag}`, code: { coding: [{ system: SNOMED, code }] }, subject: { reference: `Patient/${pid(prefix, i)}` }, ...(onset ? { onsetDateTime: onset } : {}) });
  const lastVisit = {}, lags = [], truth = { ckdAfter: [], monthOnly: [...monthOnly].map((i) => pid(prefix, i)) };
  for (const i of all) {
    const base = Math.floor(r() * 900);                              // days from 2012-01-01
    const dm = day('2012-01-01', base);
    add({ resourceType: 'Patient', id: pid(prefix, i), gender: i % 2 ? 'male' : 'female', birthDate: day(old.has(i) ? '1940-01-01' : '1975-01-01', Math.floor(r() * 3000)) });
    lastVisit[i] = day(dm, 300);
    if (dm2.has(i)) cond(i, C.dm2, dm);
    const first = day(dm, 100 + Math.floor(r() * 300)), second = day(first, 90 + Math.floor(r() * 60));
    if (repeatDm.includes(i) || repeatNonDm.includes(i)) { cond(i, C.htn, first, '-1'); cond(i, C.htn, second, '-2'); lastVisit[i] = day(second, shortSet.has(i) ? 100 : 700); }
    if (undated.includes(i)) cond(i, C.htn, null);
    const k = ckdAfter.indexOf(i);
    if (k >= 0) {
      const lag = cfg.flag.lag0 + 10 * k, onset = day(second, lag);
      cond(i, C.ckd, monthOnly.has(i) ? onset.slice(0, 7) : onset);
      if (dupes.has(i)) cond(i, C.ckd, monthOnly.has(i) ? onset.slice(0, 7) : onset, '-dup');
      if (!monthOnly.has(i)) lags.push(lag);
      truth.ckdAfter.push(pid(prefix, i));
      lastVisit[i] = day(onset, 100);
    }
    if (ckdOther.includes(i) || ckdNonDm.has(i)) { cond(i, C.ckd, day(dm, 600)); lastVisit[i] = day(dm, 700); }
    if (noEffect.A.has(i)) cond(i, C.rhinitis, day(dm, 20));
    if (noEffect.B.has(i)) cond(i, C.sprain, day(dm, 30));
    if (cataract.has(i)) cond(i, C.cataract, day(dm, 40));
    if (oa.has(i)) cond(i, C.oa, day(dm, 50));
    if (lipRet.A.has(i)) cond(i, C.lipid, day(dm, 60));
    if (lipRet.B.has(i)) cond(i, C.retino, day(dm, 120));
    add({ resourceType: 'Encounter', id: `e-${pid(prefix, i)}`, status: 'finished', subject: { reference: `Patient/${pid(prefix, i)}` }, period: { start: lastVisit[i] } });
  }
  const tbl = (A, B, pool) => { const p = pool || all, a = p.filter((i) => A.has(i)).length, ab = p.filter((i) => A.has(i) && B.has(i)).length, bb = p.filter((i) => B.has(i)).length; return { a_and_b: ab, a_only: a - ab, b_only: bb - ab, neither: p.length - a - bb + ab }; };
  const f = cfg.flag, flag = { a_and_b: f.a, a_only: REPEAT - f.a, b_only: f.c, neither: noRepDm.length - f.c };
  const oldA = [...old], youngA = all.filter((i) => !old.has(i));
  const exp = {
    patients: N, seed: SEEDS[name],
    flagship_dm2_repeated_htn_then_ckd: { table: flag, odds_ratio: odds(flag), lag_days_median_day_precision: median(lags), lag_days_n_day_precision: lags.length, ckd_onset_month_only: MONTH_ONLY, short_follow_up_no_ckd: cfg.shortFollowUp, undated_htn_patients: UNDATED, duplicate_ckd_resources: DUPLICATES, ckd_after_patients: truth.ckdAfter },
    no_effect_rhinitis_sprain: { table: tbl(noEffect.A, noEffect.B), odds_ratio: 1 },
    age_only_cataract_oa: { crude: tbl(cataract, oa), crude_odds_ratio: odds(tbl(cataract, oa)), old: tbl(cataract, oa, oldA), old_odds_ratio: odds(tbl(cataract, oa, oldA)), young: tbl(cataract, oa, youngA), young_odds_ratio: odds(tbl(cataract, oa, youngA)) },
    lipid_retinopathy: { table: tbl(lipRet.A, lipRet.B), odds_ratio: odds(tbl(lipRet.A, lipRet.B)), note: name === 'A' ? 'effect present in A' : 'effect absent in B' }
  };
  return { bundle: { resourceType: 'Bundle', type: 'collection', meta: TAG, entry: res.map((resource) => ({ resource })) }, expected: exp };
}

function generate() { const out = {}; for (const n of ['A', 'B']) out[n] = build(n); return out; }

if (require.main === module) {
  const dir = path.join(__dirname, '..', 'test', 'fixtures', 'flagship');
  fs.mkdirSync(dir, { recursive: true });
  const g = generate();
  for (const n of ['A', 'B']) fs.writeFileSync(path.join(dir, `${n}.json`), JSON.stringify(g[n].bundle));
  fs.writeFileSync(path.join(dir, 'expected.json'), JSON.stringify({ note: 'Synthetic planted answers (plan 17, PD-34); not clinical. Patients are a001.. and b001..', A: g.A.expected, B: g.B.expected }, null, 2) + '\n');
  console.log(`flagship fixture: A ${g.A.bundle.entry.length} resources, B ${g.B.bundle.entry.length} resources`);
}
module.exports = { generate, N };
