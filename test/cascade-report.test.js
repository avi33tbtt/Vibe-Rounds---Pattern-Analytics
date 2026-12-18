// Row N9 tests: the HTML report of one tested question. Run: node --test test/cascade-report.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { generate } = require('../tools/make-flagship');
const { answer } = require('../cascade-routes');
const { renderReport, buildReport, esc } = require('../cascade-report');
const S = 'http://snomed.info/sct', el = (code, more) => ({ system: S, code, ...more });
const HYP = { scope: { require: [el('44054006')] }, steps: [el('38341003', { min_episodes: 2 }), el('709044004')], window: 600 };

function fromBundle(name) {
  const events = [], patients = [];
  for (const { resource: r } of generate()[name].bundle.entry) {
    if (r.resourceType === 'Patient') patients.push({ id: r.id, birth: r.birthDate, gender: r.gender || null });
    if (r.resourceType === 'Condition') { const t = r.onsetDateTime || null; events.push({ patient: r.subject.reference.slice(8), resource: 'Condition', system: S, code: r.code.coding[0].code, t, t_precision: t ? (t.length === 10 ? 'day' : 'month') : null, value_num: null, unit: null, status: 'active' }); }
    if (r.resourceType === 'Encounter') events.push({ patient: r.subject.reference.slice(8), resource: 'Encounter', system: null, code: null, t: r.period.start, t_precision: 'day', value_num: null, unit: null, status: 'finished' });
  }
  return { events, patients };
}
const META = { batch: 'demo', dataset: { hash: 'abc123', counts: { fhir_patient: 200 } }, missingness: [{ resource: 'Condition', total: 100, no_time: 7, no_code: 0, numeric_values: 0, no_unit: 0 }], generated: '2026-12-18' };

test('A: the report names every required part and the planted numbers', () => {
  const d = fromBundle('A'), out = answer(d.events, d.patients, HYP), html = renderReport(out, META);
  assert.match(html, /^<!doctype html>/);
  for (const h of ['Definition', 'Dataset version', 'Denominators', 'Strength and intervals', 'Time between steps', 'Strata beside the crude result', 'Missingness', 'Limitations']) assert.ok(html.includes(`<h2>${h}`), h);
  assert.ok(html.includes('Answer: found'));
  assert.ok(html.includes(out.hypothesis_hash) && html.includes('abc123') && html.includes('pre-specified'));
  assert.ok(html.includes('<td>24</td>') && html.includes('<td>46</td>'), 'the 2x2 table is shown (24, 6, 6, 46)');
  assert.ok(html.includes('<td>200</td>'), 'denominator: all patients');
  assert.ok(html.includes('<td>7</td>'), 'record-level missingness');
  assert.ok(/not a cause/.test(html) && /Confounding by indication/.test(html));
});

test('the report holds no patient id and no per-patient list, and escapes text', () => {
  const d = fromBundle('A'), out = answer(d.events, d.patients, HYP), html = renderReport(out, META);
  assert.ok(!/"?\b[ab]0\d\d\b/.test(html.replace(/<style>.*<\/style>/, '')), 'no patient id');
  assert.ok(html.includes(out.description.replace(/&/g, '&amp;')) || html.includes('38341003'), 'the definition names the codes the owner chose');
  assert.ok(!/"patients":\[|<td>(complete|partial)<\/td>/.test(html), 'no per-patient rows');
  const evil = renderReport(out, { ...META, batch: '<script>alert(1)</script>', generated: '"><img src=x>' });
  assert.ok(!evil.includes('<script>alert') && !evil.includes('<img src=x>'));
  assert.strictEqual(esc("<&>\"'"), '&lt;&amp;&gt;&quot;&#39;');
});

test('small cells stay hidden: withheld measures say so and no hidden count appears', () => {
  const d = fromBundle('A'), few = { events: d.events, patients: d.patients.slice(0, 20) };
  const out = answer(few.events, few.patients, HYP), html = renderReport(out, META);
  assert.ok(out.strength.measures === null && html.includes('withheld because a table cell is under 5'));
  assert.ok(html.includes('&lt;5'), 'hidden counts show as <5');
  assert.ok(html.includes('Answer: insufficient data'));
});

test('B: the dataset where the effect is absent gives its own state, and the strata note appears when strata disagree', () => {
  const d = fromBundle('B'), out = answer(d.events, d.patients, HYP), html = renderReport(out, META);
  assert.ok(html.includes(`Answer: ${out.answer_state.state.replace(/_/g, ' ')}`));
  assert.strictEqual(html.includes('points the other way from the crude result:'), out.strata.disagreement);
});

test('buildReport only sends SELECTs for a checked batch and returns the report', async () => {
  const d = fromBundle('A'), seen = [];
  const db = { query: async (sql) => { seen.push(sql); if (/fhir_patient_demo/.test(sql) && /to_char/.test(sql)) return { rows: d.patients }; if (/FROM cce_demo GROUP BY/.test(sql)) return { rows: META.missingness }; if (/md5\(/.test(sql)) return { rows: [{ id: 'r1', h: 'h1' }] }; return { rows: d.events }; } };
  const html = await buildReport(db, 'demo', HYP, { generated: '2026-12-18' });
  assert.ok(html.includes('Answer: found') && html.includes('Created 2026-12-18'));
  assert.ok(seen.length > 3 && seen.every((s) => /^\s*SELECT/i.test(s)));
  await assert.rejects(() => buildReport(db, 'x;drop', HYP), /Invalid batch/);
  await assert.rejects(() => buildReport(db, 'demo', { steps: [] }), /invalid hypothesis/);
});
