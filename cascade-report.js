// VibeRounds Pattern Analytics: HTML report of one tested question (row N9, plan section 17 and CS4). Pure renderer plus one loader.
// - renderReport(out, meta): out = the answer of cascade-routes.js answer() (already masked: counts under 5 show as "<5", PD-10),
//   meta = { batch, dataset: { hash, counts }, missingness: [rows of cce-quality.js], generated }. Returns one self-contained HTML string.
// - buildReport(db, batch, hypothesis): read-only SELECTs, then answer() and renderReport(). db needs query(sql).
// The report shows: definition, dataset version, denominators, times between steps, answer state, strength, strata, missingness, limitations.
// It holds no patient id, no date of a patient and no code value (PD-10). Every text is escaped. A missing record is never "did not happen".
// Self-test: node cascade-report.js --selftest
'use strict';
const { loadBatch } = require('./cascade-test');
const { answer } = require('./cascade-routes');
const { datasetVersion, missingness } = require('./cce-quality');
const { validSuffix } = require('./fhir-tables');

const esc = (x) => String(x === null || x === undefined ? '' : x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (x, d = 2) => (x === null || x === undefined ? 'withheld' : typeof x === 'number' ? (Number.isInteger(x) ? String(x) : x.toFixed(d)) : esc(x));
const cell = (x) => (x === null || x === undefined ? 'n/a' : esc(x));
const table = (head, rows) => `<table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${cell(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
const list = (items) => `<ul>${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`;
const section = (title, body) => `<section><h2>${esc(title)}</h2>${body}</section>`;
const pairs = (o) => Object.entries(o || {}).map(([k, v]) => [k.replace(/_/g, ' '), v]);

const CSS = 'body{font-family:system-ui,sans-serif;max-width:60rem;margin:2rem auto;padding:0 1rem;color:#1a1a1a;background:#fff}h1{font-size:1.5rem}h2{font-size:1.15rem;margin-top:2rem;border-bottom:1px solid #ccc}'
  + 'table{border-collapse:collapse;margin:.5rem 0}th,td{border:1px solid #ccc;padding:.25rem .6rem;text-align:left}.state{font-size:1.2rem;font-weight:600}.note{color:#555}.warn{background:#fff4d6;padding:.5rem .8rem}'
  + '@media (prefers-color-scheme:dark){body{background:#161616;color:#eee}th,td,h2{border-color:#555}.note{color:#aaa}.warn{background:#4a3c10}}@media print{body{max-width:none}}';

function renderReport(out, meta = {}) {
  if (!out || !out.answer_state || !out.strength) throw new Error('report needs the answer of a tested question');
  const st = out.answer_state, s = out.strength, m = s.measures, ds = meta.dataset || {};
  const parts = [];
  parts.push(`<p class="state">Answer: ${esc(st.state.replace(/_/g, ' '))}</p><p>${esc(st.reason)}</p><p class="note">Result label: ${esc(out.label)}. An association in this dataset, not a cause and not a claim of clinical use.</p>`);
  parts.push(section('Definition', `<p>${esc(out.description)}</p><p class="note">Definition hash: ${esc(out.hypothesis_hash)}</p>` + table(['Threshold', 'Value'], pairs(st.thresholds))));
  parts.push(section('Dataset version', table(['Item', 'Value'], [['Batch', meta.batch], ['Content hash', ds.hash], ...pairs(ds.counts).map(([k, v]) => [`Rows in ${k}`, v])])));
  parts.push(section('Denominators', table(['Group', 'Patients'], [['All patients in the batch', out.total], ['Eligible', out.eligible], ...pairs(out.by_class).map(([k, v]) => [`Class: ${k}`, v])])
    + '<p>2x2 table (step 1 reached or not, against the last step):</p>' + table(['Cell', 'Patients'], [['a: step 1 and last step in time', s.table.a], ['b: step 1, last step not recorded in time', s.table.b], ['c: no step 1, last step recorded', s.table.c], ['d: no step 1, last step absent', s.table.d]])
    + '<p>Left out of the table, never counted as "did not happen":</p>' + table(['Reason', 'Patients'], pairs(s.left_out))));
  parts.push(section('Strength and intervals', m
    ? table(['Measure', 'Value'], [['Odds ratio', num(m.odds_ratio)], ['95% interval', `${num(m.or_ci95[0])} to ${num(m.or_ci95[1])}`], ['Fisher exact p', num(m.fisher_p, 4)], ['Share complete among exposed', num(m.share_complete_exposed)], ['Share with last step, unexposed', num(m.share_last_step_unexposed)]]) + (m.haldane_corrected ? '<p class="note">A zero cell was corrected (Haldane).</p>' : '')
    : '<p class="warn">Measures are withheld because a table cell is under 5 (small cells are hidden).</p>'));
  const gaps = out.intervals.gaps.map((g, i) => [`Step ${i + 1} to ${i + 2}`, g.n_measured, g.median, g.q1, g.q3]);
  parts.push(section('Time between steps (days)', table(['Interval', 'Patients measured', 'Median', 'Quartile 1', 'Quartile 3'], [...gaps, ['First to last step', out.intervals.span.n_measured, out.intervals.span.median, out.intervals.span.q1, out.intervals.span.q3]]) + '<p class="note">Numbers are withheld (n/a) when fewer than 5 patients measured the interval.</p>'));
  const order = out.alternative_orders.map((o) => [o.is_original ? 'original' : 'other', o.order, o.by_class.complete, o.strength.measures ? num(o.strength.measures.odds_ratio) : 'withheld']);
  parts.push(section('Other orders of the same steps', table(['Order', 'Sequence', 'Complete', 'Odds ratio'], order)));
  const sr = out.strata, dis = sr.disagreement ? `<p class="warn">${esc(sr.disagreement_note)}</p>` : '<p>No assessable stratum points the other way from the crude result.</p>';
  const rows = []; for (const [dim, list2] of Object.entries(sr.strata)) for (const x of list2) rows.push([dim.replace(/_/g, ' '), x.stratum, x.patients, x.measures ? num(x.measures.odds_ratio) : 'withheld', x.assessable ? (x.disagrees ? 'disagrees' : 'agrees') : 'not assessable']);
  parts.push(section('Strata beside the crude result', dis + table(['Stratum type', 'Stratum', 'Patients', 'Odds ratio', 'Against crude'], rows)
    + (sr.reverse_order ? `<p>Reverse order, patients with the whole reversed sequence: ${esc(sr.reverse_order.complete)}</p>` : '')));
  const mr = (meta.missingness || []).map((r) => [r.resource, r.total, r.no_time, r.no_code, r.numeric_values, r.no_unit]);
  parts.push(section('Missingness', '<p>Patients excluded or left out, by reason:</p>' + table(['Reason', 'Patients'], pairs(out.excluded_by_reason)) + (mr.length ? '<p>Records in the batch with a missing field:</p>' + table(['Resource', 'Records', 'No time', 'No code', 'Numeric values', 'Number without unit'], mr) : '<p class="note">Record-level missingness was not loaded.</p>')));
  const lim = [...new Set([...out.limitations, ...s.limitations, ...sr.limitations])];
  parts.push(section('Limitations', list(lim)));
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Tested question report</title><style>${CSS}</style></head><body><h1>Tested question: report</h1><p class="note">VibeRounds Pattern Analytics prototype. Synthetic or de-identified data only. Not for clinical use.${meta.generated ? ` Created ${esc(meta.generated)}.` : ''}</p>${parts.join('')}</body></html>`;
}

async function buildReport(db, batch, hypothesis, opts = {}) {
  if (!validSuffix(batch)) throw new Error('Invalid batch id');
  const { events, patients } = await loadBatch(db, batch);
  const out = answer(events, patients, hypothesis);
  const [dataset, miss] = await Promise.all([datasetVersion(db, batch), missingness(db, batch)]);
  return renderReport(out, { batch, dataset, missingness: miss, generated: opts.generated });
}

module.exports = { esc, renderReport, buildReport };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  assert.strictEqual(esc('<a href="x">&\'</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;');
  assert.throws(() => renderReport({}), /needs the answer/);
  buildReport({ query: async () => ({ rows: [] }) }, 'x;drop', {}).then(() => assert.fail('bad batch accepted'), (e) => assert.match(e.message, /Invalid batch/))
    .then(() => console.log('cascade-report.js selftest: ok')).catch((e) => { console.error(e); process.exit(1); });
}
