// Row N11 (release R1 gate): the flagship question end to end on datasets A and B, checked against expected.json.
// Path: bundle -> events -> answer (state, strength, strata, alternative orders) -> report -> rerun on the second dataset.
// Pure part always runs. The PostgreSQL part (import mapping, cce view, loadBatch, buildReport) needs SMOKE_DATABASE_URL (a throwaway database).
// Run: node --test test/flagship-e2e.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { generate } = require('../tools/make-flagship');
const { answer, compare } = require('../cascade-routes');
const { loadBatch } = require('../cascade-test');
const { renderReport, buildReport } = require('../cascade-report');
const { FHIR_TABLES, ORG_TABLE, ddlFor } = require('../fhir-tables');
const { DEFS, mapResource, safeJson } = require('../fhir-map');
const { viewSql } = require('../cce');
const X = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'flagship', 'expected.json'), 'utf8'));
const S = 'http://snomed.info/sct', el = (code, more) => ({ system: S, code, ...more });
// the flagship question: diabetes, repeated hypertension, then CKD within 600 days (demo codes, PD-8)
const HYP = { scope: { require: [el('44054006')] }, steps: [el('38341003', { min_episodes: 2 }), el('709044004')], window: 600 };
const url = process.env.SMOKE_DATABASE_URL;
if (!url) console.log('SKIP flagship-e2e PostgreSQL part: SMOKE_DATABASE_URL is not set, nothing was checked on PostgreSQL.');

const G = generate();
function fromBundle(name) {
  const events = [], patients = [];
  for (const { resource: r } of G[name].bundle.entry) {
    if (r.resourceType === 'Patient') patients.push({ id: r.id, birth: r.birthDate, gender: r.gender || null });
    if (r.resourceType === 'Condition') { const t = r.onsetDateTime || null; events.push({ patient: r.subject.reference.slice(8), resource: 'Condition', system: S, code: r.code.coding[0].code, t, t_precision: t ? (t.length === 10 ? 'day' : 'month') : null, value_num: null, unit: null, status: 'active' }); }
    if (r.resourceType === 'Encounter') events.push({ patient: r.subject.reference.slice(8), resource: 'Encounter', system: null, code: null, t: r.period.start, t_precision: 'day', value_num: null, unit: null, status: 'finished' });
  }
  return { events, patients };
}

// everything the plan promises for the flagship answer, against the planted values
function check(out, name) {
  const f = X[name].flagship_dm2_repeated_htn_then_ckd, t = f.table;
  assert.strictEqual(out.answer_state.state, 'found');
  assert.strictEqual(out.label, 'pre-specified');
  // 2x2: CKD patients with month-only dates are left out, never guessed into a cell; short follow-up is left out too (not "did not happen")
  assert.deepStrictEqual(out.strength.table, { a: t.a_and_b - f.ckd_onset_month_only, b: t.a_only - f.short_follow_up_no_ckd, c: t.b_only, d: t.neither - 8 });
  assert.strictEqual(out.strength.left_out.excluded, 100 + f.ckd_onset_month_only + f.undated_htn_patients);
  assert.strictEqual(out.strength.left_out.not_followed_up, '<5');                 // 4 patients: small cell stays hidden (PD-10)
  const tab = out.strength.table, or = (tab.a * tab.d) / (tab.b * tab.c);
  assert.ok(Math.abs(out.strength.measures.odds_ratio - or) < 1e-9);
  assert.ok(out.strength.measures.or_ci95[0] > 1);                                   // direction positive
  // time between the steps: day-precision patients only
  assert.strictEqual(out.intervals.gaps[0].n_measured, f.lag_days_n_day_precision);
  assert.strictEqual(out.intervals.gaps[0].median, f.lag_days_median_day_precision);
  // bias checks (PD-33): crude beside all four strata sets; every stratum is either assessed or says it cannot be
  assert.deepStrictEqual(Object.keys(out.strata.strata).sort(), ['age_band', 'encounters', 'observation', 'sex']);
  assert.deepStrictEqual(out.strata.crude.table, out.strength.table);
  assert.strictEqual(out.strata.crude_direction, 'positive');
  for (const rows of Object.values(out.strata.strata)) for (const s of rows) assert.ok(typeof s.assessable === 'boolean' && (s.assessable || s.measures === null));
  assert.ok(out.alternative_orders);
  // associations only (PD-9), no invented clinical claim
  assert.ok(out.limitations.some((l) => /not a cause/.test(l)));
  // masking: no number under 5 is shown anywhere in the counts
  for (const v of [...Object.values(out.by_class), ...Object.values(out.excluded_by_reason)]) assert.ok(v === '<5' || v >= 5);
}

const outs = {};
for (const name of ['A', 'B']) {
  test(`${name}: flagship answer matches the planted answers`, () => {
    const { events, patients } = fromBundle(name);
    outs[name] = answer(events, patients, HYP);
    check(outs[name], name);
  });
  test(`${name}: report is built, holds the answer and no patient id, date or code value`, () => {
    const { events, patients } = fromBundle(name);
    const html = renderReport({ ...answer(events, patients, HYP), batch: `demo_${name}` }, { batch: `demo_${name}`, dataset: { hash: 'h', counts: {} }, missingness: [], generated: 'now' });
    assert.match(html, /found/);
    assert.match(html, /pre-specified/);
    assert.doesNotMatch(html, new RegExp(`\\b${name.toLowerCase()}\\d{3}\\b`));        // no patient id such as a008
    assert.doesNotMatch(html, /\b(19|20)\d\d-\d\d-\d\d\b/);                       // no patient date
  });
}

test('rerun on the second dataset: same direction, both found, comparison is shown not called a replication', () => {
  const c = compare({ ...outs.A, batch: 'A' }, { ...outs.B, batch: 'B' });
  assert.strictEqual(c.first.state, 'found'); assert.strictEqual(c.second.state, 'found');
  assert.strictEqual(c.same_direction, true);
  assert.strictEqual(c.ci_overlap, true);
  assert.ok(c.size_ratio > 0 && c.size_ratio < 1);          // planted: the effect is a little smaller in B (OR 16.5 against 27 crude)
  assert.match(c.note, /not proof/);
});

test('the same definition gives the same hash on A and B (one definition, two batches)', () => {
  assert.strictEqual(outs.A.hypothesis_hash, outs.B.hypothesis_hash);
});

for (const name of ['A', 'B']) {
  test(`${name}: PostgreSQL end to end (mapping, cce view, loadBatch, answer, buildReport)`, { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
    const { Client } = require('pg');
    const batch = `flag_${name.toLowerCase()}_${process.pid}`;
    const db = new Client({ connectionString: url });
    await db.connect();
    try {
      for (const sql of ddlFor(batch)) await db.query(sql);
      for (const { resource: r } of G[name].bundle.entry) {
        const m = mapResource(r, r.id, safeJson(r), batch);
        if (!m) continue;
        const [key, values] = m, d = DEFS[key];
        await db.query(`INSERT INTO ${d.tbl}_${batch} (${d.cols.join(', ')}) VALUES (${values.map((_, i) => `$${i + 1}`).join(', ')})`, values);
      }
      await db.query(viewSql(batch));
      const { events, patients } = await loadBatch(db, batch);
      const out = answer(events, patients, HYP);
      check(out, name);
      assert.deepStrictEqual(out.strength.table, outs[name].strength.table);       // the database path and the bundle path agree
      const html = await buildReport(db, batch, HYP);
      assert.match(html, /found/);
      assert.doesNotMatch(html, new RegExp(`\\b${name.toLowerCase()}\\d{3}\\b`));
    } finally {
      await db.query(`DROP VIEW IF EXISTS cce_${batch}`);
      for (const t of [...FHIR_TABLES.map((x) => x.tbl), ORG_TABLE]) await db.query(`DROP TABLE IF EXISTS ${t}_${batch}`);
      await db.end();
    }
  });
}
