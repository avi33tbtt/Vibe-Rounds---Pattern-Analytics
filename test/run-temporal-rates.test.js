// Row C11f tests: runTemporal and runRates on the planted fixture (summaries built in memory from the bundle through the miner's own window functions: no database).
// Run: node --test test/run-temporal-rates.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { runTemporal, runRates, readRunParams } = require('../run');
const T = require('../miner-temporal');

const DIR = path.join(__dirname, 'fixtures', 'planted');
const bundle = JSON.parse(fs.readFileSync(path.join(DIR, 'bundle.json'), 'utf8'));
const X = JSON.parse(fs.readFileSync(path.join(DIR, 'expected.json'), 'utf8'));
const res = bundle.entry.map((e) => e.resource).filter((r) => r.resourceType !== 'Patient');
const patients = [...new Set(bundle.entry.map((e) => e.resource).filter((r) => r.resourceType === 'Patient').map((r) => r.id))];
const rowsOf = (el) => res.filter((r) => r.code.coding[0].code === el.code).map((r) => ({
  p: r.subject.reference.replace('Patient/', ''), t: r.onsetDateTime || r.effectiveDateTime, kind: r.onsetDateTime ? 'onset' : 'effective', precision: 'day',
  value: r.valueQuantity ? r.valueQuantity.value : null, unit: r.valueQuantity ? r.valueQuantity.unit : null }));
const timeOf = (x) => ({ t: x.t, kind: x.kind, precision: x.precision });
const first = (rows) => rows.slice().sort((a, b) => (a.t < b.t ? -1 : 1))[0];
const code = (k) => X.codes[k], LOINC = { system: 'http://loinc.org', code: X.association_dm2_hba1c.loinc };

const source = {
  temporal: async (anchor, lab, params) => {
    const A = rowsOf(anchor), L = rowsOf(lab);
    const pairs = patients.map((p) => {
      const a = first(A.filter((r) => r.p === p).concat([]).length ? A.filter((r) => r.p === p) : [{ t: null }]);
      const w = T.patientWindows(A.some((r) => r.p === p) ? timeOf(a) : null, L.filter((r) => r.p === p).map((r) => ({ ...timeOf(r), value: r.value, unit: r.unit })), params);
      return { pre: w.pre, post: w.post };
    });
    return T.changeSummary(pairs, params);
  },
  rates: async (anchor, event, params) => {
    const A = rowsOf(anchor), E = rowsOf(event);
    return T.eventRates(patients.map((p) => T.eventWindows(A.some((r) => r.p === p) ? timeOf(first(A.filter((r) => r.p === p))) : null, E.filter((r) => r.p === p).map(timeOf), params)), params);
  }
};
const block = (kind, over) => readRunParams([kind], { [kind]: over }).params[kind];
const TP = (over) => block('temporal', { unit: '%', window_days: 1000, allow_kind_pairs: [['onset', 'effective']], ...over });
const RP = (over) => block('rate', { window_days: 730, ...over });
const T1 = [{ anchor: code('dm2'), lab: LOINC }];
const R2 = [{ anchor: code('dm2'), event: code('sprain') }, { anchor: code('dm2'), event: code('rhinitis') }];

test('planted HbA1c around DM2 onset: one value per patient, all after the anchor, so no pre/post pair: insufficient_data (too_few_pairs), nothing computed', async () => {
  const r = await runTemporal(source, TP({}), { targets: T1 });
  const it = r.items[0];
  assert.deepStrictEqual([r.kind, r.tests, it.status, it.reasons, it.stats, it.q], ['temporal', 0, 'insufficient_data', ['too_few_pairs'], null, null]);
  assert.deepStrictEqual([it.rule.table.n_pairs, it.rule.table.only_post, it.rule.n_patients], ['<5', 16, null]);   // 0 pairs hidden; total hidden with it (16 of the 20 DM2 patients have an HbA1c, 4 do not)
  assert.strictEqual(r.untested.length, 1);
});

test('a window too short for the HbA1c (580 days away) puts every value outside: still no pairs, the 20 patients with an anchor are all left out and counted', async () => {
  const r = await runTemporal(source, TP({ window_days: 100 }), { targets: T1, mask: false });
  assert.deepStrictEqual([r.items[0].summary.n_pairs, r.items[0].summary.neither, r.items[0].summary.n_patients], [0, 40, 40]);
});

test('planted rates: of the 20 DM2 patients 10 have a sprain and 10 a rhinitis, each AFTER onset: up 10, tied 10, down 0, none before, ratio undefined so weak, never supported', async () => {
  const r = await runRates(source, RP({}), { targets: R2, mask: false });
  assert.deepStrictEqual([r.kind, r.tests, r.untested.length], ['rate', 2, 0]);
  for (const it of r.items) {
    assert.deepStrictEqual([it.summary.exposed, it.summary.usable, it.summary.up, it.summary.down, it.summary.events_pre, it.summary.events_post], [20, 20, 10, 0, 0, 10]);
    assert.strictEqual(it.summary.tied, 10);
    assert.deepStrictEqual([it.stats.ratio, it.stats.direction, it.stats.p < 0.01, it.status, it.reasons], [null, 'up', true, 'weak', ['ratio_undefined']]);
    assert.ok(it.q >= it.stats.p && it.q <= 1);
  }
});

test('masked by default: down and events before are 0, so they show <5 (tied is 10 and shows) and the totals, rates, ratio, p and q are null; no summary; the status word stays', async () => {
  const r = await runRates(source, RP({}), { targets: R2 });
  const it = r.items[0];
  assert.deepStrictEqual([it.rule.table.down, it.rule.table.tied, it.rule.table.events_pre, it.rule.table.exposed, it.rule.n_patients], ['<5', 10, '<5', 20, null]);
  assert.deepStrictEqual([it.stats, it.q, it.summary, it.status], [null, null, undefined, 'weak']);
});

test('the parameters decide: min_usable above the 20 usable patients, or a 100% date share, makes the rate insufficient_data; the anchor with no events is untested', async () => {
  const few = await runRates(source, RP({ min_usable: 25 }), { targets: R2, mask: false });
  assert.deepStrictEqual([few.items[0].status, few.items[0].reasons, few.tests, few.untested.length], ['insufficient_data', ['too_few_usable'], 0, 2]);
  const none = await runRates(source, RP({}), { targets: [{ anchor: code('dm2'), event: code('fever') }], mask: false });
  assert.deepStrictEqual([none.items[0].status, none.tests], ['insufficient_data', 0]);
  assert.deepStrictEqual(none.untested.map((u) => u.reasons[0]), none.items[0].reasons.slice(0, 1));
});

test('targets and source are required; progress and cancel work; no causal wording', async () => {
  await assert.rejects(runRates(source, RP({}), {}), /targets/);
  await assert.rejects(runTemporal({}, TP({}), { targets: T1 }), /source needs/);
  await assert.rejects(runRates(source, null, { targets: R2 }), /rate block/);
  const seen = [];
  const r = await runRates(source, RP({}), { targets: R2, onProgress: (d, t) => seen.push([d, t]) });
  assert.deepStrictEqual(seen, [[1, 2], [2, 2]]);
  assert.ok(!/caus/i.test(JSON.stringify(r.items.map((i) => [i.status, i.reasons]))));
  let n = 0;
  await assert.rejects(runRates(source, RP({}), { targets: R2, isCancelled: () => ++n > 1 }), (e) => e.code === 'cancelled');
});
