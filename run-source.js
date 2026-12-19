// VibeRounds Pattern Analytics: the data source of a discovery run, part 1 (row C12a, plan 5.2 and 10). Binds the database to the runner of run.js, which itself never touches it.
// makeRunSource(db, batch) gives the `source` object that runAssociation, runSequence, runTemporal, runRates and runAnomaly ask for. db is the READ-ONLY pool (getReadonly); the batch id is checked by validSuffix.
// - dictionary(): the element dictionary of the batch (elements-routes.js dictionarySql, the same rows /api/elements gives), cut to LIMIT rows (the query reads one more to know it is cut), most patients first.
// - pairCounts(pair): the 2x2 patient counts of one pair (miner-assoc.js pairCountsQuery, checked by countsOf).
// - seqCounts(pair, { window_days }): the order counts of one ordered pair (miner-seq.js seqCountsQuery).
// - temporal(anchor, lab, params): the aggregate row of temporalQuery; rates(anchor, event, params): the aggregate row of rateQuery. The runner checks them again (temporalSummaryOf, rateSummaryOf).
// Counts only: every query returns whole numbers, medians or quartiles, never a patient id, a date or a record. Every statement is parameterised and SELECT only; a statement that is not is refused before it is sent. Each call is ONE statement.
// Row C12b (part 2): outlierItems(outlierParams) gives one { id, value, unit } per patient for patientOutliers (miner-anomaly.js), inside the job only. WHAT is measured is not a threshold, so it is given when the source is made: makeRunSource(db, batch, { outlier: target }).
// kind 'value': target { lab } (an element { system, code }): per patient ONE number, the latest dated row of that lab with a number (a row in the run's unit first, so a mixed-unit patient is not counted as a mismatch for nothing; ties: later time text, then the smaller value). A row in another unit keeps its own unit (never converted) and patientOutliers counts it unit_mismatch.
// kind 'interval': target { from, to } (two elements): per patient the days from the FIRST dated row of `from` to the FIRST dated row of `to` (as in miner-seq.js and miner-temporal.js). The value is null (counted no_value, never guessed) when a row is missing, a time is coarser than day, the two time kinds differ (PD-12) or `to` is before `from` (an interval is never negative). The unit is 'days'.
// Every real patient of the batch is one item (patients with nothing to measure have value null). The ids are the patients' own ids: they go to patientOutliers INSIDE the job and the masked result shows none of them. They are not logged and not audited. The read is cut into BUCKETS patient buckets (one statement each, a yield between) so no statement scans everything at once; a patient is in one bucket only, so the pieces add up to the whole.
// Row O6e: numeric(anchor, labA, labB, params) is the aggregate row of numericQuery (miner-numeric.js), ONE statement, whole numbers and correlations only.
// Row O4e: the cascade source. sequences({ isCancelled, onProgress, scope, params, resources (row O5b: the types of the mode, miner-cascade.js modeResources) }) is buildSequences (miner-cascade.js: chunked, progress, cancel) over the batch; cascadeTable(hypothesis, { isCancelled }) is testBatchChunked (cascade-test.js) and gives the cascade-test result (patient rows stay inside the job); cascadeStrata(hypothesis, { isCancelled, mask }) loads the batch bucket by bucket and gives the cascade-strata.js stratify result. All reads are parameterised SELECTs on the read-only pool; a cancel throws code 'cancelled' (the runner of run.js knows it). Heavy: only inside a job.
// Heavy work (TRACKER rule 10): one statement per pair, so a run's job calls these one after another with a yield between kinds, never inside a request.
// Self-test: node run-source.js --selftest
'use strict';

const { validSuffix } = require('./fhir-tables');
const { dictionarySql, LIMIT } = require('./elements-routes');
const A = require('./miner-assoc');
const S = require('./miner-seq');
const T = require('./miner-temporal');
const N = require('./miner-numeric');

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const bad = (msg) => { const e = new Error(msg); e.code = 'invalid'; throw e; };
const BUCKETS = 8;
const isStr = (x) => typeof x === 'string' && x.trim() !== '';
const elementOf = (e, who) => {
  if (!isObj(e) || !isStr(e.system) || !isStr(e.code)) bad(`${who} needs a system and a code`);
  if (e.value_rule !== undefined || e.min_episodes !== undefined || e.window !== undefined) bad(`${who}: value rules, episode counts and windows are not supported for counts yet`);
  return e;
};
const REAL = (c) => `NULLIF(btrim(${c}), '') IS NOT NULL AND ${c} <> 'unknown'`;
const IN_BUCKET = (c) => `((hashtext(${c})::bigint % $%N::int) + $%N::int) % $%N::int = $%M::int`;
// outlierQuery(batch, kind, target, params, bucket): { text, values } for ONE bucket; one parameterised SELECT over cce_<batch>, one row per real patient of that bucket: { id, value, unit }.
function outlierQuery(batch, kind, target, params, bucket) {
  if (!validSuffix(batch)) bad('Invalid batch id');
  if (!Number.isInteger(bucket) || bucket < 0 || bucket >= BUCKETS) bad('bucket is out of range');
  const t = isObj(target) ? target : {};
  const inb = (c, n, m) => IN_BUCKET(c).replace(/\$%N/g, () => `$${n}`).replace("$%M", () => `$${m}`);
  if (kind === 'value') {
    const lab = elementOf(t.lab, 'outlier target lab');
    if (!isStr(params.unit)) bad('params.unit must be the unit of the lab, as text');
    const text = `WITH pt AS (SELECT patient FROM cce_${batch} WHERE ${REAL('patient')} AND ${inb('patient', 4, 5)} GROUP BY patient),
lv AS (SELECT DISTINCT ON (l.patient) l.patient, l.value_num::float8 AS v, l.unit FROM cce_${batch} l
  WHERE ${REAL('l.patient')} AND ${inb('l.patient', 4, 5)} AND l.system = $1 AND l.code = $2 AND l.value_num IS NOT NULL
  ORDER BY l.patient, (l.unit IS DISTINCT FROM $3::text), (l.t IS NULL), l.t COLLATE "C" DESC, l.value_num)
SELECT pt.patient AS id, lv.v AS value, lv.unit AS unit FROM pt LEFT JOIN lv ON lv.patient = pt.patient ORDER BY pt.patient COLLATE "C"`;
    return { text, values: [lab.system, lab.code, params.unit, BUCKETS, bucket] };
  }
  const a = elementOf(t.from, 'outlier target from'), b = elementOf(t.to, 'outlier target to');
  const first = (alias, s, c) => `${alias} AS (SELECT DISTINCT ON (patient) patient, t, t_kind, t_precision FROM cce_${batch}
  WHERE ${REAL('patient')} AND ${inb('patient', 5, 6)} AND system = $${s} AND code = $${c} AND t IS NOT NULL
  ORDER BY patient, left(t, 10), t, t_kind, t_precision)`;
  const ok = "fa.t_precision IN ('day', 'instant') AND fb.t_precision IN ('day', 'instant') AND fa.t_kind = fb.t_kind AND left(fb.t, 10)::date >= left(fa.t, 10)::date";
  const text = `WITH pt AS (SELECT patient FROM cce_${batch} WHERE ${REAL('patient')} AND ${inb('patient', 5, 6)} GROUP BY patient),
${first('fa', 1, 2)},
${first('fb', 3, 4)}
SELECT pt.patient AS id, CASE WHEN ${ok} THEN (left(fb.t, 10)::date - left(fa.t, 10)::date)::float8 END AS value, 'days'::text AS unit
FROM pt LEFT JOIN fa ON fa.patient = pt.patient LEFT JOIN fb ON fb.patient = pt.patient ORDER BY pt.patient COLLATE "C"`;
  return { text, values: [a.system, a.code, b.system, b.code, BUCKETS, bucket] };
}

// The hypothesis of runCascade (run.js: { pattern, steps, window_days, min_gap_days?, max_gap_days? }) as the pre-specified hypothesis of cascade-def.js ({ steps, window, max_gap_days? }). That schema has no minimum gap, so a cascade mined with min_gap_days is refused here: dropping it would test a different pattern than the one mined.
function toHypothesis(h) {
  if (!isObj(h) || !Array.isArray(h.steps)) bad('the cascade hypothesis needs steps');
  if (h.min_gap_days !== undefined) bad('the cascade test has no minimum gap between steps: leave min_gap_days out of the run');
  return { steps: h.steps.map((e) => ({ system: e.system, code: e.code })), window: h.window_days, ...(h.max_gap_days !== undefined ? { max_gap_days: h.max_gap_days } : {}) };
}
const cancelledError = () => { const e = new Error('run cancelled'); e.code = 'cancelled'; return e; };

const READ_ONLY = /^\s*(SELECT|WITH)\b/i, WRITES = /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE|GRANT)\b/i;

function makeRunSource(db, batch, opts) {
  const o = isObj(opts) ? opts : {};
  if (!db || typeof db.query !== 'function') bad('makeRunSource needs the read-only database pool');
  if (!validSuffix(batch)) bad('Invalid batch id');
  const one = async (q) => {
    if (!READ_ONLY.test(q.text) || WRITES.test(q.text) || !Array.isArray(q.values)) bad('only a parameterised SELECT may be sent');
    const r = await db.query(q.text, q.values);
    return r.rows[0];
  };
  return {
    batch,
    async dictionary() {
      const sql = dictionarySql(batch);
      if (!READ_ONLY.test(sql) || WRITES.test(sql)) bad('only a SELECT may be sent');
      const r = await db.query(sql, []);
      return r.rows.slice(0, LIMIT);
    },
    pairCounts: async (pair) => A.countsOf(await one(A.pairCountsQuery(batch, pair))),
    seqCounts: async (pair, params) => S.seqCountsOf(await one(S.seqCountsQuery(batch, pair, params))),
    temporal: async (anchor, lab, params) => one(T.temporalQuery(batch, anchor, lab, params)),
    rates: async (anchor, event, params) => one(T.rateQuery(batch, anchor, event, params)),
    numeric: async (anchor, labA, labB, params) => { const row = await one(N.numericQuery(batch, anchor, labA, labB, params)); N.numericSummaryOf(row, params); return row; },   // row O6e: ONE aggregate row; checked here (a bad row is refused) and handed on as it is, the runner reads it with numericSummaryOf
    async sequences(q) {
      const x = isObj(q) ? q : {};
      const stop = typeof x.isCancelled === 'function' ? x.isCancelled : undefined;
      return require('./miner-cascade').buildSequences(db, batch, x.params, { shouldStop: stop, onProgress: x.onProgress, resources: x.resources });
    },
    async cascadeTable(hypothesis, q) {
      const x = isObj(q) ? q : {};
      const r = await require('./cascade-test').testBatchChunked(db, batch, toHypothesis(hypothesis), { shouldStop: typeof x.isCancelled === 'function' ? x.isCancelled : undefined });
      if (r.stopped) throw cancelledError();
      return r.result;
    },
    async cascadeStrata(hypothesis, q) {
      const x = isObj(q) ? q : {}, { runChunked, DEFAULT_BUCKETS } = require('./chunked'), CT = require('./cascade-test');
      const hyp = toHypothesis(hypothesis), events = [], patients = [], stop = typeof x.isCancelled === 'function' ? x.isCancelled : undefined;
      const r = await runChunked({ buckets: DEFAULT_BUCKETS, shouldStop: stop, work: async (b) => { const l = await CT.loadBucket(db, batch, DEFAULT_BUCKETS, b); for (const e of l.events) events.push(e); for (const p of l.patients) patients.push(p); return {}; } });
      if (r.stopped) throw cancelledError();
      return require('./cascade-strata').stratify(events, patients, hyp, { mask: x.mask !== false });
    },
    async outlierItems(params) {
      if (!isObj(params) || (params.kind !== 'value' && params.kind !== 'interval')) bad("params.kind must be 'value' or 'interval'");
      if (!isStr(params.unit)) bad('params.unit must be a text');
      if (params.kind === 'interval' && params.unit !== 'days') bad("an interval is counted in 'days'");
      if (!isObj(o.outlier)) bad('makeRunSource needs the outlier target ({ lab } or { from, to }) for outlierItems');
      const items = [];
      for (let k = 0; k < BUCKETS; k += 1) {
        const q = outlierQuery(batch, params.kind, o.outlier, params, k);
        if (!READ_ONLY.test(q.text) || WRITES.test(q.text) || !Array.isArray(q.values)) bad('only a parameterised SELECT may be sent');
        const r = await db.query(q.text, q.values);
        for (const row of r.rows) {
          if (!isStr(row.id)) bad('the outlier query gave a row without a patient');
          const v = row.value === null || row.value === undefined ? null : Number(row.value);
          if (v !== null && !Number.isFinite(v)) bad('the outlier query gave a value that is not a number');
          items.push({ id: row.id, value: v, unit: row.unit === undefined ? null : row.unit });
        }
        if (k < BUCKETS - 1) await new Promise((res) => setImmediate(res));     // yield between buckets (rule 10)
      }
      return items;
    }
  };
}

module.exports = { makeRunSource, outlierQuery, BUCKETS };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  (async () => {
    const sent = [];
    const db = { query: async (text, values) => { sent.push({ text, values }); return { rows: text.includes('GROUP BY resource') ? Array.from({ length: LIMIT + 1 }, (_, i) => ({ code: `c${i}` })) : [{ n: 10, both: 2, a_only: 3, b_only: 1, neither: 4 }] }; } };
    const src = makeRunSource(db, 'demo');
    assert.strictEqual((await src.dictionary()).length, LIMIT);
    const el = (code) => ({ system: 'S', code });
    assert.deepStrictEqual(await src.pairCounts({ a: el('a'), b: el('b') }), { n: 10, both: 2, a_only: 3, b_only: 1, neither: 4 });
    assert.ok(sent.every((c) => /^\s*(SELECT|WITH)/i.test(c.text) && Array.isArray(c.values)));
    assert.throws(() => makeRunSource(db, 'x;drop'), /Invalid batch id/);
    assert.throws(() => makeRunSource({}, 'demo'), /pool/);
    const ob = { query: async () => ({ rows: [{ id: 'p1', value: '2.5', unit: 'mg' }] }) };
    const items = await makeRunSource(ob, 'demo', { outlier: { lab: el('l') } }).outlierItems({ kind: 'value', unit: 'mg' });
    assert.deepStrictEqual([items.length, items[0]], [8, { id: 'p1', value: 2.5, unit: 'mg' }]);
    await assert.rejects(src.outlierItems({ kind: 'value', unit: 'mg' }), /outlier target/);
    console.log('run-source.js self-test ok');
  })().catch((e) => { console.error(e); process.exitCode = 1; });
}
