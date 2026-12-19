// VibeRounds Pattern Analytics: discovery run, part 1 (row C11b, plan 5.2, PD-11). Pure: no database, no patient data.
// DEMO_PARAMS holds the demo values of every threshold, one block per kind. They are DEMO values for a prototype (PD-9): they are stored with every run, shown in the demo-value banner, and never hard-coded in a miner.
// Kinds: association, sequence, temporal, rate (event rate), unexpected, rare, outlier, cascade (row O4a). Names are the ones the miners read (miner-assoc.js, miner-seq.js, miner-temporal.js, miner-anomaly.js).
// readRunParams(kinds, params) checks the whole parameter set of a run and returns what is stored with it: { kinds, params, demo_values, changed }.
// - params is { kind: { name: value } }; a block is read over the demo values of its kind. A name nobody reads, a kind that is not in the run's list, and a value out of range are refused, so a typo can never silently run on a default.
// - Data-specific settings have no demo value and must be given: temporal.unit (the lab unit), outlier.kind and outlier.unit. allow_kind_pairs is optional. They are not thresholds and never count as a change from the demo values.
// - demo_values is true when every threshold equals its demo value; changed lists the ones that do not, as 'kind.name'. The small-cell limits are never under 5 (cascade-strength.js MIN_CELL): a lower value is refused, not quietly raised.
// - Input is not changed; the result is a new object.
// Row O4a: the cascade kind. Its block (min_patients, max_length 1 to 10, window_days, max_patterns, min_cell, q_max) holds demo values; min_gap_days and max_gap_days are optional with no demo value: leaving them out means any later step, giving one lists it in changed. prefixSpan and cascadeTree (miner-cascade.js) read these names. min_patients and min_cell are never under 5 (refused, not raised).
// Row O5b: the cascade block also holds `mode` (PD-22): 'conditions' (Condition to Condition), 'observations' (Observation to Observation) or 'mixed' (both, the demo value); anything else is refused. It is a scope, not a threshold, but it is stored with the run and a mode other than mixed is listed in `changed` (the demo-value banner).
// runCascade gives source.sequences({ ..., resources: modeResources(mode) }) (miner-cascade.js, row O5a) and shows the mode in its result. A block without a mode reads as 'mixed'; a bad mode is refused. Mixed means Condition and Observation only: other resource types are not in a cascade in v1.
// A kind with no runner is refused by runDiscovery (BAD_RUN), never run as an empty group. Every kind has one since row O4e (the cascade group).
// Row O4b: runCascade(source, params, opts) is the mining step of the cascade kind. source: { sequences(o) => the buildSequences result (miner-cascade.js: { ok, status, stopped, reasons, n, sequences, n_sequences, ... }) } (the caller binds batch and the owner pool; o is { isCancelled, onProgress, scope, params }).
// params: the cascade block of readRunParams. opts: { scope, mask (default true), isCancelled(), onProgress(done, total) }. Steps: sequences, prefixSpan (min_patients, max_length, gaps), cascadeTree (max_patterns), the cell rule (PD-10: a cascade with fewer than min_cell patients is insufficient_data and not tested), the count of tests.
// items are the cascades (the maximal patterns of length 2 or more); the whole tree (every kept pattern, masked) is in result.tree. Not a cause (PD-9): every item is labelled exploratory (mined, not pre-specified).
// Row O4c: each cascade that passes the first cell rule (patients >= min_cell) is tested against patients without step 1: source.cascadeTable({ pattern, steps: [{ system, code }], window_days, min_gap_days?, max_gap_days? }, { isCancelled }) gives a cascade-test.js result (the patient rows with ids stay inside this function; only cascade-strength.js strength of it is kept).
// A cascade whose complete count a (step 1 and the last step within the window) is under min_cell, or that has no measures, is insufficient_data and not tested. tests = the cascades with a p value: the m for BH (adjustRun, FDR) and for finishRun. q is BH over exactly those p values (Fisher exact), worked out on the true counts first.
// status: supported when q <= q_max and the odds ratio interval is above 1; else unsupported, with reasons. With mask on, an item whose table has a hidden cell shows no measures and no q (they would give the count back); its status is still the true one, as in runSequence. Each item adds table, left_out, measures, limitations (strength) beside the crude numbers; strata come in O4d.
// Row O4d: each tested cascade also gets its strata beside the crude result: source.cascadeStrata(hypothesis, { isCancelled, mask }) gives a cascade-strata.js stratify result (the same hypothesis as cascadeTable; age band, sex, encounters, observation length, each with the same crude table). Kept per item: crude_direction, strata, strata_disagreement, disagreeing (the dimension and stratum that point the other way from the crude result), strata_note, reverse_order, strata_limitations.
// A source that returns an unmasked small count with the mask on is refused (PD-10). No adjusted model (PD-33); a disagreeing stratum is a warning that the crude association may come from age, sex, visits or follow-up length, not a verdict. Strata are not part of the test count or of q.
// onProgress(done, total): first the sequence phase of the source (done, total as buildSequences counts them), then one step per tested cascade.
// Not ok from the source (too few patients) gives no items and the status insufficient_data; a stop or a cancel throws code 'cancelled', nothing partial. The sequences stay inside this function: the result has counts and element names only, never a patient id or a step time. With mask false (owner) the exact counts are added.
// Row C11c: the run record in pa_run (run-schema.js). startRun(db, run, opts) inserts the row when a run starts, finishRun(db, id, nTests) sets n_tests and finished_at once, getRun(db, id) reads it back.
// run: { kind ('discovery' default or 'revalidation'), batches (list of batch ids), algorithm, algo_version, params (the readRunParams result), run_by (who started it: the owner of the run) }.
// startRun stores dataset_version = one { batch, counts, hash } per batch, from cce-quality.js datasetVersion. That reads every stored resource of the batch: HEAVY (TRACKER rule 10), so it belongs inside the run's job, never inside a request.
// opts.readDb is the read-only pool for it (default: db), opts.version replaces the function (a cached version, or a test). All SQL is parameterised; jsonb values travel as JSON text. No patient data is stored: counts, hashes and parameters.
// finishRun works once: a run that is already finished, or unknown, is refused (error code 'not_found'). Permission and audit belong to the routes (row C12); a run's owner is its run_by.
// Row C11d: runAssociation(source, params, opts) is the association kind of a run. No database in the runner: it only asks an injected source for counts.
// source: { dictionary: async () => element rows (as /api/elements gives them), pairCounts: async (pair) => { n, both, a_only, b_only, neither } } (the caller binds the batch and the read-only pool).
// params: the association block of readRunParams (min_exposed, min_cell, q_max, lift_min, lift_max, max_candidates). opts: { scope (default all pairs), mask (default true), isCancelled(), onProgress(done, total) }.
// Steps, in order: candidates, counts per pair, applyCellRule (PD-10), assocStats for pairs that passed, adjustRun (BH over the tested pairs), assignStatus. Returns { kind, items, tests, untested, candidates (totals, truncated flags) }.
// tests is the number of pairs that passed the small-cell rule: the m that finishRun stores. Each item: { pair, rule, stats, q, status, reasons }. Raw counts are added only when opts.mask is false (the owner's own view); with the default, small cells show '<5' and no total is given.
// A cancelled run (isCancelled() true between pairs) throws an error with code 'cancelled' and returns nothing partial.
// Row C11e: runSequence(source, params, opts) is the sequence kind, on the same pattern as runAssociation. source: { dictionary, seqCounts(pair, { window_days }) => counts of seqCountsOf shape } (the caller binds batch and read-only pool).
// params: the sequence block of readRunParams (min_exposed, min_cell, q_max, direction_min, window_days, max_candidates). Pairs come from candidates() (a is the element with the smaller key): the pair is tested once, and direction says a_first, b_first or balanced.
// Steps: candidates, order counts per pair, applyOrderCellRule (PD-10), seqStats for pairs that passed, adjustRun (BH over the tested pairs, the m stored by finishRun), seqStatus. Result and options as runAssociation: { kind: 'sequence', items, tests, untested, candidates }.
// Each item: { pair, rule, stats, q, status, reasons }. With the default mask, counts under 5 show '<5' and no total, and direction_share, ratio and p are left out of an item that has a hidden class (they would give it away); with opts.mask false (owner) they show and raw counts are added.
// Row C11f: runTemporal(source, params, opts) and runRates(source, params, opts): the pre/post change of a lab and the event rate before vs after an anchor. Same options and result shape as runAssociation.
// What is compared is not a threshold, so the targets come in opts.targets: runTemporal [{ anchor, lab }], runRates [{ anchor, event }] (elements { system, code }); at least one is needed. The window, unit and kind pairs are in params (the block of readRunParams).
// source.temporal(anchor, lab, params) gives the aggregate row of temporalQuery / changeSummary; source.rates(anchor, event, params) gives the row of rateQuery. Counts only: no database in the runner.
// Steps per target: the kind's cell rule (applyTemporalCellRule: min_pairs; applyRateCellRule: 70% usable dates and min_usable), then BH q across the targets that can be tested (the m for finishRun); a target with nothing to test (no change either way) is listed untested with reason nothing_to_test.
// runRates adds rateStatus (q_max, lift_min, lift_max). The temporal block has no q_max or lift in its parameters, so runTemporal reports the median change, quartiles, sign test p and q as a description: its status is null when tested and insufficient_data when not, never supported.
// Masking as in the miners: with the default, hidden counts show '<5' and everything that rests on them (totals, medians, rates, ratio, p, q) is null. q and p are worked out on the true counts first, and only the display is masked. mask false (owner) adds nothing hidden and the raw summary.
// Row O6d: runNumeric(source, params, opts): the numeric kind, the correlation of the within-patient changes of two labs around an anchor (miner-numeric.js, row O6). Same options and result shape as runTemporal; opts.targets [{ anchor, a, b }] (elements { system, code }), at least one.
// params: the numeric block of readRunParams (window_days, min_pairs, q_max, r_min, unit_a, unit_b, optional allow_kind_pairs; the units have no demo value and are never converted). source.numeric(anchor, a, b, params) gives the aggregate row of numericQuery; the runner checks it again (numericSummaryOf).
// Steps per target: applyNumericCellRule (min_pairs, never under 5; a change that does not vary is insufficient_data), then BH q across the targets that can be tested (the m for finishRun) on the SPEARMAN p (rank based, so one odd value does not decide it); Pearson is shown beside it as a description.
// Status: supported (q at most q_max AND |Spearman r| at least r_min), weak (one of the two), unsupported (neither), insufficient_data. Masking as runTemporal: hidden counts show '<5' and everything that rests on them (stats, q) is null; q is worked out on the true counts first. Not a cause (PD-9): a correlation of changes, crude and unadjusted.
// Row C11g: runAnomaly(source, params, opts): the three lead lists of the anomaly kinds, from ONE pass of association counts. params is the readRunParams result's params object (not one block): it runs the blocks it holds, among unexpected, rare and outlier.
// source: { dictionary, pairCounts(pair) } as for runAssociation, and outlierItems(outlierParams) => [{ id, value, unit }] (one per patient; only when the outlier block is given). Pairs: candidates() at the lowest min_exposed of the unexpected and rare blocks (opts.max_candidates caps, opts.scope narrows); each pair is counted once for both lists.
// unexpected: applyCellRule (PD-10) then rankUnexpected (Fisher p, BH q over all tested pairs, residual and q cuts, cap); its tests is the m for finishRun. rare: rareCombinations on the raw counts (no p, no q). outlier: patientOutliers. Each kept item then goes through applyAnomalyCellRule / patientOutliers masking (default mask true; false is the owner's view).
// Nothing here is a finding: result is always 'needs_investigation' (PD-9), and no kind has a supported or unsupported status. Returns { kind: 'anomaly', result, tests, unexpected, rare, outliers, candidates } with a list present only when its block was run (null otherwise).
// Row C11h: runDiscovery(job) is the whole run as ONE job (TRACKER rule 10; the caller makes it with registry.create({ owner, kind: 'discovery', steps: JOB_STEPS, total: discoveryTotal(params) }) and does not await it).
// job: { registry (jobs.js), id, db (owner pool: writes pa_run), readDb (read-only pool for the dataset version, default db), run: { batches, algorithm, algo_version, run_by, kind? }, params (the readRunParams result), source (one object with everything the kinds ask for), targets: { temporal, rate }, scope, version (a cached dataset version, or a test), logger }.
// Steps: start (the run record: startRun reads the dataset version, the heavy part), discover (one chunk per kind group, through chunked.js runChunked: progress n of N, a yield between chunks, cancel between chunks and between pairs), finish (finishRun sets n_tests once).
// Kind groups, in this order: association, sequence, temporal, rate, anomaly (unexpected, rare and outlier share one pass of counts), cascade (row O4e: runCascade; progress inside the group is the sequence phase, then one step per tested cascade; its tests join n_tests). n_tests is the sum of the tests of the groups: the m of each group's own multiple-testing step, stored with the run.
// The result is MASKED always (small cells '<5', no ids, no raw counts, no patient values): { run_id, batches, kinds, demo_values, changed, n_tests, results: { <group>: runner result } }. The owner's unmasked detail is a later row, behind its own permission. The partial holds counts only: groups done of N and tests so far.
// A run that is cancelled or fails stays unfinished in pa_run (append-only: no n_tests, no finished_at) and the job says cancelled or failed with a plain code (BAD_RUN for refused input, DISCOVERY_FAILED otherwise); the log gets the code, never the message (it can quote record values).
// Self-test: node run.js --selftest
'use strict';

const { MIN_CELL } = require('./cascade-strength');

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const bad = (msg) => { const e = new Error(msg); e.code = 'invalid'; throw e; };
const num = (x) => typeof x === 'number' && Number.isFinite(x);
const whole = (lo, hi = Infinity) => (x) => Number.isInteger(x) && x >= lo && x <= hi;
const range = (lo, hi, loOpen, hiOpen) => (x) => num(x) && (loOpen ? x > lo : x >= lo) && (hiOpen ? x < hi : x <= hi);
const text = (x) => typeof x === 'string' && x.trim() !== '';

// name: [check, message, demo value (undefined: no demo value)]
const SPEC = {
  association: {
    min_exposed: [whole(1), 'a whole number, 1 or more', 20], min_cell: [whole(MIN_CELL), `a whole number, ${MIN_CELL} or more`, 5], q_max: [range(0, 1, true, false), 'above 0 and at most 1', 0.05],
    lift_min: [range(1, Infinity, true, true), 'above 1', 1.5], lift_max: [range(0, 1, true, true), 'above 0 and below 1', 0.67], max_candidates: [whole(1, 20000), 'a whole number from 1 to 20000', 5000]
  },
  sequence: {
    min_exposed: [whole(1), 'a whole number, 1 or more', 20], min_cell: [whole(MIN_CELL), `a whole number, ${MIN_CELL} or more`, 5], q_max: [range(0, 1, true, false), 'above 0 and at most 1', 0.05],
    direction_min: [range(0.5, 1, true, false), 'above 0.5 and at most 1', 0.7], window_days: [whole(1), 'a whole number, 1 or more', 365], max_candidates: [whole(1, 20000), 'a whole number from 1 to 20000', 5000]
  },
  temporal: {
    window_days: [whole(1), 'a whole number, 1 or more', 365], min_pairs: [whole(MIN_CELL), `a whole number, ${MIN_CELL} or more`, 20], tolerance: [range(0, Infinity, false, true), 'a number, 0 or more', 0],
    unit: [text, 'the unit of the lab, as text (no demo value)', undefined], allow_kind_pairs: [(x) => Array.isArray(x) && x.every((p) => Array.isArray(p) && p.length === 2 && p.every(text)), 'a list of [anchorKind, valueKind]', undefined]
  },
  rate: {
    window_days: [whole(1), 'a whole number, 1 or more', 365], min_usable_time_share: [range(0, 1, true, false), 'above 0 and at most 1', 0.7], min_usable: [whole(MIN_CELL), `a whole number, ${MIN_CELL} or more`, 20],
    q_max: [range(0, 1, true, false), 'above 0 and at most 1', 0.05], lift_min: [range(1, Infinity, true, true), 'above 1', 1.5], lift_max: [range(0, 1, true, true), 'above 0 and below 1', 0.67]
  },
  unexpected: {
    min_exposed: [whole(1), 'a whole number, 1 or more', 20], min_cell: [whole(MIN_CELL), `a whole number, ${MIN_CELL} or more`, 5], min_residual: [range(0, Infinity, false, true), 'a number, 0 or more', 3],
    q_max: [range(0, 1, true, false), 'above 0 and at most 1', 0.05], max_items: [whole(1), 'a whole number, 1 or more', 100]
  },
  rare: {
    min_exposed: [whole(1), 'a whole number, 1 or more', 20], rare_ratio: [range(0, 1, false, false), 'from 0 to 1', 0.25], min_expected: [range(0, Infinity, true, true), 'above 0', 5],
    max_items: [whole(1), 'a whole number, 1 or more', 100]
  },
  cascade: {
    min_patients: [whole(MIN_CELL), `a whole number, ${MIN_CELL} or more`, 20], max_length: [whole(1, 10), 'a whole number from 1 to 10', 4], window_days: [whole(1), 'a whole number, 1 or more', 365],
    min_gap_days: [whole(0), 'a whole number, 0 or more (optional, no demo value)', undefined], max_gap_days: [whole(0), 'a whole number, 0 or more (optional, no demo value)', undefined],
    max_patterns: [whole(1, 5000), 'a whole number from 1 to 5000', 500], min_cell: [whole(MIN_CELL), `a whole number, ${MIN_CELL} or more`, 5], q_max: [range(0, 1, true, false), 'above 0 and at most 1', 0.05],
    mode: [(x) => x === 'conditions' || x === 'observations' || x === 'mixed', "'conditions', 'observations' or 'mixed'", 'mixed']
  },
  numeric: {
    window_days: [whole(1), 'a whole number, 1 or more', 365], min_pairs: [whole(MIN_CELL), `a whole number, ${MIN_CELL} or more`, 20], q_max: [range(0, 1, true, false), 'above 0 and at most 1', 0.05],
    r_min: [range(0, 1, false, false), 'from 0 to 1', 0.3], unit_a: [text, 'the unit of the first lab, as text (no demo value)', undefined], unit_b: [text, 'the unit of the second lab, as text (no demo value)', undefined],
    allow_kind_pairs: [(x) => Array.isArray(x) && x.every((p) => Array.isArray(p) && p.length === 2 && p.every(text)), 'a list of [anchorKind, valueKind]', undefined]
  },
  outlier: {
    kind: [(x) => x === 'value' || x === 'interval', "'value' or 'interval' (no demo value)", undefined], unit: [text, 'the unit, as text (no demo value)', undefined], z_min: [range(0, Infinity, true, true), 'above 0', 3.5],
    min_n: [whole(MIN_CELL), `a whole number, ${MIN_CELL} or more`, 20], max_items: [whole(1), 'a whole number, 1 or more', 100]
  }
};
const KINDS = Object.freeze(Object.keys(SPEC));
const DEMO_PARAMS = Object.freeze(Object.fromEntries(KINDS.map((k) => [k, Object.freeze(Object.fromEntries(Object.entries(SPEC[k]).filter(([, v]) => v[2] !== undefined).map(([n, v]) => [n, v[2]])))])));
const DATA_SPECIFIC = new Set(['temporal.unit', 'temporal.allow_kind_pairs', 'numeric.unit_a', 'numeric.unit_b', 'numeric.allow_kind_pairs', 'outlier.kind', 'outlier.unit']);
const OPTIONAL = new Set(['temporal.allow_kind_pairs', 'numeric.allow_kind_pairs', 'cascade.min_gap_days', 'cascade.max_gap_days']);   // may be left out; a gap that is given counts as a change from the demo values (no gap)

function readRunParams(kinds, params) {
  if (!Array.isArray(kinds) || kinds.length === 0) bad('kinds must be a list with at least one kind');
  const seen = new Set();
  for (const k of kinds) {
    if (!KINDS.includes(k)) bad(`unknown kind '${k}' (one of ${KINDS.join(', ')})`);
    if (seen.has(k)) bad(`kind '${k}' is listed twice`);
    seen.add(k);
  }
  const given = params === undefined || params === null ? {} : params;
  if (!isObj(given)) bad('params must be an object with one block per kind');
  for (const k of Object.keys(given)) {
    if (!KINDS.includes(k)) bad(`params.${k} is not a kind`);
    if (!seen.has(k)) bad(`params.${k} is given but ${k} is not in this run's kinds`);
  }
  const out = {}, changed = [];
  for (const k of kinds) {
    const block = given[k] === undefined ? {} : given[k];
    if (!isObj(block)) bad(`params.${k} must be an object`);
    for (const n of Object.keys(block)) if (!SPEC[k][n]) bad(`params.${k}.${n} is not read by the ${k} miner`);
    const merged = { ...DEMO_PARAMS[k], ...block };
    for (const [n, [check, what, demo]] of Object.entries(SPEC[k])) {
      const v = merged[n];
      if (v === undefined) { if (demo === undefined && !OPTIONAL.has(`${k}.${n}`)) bad(`params.${k}.${n} is required: ${what}`); continue; }
      if (!check(v)) bad(`params.${k}.${n} must be ${what}`);
      if ((demo !== undefined && v !== demo) || (demo === undefined && k === 'cascade')) changed.push(`${k}.${n}`);
    }
    if (k === 'cascade' && merged.min_gap_days !== undefined && merged.max_gap_days !== undefined && merged.max_gap_days < merged.min_gap_days) bad('params.cascade.max_gap_days must not be below min_gap_days');
    out[k] = JSON.parse(JSON.stringify(merged));
  }
  return { kinds: [...kinds], params: out, demo_values: changed.length === 0, changed };
}

const RUN_KINDS = ['discovery', 'revalidation'];
const ID = /^[1-9][0-9]{0,17}$/;
const COLUMNS = 'id, kind, batches, dataset_version, algorithm, algo_version, params, n_tests, started_at, finished_at, run_by';

function runOf(row) {
  return { id: String(row.id), kind: row.kind, batches: row.batches, dataset_version: row.dataset_version, algorithm: row.algorithm, algo_version: row.algo_version, params: row.params,
    n_tests: row.n_tests === null || row.n_tests === undefined ? null : Number(row.n_tests), started_at: row.started_at, finished_at: row.finished_at || null, run_by: row.run_by, finished: !!row.finished_at };
}

async function startRun(db, run, opts) {
  const o = isObj(opts) ? opts : {}, r = isObj(run) ? run : {};
  const kind = r.kind === undefined ? 'discovery' : r.kind;
  if (!RUN_KINDS.includes(kind)) bad(`run.kind must be one of ${RUN_KINDS.join(', ')}`);
  if (!Array.isArray(r.batches) || r.batches.length === 0 || !r.batches.every(text) || new Set(r.batches).size !== r.batches.length) bad('run.batches must be a list of different batch ids, at least one');
  for (const f of ['algorithm', 'algo_version', 'run_by']) if (!text(r[f])) bad(`run.${f} must be a text`);
  if (!isObj(r.params) || !Array.isArray(r.params.kinds) || !isObj(r.params.params) || typeof r.params.demo_values !== 'boolean') bad('run.params must be the result of readRunParams');
  const version = o.version || require('./cce-quality').datasetVersion, readDb = o.readDb || db, versions = [];
  for (const b of r.batches) versions.push(await version(readDb, b));          // checks each batch id (Invalid batch id)
  const q = await db.query(`INSERT INTO pa_run (kind, batches, dataset_version, algorithm, algo_version, params, run_by) VALUES ($1, $2::jsonb, $3::jsonb, $4, $5, $6::jsonb, $7) RETURNING ${COLUMNS}`,
    [kind, JSON.stringify(r.batches), JSON.stringify(versions), r.algorithm, r.algo_version, JSON.stringify(r.params), r.run_by]);
  return runOf(q.rows[0]);
}

async function finishRun(db, id, nTests) {
  if (typeof id !== 'string' && !Number.isInteger(id)) bad('run id must be a whole number');
  if (!ID.test(String(id))) bad('run id must be a whole number');
  if (!Number.isInteger(nTests) || nTests < 0) bad('n_tests must be a whole number, 0 or more');
  const q = await db.query(`UPDATE pa_run SET n_tests = $2, finished_at = now() WHERE id = $1 AND finished_at IS NULL RETURNING ${COLUMNS}`, [String(id), nTests]);
  if (!q.rows.length) { const e = new Error('run not found or already finished'); e.code = 'not_found'; throw e; }
  return runOf(q.rows[0]);
}

async function getRun(db, id) {
  if (!ID.test(String(id))) bad('run id must be a whole number');
  const q = await db.query(`SELECT ${COLUMNS} FROM pa_run WHERE id = $1`, [String(id)]);
  return q.rows.length ? runOf(q.rows[0]) : null;
}

// Row C12d: listRuns(db, opts) gives the stored run records, newest first (started_at, then id), cut to opts.limit (whole number 1 to MAX_RUNS, default 20). Same shape as getRun (runOf): batches, dataset version, parameters, n_tests, times, run_by. No result of a run is stored here, so none can be listed.
const MAX_RUNS = 100, DEFAULT_RUNS = 20;
async function listRuns(db, opts) {
  const o = isObj(opts) ? opts : {}, limit = o.limit === undefined ? DEFAULT_RUNS : o.limit;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_RUNS) bad(`limit must be a whole number from 1 to ${MAX_RUNS}`);
  const q = await db.query(`SELECT ${COLUMNS} FROM pa_run ORDER BY started_at DESC, id DESC LIMIT $1`, [limit]);
  return q.rows.map(runOf);
}

async function runAssociation(source, params, opts) {
  const A = require('./miner-assoc'), o = isObj(opts) ? opts : {};
  if (!isObj(source) || typeof source.dictionary !== 'function' || typeof source.pairCounts !== 'function') bad('source needs dictionary() and pairCounts(pair)');
  if (!isObj(params)) bad('params must be the association block of readRunParams');
  const mask = o.mask !== false;
  const cand = A.candidates(await source.dictionary(), o.scope, params, { max_candidates: params.max_candidates });
  const raw = [], total = cand.candidates.length;
  for (const pair of cand.candidates) {
    if (typeof o.isCancelled === 'function' && o.isCancelled()) { const e = new Error('run cancelled'); e.code = 'cancelled'; throw e; }
    const counts = A.countsOf(await source.pairCounts(pair)), rule = A.applyCellRule(counts, params, { mask });
    raw.push({ pair, counts, rule, stats: rule.ok ? A.assocStats(rule) : null });
    if (typeof o.onProgress === 'function') o.onProgress(raw.length, total);
  }
  const adj = A.adjustRun(raw);
  const items = adj.items.map((it) => {
    const st = A.assignStatus(it, params), out = { pair: it.pair, rule: it.rule, stats: it.stats, q: it.q, status: st.status, reasons: st.reasons };
    if (!mask) out.counts = it.counts;
    return out;
  });
  const { candidates: _list, ...totals } = cand;
  return { kind: 'association', items, tests: adj.tests, untested: adj.untested, candidates: totals };
}

async function runSequence(source, params, opts) {
  const A = require('./miner-assoc'), S = require('./miner-seq'), o = isObj(opts) ? opts : {};
  if (!isObj(source) || typeof source.dictionary !== 'function' || typeof source.seqCounts !== 'function') bad('source needs dictionary() and seqCounts(pair, params)');
  if (!isObj(params)) bad('params must be the sequence block of readRunParams');
  const mask = o.mask !== false;
  const cand = A.candidates(await source.dictionary(), o.scope, params, { max_candidates: params.max_candidates });
  const raw = [], total = cand.candidates.length;
  for (const pair of cand.candidates) {
    if (typeof o.isCancelled === 'function' && o.isCancelled()) { const e = new Error('run cancelled'); e.code = 'cancelled'; throw e; }
    const counts = S.seqCountsOf(await source.seqCounts(pair, { window_days: params.window_days })), rule = S.applyOrderCellRule(counts, params, { mask });
    raw.push({ pair, counts, rule, stats: rule.ok ? S.seqStats(rule) : null });
    if (typeof o.onProgress === 'function') o.onProgress(raw.length, total);
  }
  const adj = A.adjustRun(raw);
  const items = adj.items.map((it) => {
    const st = S.seqStatus(it, params), hidden = mask && it.rule.both_present === null;
    const out = { pair: it.pair, rule: it.rule, stats: it.stats && hidden ? { ...it.stats, direction_share: null, ratio: null, p: null } : it.stats, q: hidden ? null : it.q, status: st.status, reasons: st.reasons };
    if (!mask) out.counts = it.counts;
    return out;
  });
  const { candidates: _list, ...totals } = cand;
  return { kind: 'sequence', items, tests: adj.tests, untested: adj.untested, candidates: totals };
}

// What a source returns for strata (cascade-strata.js stratify) is checked before it is kept: with the mask on, no stratum count or cell under MIN_CELL may be a number (PD-10).
function checkStrata(st, mask) {
  if (!isObj(st) || !isObj(st.strata)) bad('source.cascadeStrata must return a stratify result');
  if (!mask) return;
  const leak = (x) => typeof x === 'number' && x < MIN_CELL;
  for (const list of Object.values(st.strata)) {
    if (!Array.isArray(list)) bad('source.cascadeStrata must return a stratify result');
    for (const x of list) if (!isObj(x) || leak(x.patients) || Object.values(x.table || {}).some(leak)) bad('source.cascadeStrata returned a small count that is not masked (PD-10)');
  }
  if (st.reverse_order && leak(st.reverse_order.complete)) bad('source.cascadeStrata returned a small count that is not masked (PD-10)');
}

async function runCascade(source, params, opts) {
  const M = require('./miner-cascade'), { hide } = require('./cascade-strength'), o = isObj(opts) ? opts : {};
  if (!isObj(source) || typeof source.sequences !== 'function' || typeof source.cascadeTable !== 'function' || typeof source.cascadeStrata !== 'function') bad('source needs sequences(options), cascadeTable(hypothesis, options) and cascadeStrata(hypothesis, options)');
  if (!isObj(params)) bad('params must be the cascade block of readRunParams');
  const mask = o.mask !== false, cancelled = () => typeof o.isCancelled === 'function' && o.isCancelled();
  const stop = () => { const e = new Error('run cancelled'); e.code = 'cancelled'; throw e; };
  if (cancelled()) stop();
  const mode = params.mode === undefined ? 'mixed' : params.mode, resources = M.modeResources(mode);   // a bad mode is refused here, before any read
  const seq = await source.sequences({ isCancelled: o.isCancelled, onProgress: typeof o.onProgress === 'function' ? (x) => o.onProgress(x.done, x.total) : undefined, scope: o.scope, params, resources });
  if (!isObj(seq)) bad('source.sequences must return the buildSequences result');
  if (seq.stopped || cancelled()) stop();
  const base = { kind: 'cascade', mode, items: [], tests: 0, untested: 0, tree: null, candidates: { patterns: 0, cascades: 0, truncated: false }, status: null, reasons: [] };
  if (!seq.ok) return { ...base, status: seq.status || 'insufficient_data', reasons: Array.isArray(seq.reasons) ? [...seq.reasons] : [] };
  const gaps = {};
  if (params.min_gap_days !== undefined) gaps.min_gap_days = params.min_gap_days;
  if (params.max_gap_days !== undefined) gaps.max_gap_days = params.max_gap_days;
  const found = M.prefixSpan(seq.sequences, { min_patients: params.min_patients, max_length: params.max_length, ...gaps });
  if (cancelled()) stop();
  const tree = M.cascadeTree(found, { max_patterns: params.max_patterns });
  const byId = new Map(tree.nodes.map((n) => [n.id, n]));
  const shown = (n) => ({ id: n.id, parent: n.parent, pattern: n.pattern, length: n.length, patients: hide(n.patients) });
  const CS = require('./cascade-strength'), AM = require('./miner-assoc'), { LABELS } = require('./cascade-def');
  const cells = tree.cascades.map((id) => {
    const n = byId.get(id), ok = n.patients >= params.min_cell;
    return { n, it: { ...shown(n), label: LABELS.mined, rule: { ok, min_cell: params.min_cell }, status: ok ? null : 'insufficient_data', reasons: ok ? [] : ['fewer than min_cell patients'] } };
  });
  const parse = (el) => { const i = el.indexOf('|'); return { system: el.slice(0, i), code: el.slice(i + 1) }; };
  const todo = cells.filter((c) => c.it.rule.ok);
  const raw = [];
  let tabled = 0;
  for (const c of cells) {
    const { it, n } = c;
    if (mask === false) it.counts = { patients: n.patients };
    if (!it.rule.ok) { raw.push({ pair: it.id, rule: { ok: false, reasons: it.reasons }, stats: null }); continue; }
    if (cancelled()) stop();
    const hyp = { pattern: [...n.pattern], steps: n.pattern.map(parse), window_days: params.window_days, ...gaps };
    const run = await source.cascadeTable(hyp, { isCancelled: o.isCancelled });
    if (!isObj(run) || !Array.isArray(run.patients)) bad('source.cascadeTable must return a cascade-test result');
    const exact = CS.strength(run, { mask: false }), view = CS.strength(run, { mask });
    const usable = exact.table.a >= params.min_cell && exact.measures !== null;
    if (!usable) { it.rule = { ok: false, min_cell: params.min_cell }; it.status = 'insufficient_data'; it.reasons = ['fewer than min_cell complete patients in the window']; }
    it.table = view.table; it.left_out = view.left_out; it.measures = view.measures; it.limitations = view.limitations;
    c.exact = exact;
    if (usable) {
      if (cancelled()) stop();
      const st = await source.cascadeStrata(hyp, { isCancelled: o.isCancelled, mask });
      checkStrata(st, mask);
      it.crude_direction = st.crude_direction; it.strata = st.strata; it.strata_disagreement = !!st.disagreement; it.strata_note = st.disagreement_note || null;
      it.disagreeing = Object.entries(st.strata).flatMap(([dimension, list]) => list.filter((x) => x.disagrees === true).map((x) => ({ dimension, stratum: x.stratum })));
      it.reverse_order = st.reverse_order || null; it.strata_limitations = Array.isArray(st.limitations) ? [...st.limitations] : [];
    }
    raw.push(usable ? { pair: it.id, rule: { ok: true }, stats: { p: exact.measures.fisher_p } } : { pair: it.id, rule: { ok: false, reasons: it.reasons }, stats: null });
    tabled += 1;
    if (typeof o.onProgress === 'function') o.onProgress(tabled, todo.length);
  }
  const adj = AM.adjustRun(raw);
  cells.forEach((c, i) => {
    const it = c.it, q = adj.items[i].q;
    if (q === null) { it.q = null; return; }
    const m = c.exact.measures, up = m.or_ci95 && m.or_ci95[0] > 1;
    const hidden = mask && it.measures === null;
    it.status = q <= params.q_max && up ? 'supported' : 'unsupported';
    it.reasons = [...(q > params.q_max ? ['q above q_max'] : []), ...(up ? [] : ['odds ratio interval not above 1'])];
    it.q = hidden ? null : q;
  });
  const items = cells.map((c) => c.it);
  return {
    ...base, items, tests: adj.tests, untested: items.length - adj.tests,
    tree: { nodes: tree.nodes.map((n) => ({ ...shown(n), children: [...n.children], branching: n.branching })), roots: [...tree.roots], cascades: [...tree.cascades] },
    candidates: { patterns: tree.n_patterns, cascades: items.length, truncated: tree.truncated, eligible: hide(found.n) }
  };
}

async function eachTarget(opts, who, need, work) {
  const o = isObj(opts) ? opts : {}, needs = [].concat(need);   // need: one name, or a list (runNumeric: a and b)
  if (!Array.isArray(o.targets) || o.targets.length === 0) bad(`opts.targets must list at least one { anchor, ${needs.join(', ')} } for ${who}`);
  const out = [];
  for (const t of o.targets) {
    if (!isObj(t) || !isObj(t.anchor) || !needs.every((n) => isObj(t[n]))) bad(needs.length > 1 ? `each target needs an anchor and the elements ${needs.join(' and ')}` : `each target needs an anchor and a ${needs[0]}`);
    if (typeof o.isCancelled === 'function' && o.isCancelled()) { const e = new Error('run cancelled'); e.code = 'cancelled'; throw e; }
    out.push(await work(t));
    if (typeof o.onProgress === 'function') o.onProgress(out.length, o.targets.length);
  }
  return out;
}

// raw: [{ target, rule (true counts), p (number or null), result }]; show(item, q, hidden) builds the shown item.
function finishTargets(kind, raw, shown) {
  const A = require('./miner-assoc');
  const adj = A.adjustRun(raw.map((r) => {
    const testable = r.rule.ok && typeof r.p === 'number';
    return { pair: r.target, rule: testable ? r.rule : { ...r.rule, ok: false, reasons: r.rule.ok ? ['nothing_to_test'] : r.rule.reasons }, stats: testable ? { p: r.p } : null };
  }));
  return { kind, items: adj.items.map((a, i) => shown(raw[i], a.q, a.rule)), tests: adj.tests, untested: adj.untested };
}

async function runTemporal(source, params, opts) {
  const T = require('./miner-temporal'), mask = !(isObj(opts) && opts.mask === false);
  if (!isObj(source) || typeof source.temporal !== 'function') bad('source needs temporal(anchor, lab, params)');
  if (!isObj(params)) bad('params must be the temporal block of readRunParams');
  const raw = await eachTarget(opts, 'runTemporal', 'lab', async (t) => {
    const row = await source.temporal(t.anchor, t.lab, params), rule = T.applyTemporalCellRule(row, params, { mask: false });
    return { target: { anchor: t.anchor, lab: t.lab }, rule, p: rule.p, show: T.applyTemporalCellRule(row, params, { mask }), row };
  });
  const r = finishTargets('temporal', raw, (x, q, adjRule) => {
    const d = x.show, hidden = d.n_patients === null && x.rule.ok;
    const stats = d.ok && !hidden ? { median_change: d.median_change, q1: d.q1, q3: d.q3, p: d.p, direction: d.direction, cells: d.cells } : null;
    const tested = adjRule.ok && q !== null;
    return { anchor: x.target.anchor, lab: x.target.lab, rule: d, stats, q: hidden ? null : q, status: x.rule.ok ? null : 'insufficient_data', reasons: [...(x.rule.ok ? [] : x.rule.reasons), ...(x.rule.ok && !tested ? ['nothing_to_test'] : [])], ...(mask ? {} : { summary: x.row }) };
  });
  return r;
}

async function runRates(source, params, opts) {
  const T = require('./miner-temporal'), mask = !(isObj(opts) && opts.mask === false);
  if (!isObj(source) || typeof source.rates !== 'function') bad('source needs rates(anchor, event, params)');
  if (!isObj(params)) bad('params must be the rate block of readRunParams');
  const raw = await eachTarget(opts, 'runRates', 'event', async (t) => {
    const result = T.rateSummaryOf(await source.rates(t.anchor, t.event, params), params), rule = T.applyRateCellRule(result, params, { mask: false });
    return { target: { anchor: t.anchor, event: t.event }, rule, p: result.p, result, show: T.applyRateCellRule(result, params, { mask }) };
  });
  return finishTargets('rate', raw, (x, q, adjRule) => {
    const d = x.show, hidden = d.n_patients === null && x.rule.ok;
    let status = 'insufficient_data', reasons = x.rule.reasons;
    if (x.rule.ok && adjRule.ok) { const st = T.rateStatus({ ...x.result, q }, params); status = st.status; reasons = st.reasons; }
    else if (x.rule.ok) reasons = ['nothing_to_test'];
    return { anchor: x.target.anchor, event: x.target.event, rule: d, stats: d.ok && !hidden ? { rate_pre: d.rate_pre, rate_post: d.rate_post, ratio: d.ratio, p: d.p, direction: d.direction, cells: d.cells } : null, q: hidden ? null : q, status, reasons, ...(mask ? {} : { summary: x.result }) };
  });
}

async function runNumeric(source, params, opts) {
  const N = require('./miner-numeric'), mask = !(isObj(opts) && opts.mask === false);
  if (!isObj(source) || typeof source.numeric !== 'function') bad('source needs numeric(anchor, labA, labB, params)');
  if (!isObj(params)) bad('params must be the numeric block of readRunParams');
  const raw = await eachTarget(opts, 'runNumeric', ['a', 'b'], async (t) => {
    const result = N.numericSummaryOf(await source.numeric(t.anchor, t.a, t.b, params), params), rule = N.applyNumericCellRule(result, params, { mask: false });
    return { target: { anchor: t.anchor, a: t.a, b: t.b }, rule, p: rule.spearman ? rule.spearman.p : null, result, show: N.applyNumericCellRule(result, params, { mask }) };
  });
  return finishTargets('numeric', raw, (x, q, adjRule) => {
    const d = x.show, hidden = d.n_patients === null && x.rule.ok;
    let status = 'insufficient_data', reasons = x.rule.reasons;
    if (x.rule.ok && adjRule.ok && q !== null) {
      const r = x.rule.spearman.r, strong = q <= params.q_max, big = Math.abs(r) >= params.r_min;
      status = strong && big ? 'supported' : strong || big ? 'weak' : 'unsupported';
      reasons = [...(strong ? [] : ['q above q_max']), ...(big ? [] : ['correlation below r_min'])];
    } else if (x.rule.ok) reasons = ['nothing_to_test'];
    const stats = d.ok && !hidden ? { pearson: d.pearson, spearman: d.spearman, direction: x.rule.spearman.r > 0 ? 'positive' : x.rule.spearman.r < 0 ? 'negative' : 'none', cells: d.cells } : null;
    return { anchor: x.target.anchor, a: x.target.a, b: x.target.b, unit_a: params.unit_a, unit_b: params.unit_b, rule: d, stats, q: hidden ? null : q, status, reasons, ...(mask ? {} : { summary: x.result }) };
  });
}

async function runAnomaly(source, params, opts) {
  const A = require('./miner-assoc'), Z = require('./miner-anomaly'), o = isObj(opts) ? opts : {}, mask = o.mask !== false;
  if (!isObj(source) || typeof source.dictionary !== 'function' || typeof source.pairCounts !== 'function') bad('source needs dictionary() and pairCounts(pair)');
  if (!isObj(params)) bad('params must be the params of readRunParams, one block per kind');
  const U = params.unexpected, R = params.rare, O = params.outlier;
  if (!U && !R && !O) bad('params needs at least one of unexpected, rare and outlier');
  for (const [k, b] of Object.entries({ unexpected: U, rare: R, outlier: O })) if (b !== undefined && !isObj(b)) bad(`params.${k} must be an object`);
  if (O && typeof source.outlierItems !== 'function') bad('source needs outlierItems(params) for the outlier block');
  let pairs = [], candidates = null;
  if (U || R) {
    const cand = A.candidates(await source.dictionary(), o.scope, { min_exposed: Math.min(...[U, R].filter(Boolean).map((b) => b.min_exposed)) }, { max_candidates: o.max_candidates });
    const { candidates: list, ...totals } = cand; candidates = totals;
    for (const pair of list) {
      if (typeof o.isCancelled === 'function' && o.isCancelled()) { const e = new Error('run cancelled'); e.code = 'cancelled'; throw e; }
      pairs.push({ pair, counts: A.countsOf(await source.pairCounts(pair)) });
      if (typeof o.onProgress === 'function') o.onProgress(pairs.length, list.length);
    }
  }
  let unexpected = null, rare = null, outliers = null;
  if (U) {
    const rp = { min_exposed: U.min_exposed, min_cell: U.min_cell };
    const r = Z.rankUnexpected(pairs.map((x) => ({ pair: x.pair, rule: A.applyCellRule(x.counts, rp, { mask: false }) })), U);
    unexpected = { tests: r.tests, kept: r.kept, truncated: r.truncated, untested: r.untested, items: r.items.map((it) => Z.applyAnomalyCellRule(it, { min_cell: U.min_cell }, { mask })) };
  }
  if (R) {
    const r = Z.rareCombinations(pairs, R);
    rare = { examined: r.examined, listed: r.listed, truncated: r.truncated, items: r.items.map((it) => Z.applyAnomalyCellRule(it, { min_cell: U ? U.min_cell : undefined }, { mask })) };
  }
  if (O) outliers = Z.patientOutliers(await source.outlierItems(O), O, { mask });
  return { kind: 'anomaly', result: 'needs_investigation', tests: unexpected ? unexpected.tests : 0, unexpected, rare, outliers, candidates };
}

const JOB_STEPS = Object.freeze(['start', 'discover', 'finish']);
const GROUPS = Object.freeze({ association: ['association'], sequence: ['sequence'], temporal: ['temporal'], numeric: ['numeric'], rate: ['rate'], anomaly: ['unexpected', 'rare', 'outlier'], cascade: ['cascade'] });
const groupsOf = (kinds) => Object.keys(GROUPS).filter((g) => GROUPS[g].some((k) => kinds.includes(k)));
const discoveryTotal = (params) => groupsOf(isObj(params) && Array.isArray(params.kinds) ? params.kinds : []).length + 2;   // start, one per group, finish

async function runDiscovery(job) {
  const { registry, id, db, run, params, source, targets, scope, logger = console } = isObj(job) ? job : {};
  const { runChunked } = require('./chunked');
  try {
    if (!isObj(params) || !Array.isArray(params.kinds) || !isObj(params.params)) bad('params must be the result of readRunParams');
    const unrun = params.kinds.filter((k) => !Object.values(GROUPS).some((g) => g.includes(k)));
    if (unrun.length) bad(`kind '${unrun[0]}' has no runner in this version`);   // never a silent empty run
    const groups = groupsOf(params.kinds), total = groups.length + 2, stop = () => registry.shouldStop(id);
    if (!registry.progress(id, { done: 0, total, step: 'start' })) return;
    const record = await startRun(db, { kind: 'discovery', ...run, params }, { readDb: job.readDb, version: job.version });
    if (stop()) return;
    if (!registry.progress(id, { done: 1, step: 'discover' })) return;
    // Progress inside a group: every 25th pair (and the last) the partial says which group and how many pairs of how many are done, so a long scan is seen moving (counts and the group word only).
    const mask = true, o = (g, extra) => ({ mask, scope, isCancelled: stop, onProgress: (n, of) => { if (n === of || n % 25 === 0) registry.partial(id, { groups_done: doneGroups, groups_total: groups.length, tests, group: g, pairs_done: n, pairs_total: of }); }, ...extra });
    const P = params.params, T = isObj(targets) ? targets : {};
    const RUNNERS = {
      association: () => runAssociation(source, P.association, o('association')),
      sequence: () => runSequence(source, P.sequence, o('sequence')),
      temporal: () => runTemporal(source, P.temporal, o('temporal', { targets: T.temporal })),
      numeric: () => runNumeric(source, P.numeric, o('numeric', { targets: T.numeric })),
      rate: () => runRates(source, P.rate, o('rate', { targets: T.rate })),
      anomaly: () => runAnomaly(source, Object.fromEntries(GROUPS.anomaly.filter((k) => P[k]).map((k) => [k, P[k]])), o('anomaly')),
      cascade: () => runCascade(source, P.cascade, o('cascade'))
    };
    let doneGroups = 0, tests = 0;
    const r = await runChunked({
      buckets: groups.length, shouldStop: stop, merge: (acc, x) => ({ ...(acc || {}), ...x }),
      onProgress: (p) => { registry.progress(id, { done: 1 + p.done, step: 'discover' }); },
      work: async (b) => {
        const g = groups[b], out = await RUNNERS[g]();
        doneGroups += 1; tests += out.tests || 0;
        registry.partial(id, { groups_done: doneGroups, groups_total: groups.length, tests });
        return { [g]: out };
      }
    });
    if (r.stopped) return;                                   // cancelled or stalled: the registry already holds the state
    registry.progress(id, { done: total - 1, step: 'finish' });
    if (stop()) return;
    const results = r.result || {}, n = Object.values(results).reduce((sum, x) => sum + (x.tests || 0), 0);
    await finishRun(db, record.id, n);
    registry.finish(id, { run_id: record.id, batches: record.batches, kinds: params.kinds, demo_values: params.demo_values, changed: params.changed, n_tests: n, results });
  } catch (e) {
    if (e && e.code === 'cancelled') return;                 // a runner saw the cancel between pairs
    logger.error('Discovery job failed:', (e && e.code) || (e && e.name));
    registry.fail(id, e && e.code === 'invalid' ? 'BAD_RUN' : 'DISCOVERY_FAILED');
  }
}

module.exports = { KINDS, DEMO_PARAMS, DATA_SPECIFIC, readRunParams, startRun, finishRun, getRun, listRuns, MAX_RUNS, DEFAULT_RUNS, runOf, RUN_KINDS, runAssociation, runSequence, runCascade, runTemporal, runRates, runNumeric, runAnomaly, runDiscovery, discoveryTotal, JOB_STEPS };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  const r = readRunParams(['association', 'temporal'], { temporal: { unit: 'mg/dL' } });
  assert.deepStrictEqual([r.demo_values, r.changed, r.params.association.q_max, r.params.temporal.unit, r.params.temporal.min_pairs], [true, [], 0.05, 'mg/dL', 20]);
  const c = readRunParams(['association'], { association: { q_max: 0.01 } });
  assert.deepStrictEqual([c.demo_values, c.changed], [false, ['association.q_max']]);
  assert.throws(() => readRunParams(['association'], { association: { q_mx: 0.01 } }), /not read/);
  assert.throws(() => readRunParams(['association'], { association: { min_cell: 3 } }), /5 or more/);
  assert.throws(() => readRunParams(['temporal'], {}), /unit is required/);
  assert.throws(() => Object.assign(DEMO_PARAMS.association, { q_max: 1 }), TypeError);
  (async () => {
    const rows = []; const fake = { query: async (sql, v) => { if (sql.startsWith('INSERT')) rows.push({ id: '7', kind: v[0], batches: JSON.parse(v[1]), dataset_version: JSON.parse(v[2]), algorithm: v[3], algo_version: v[4], params: JSON.parse(v[5]), n_tests: null, started_at: new Date(0), finished_at: null, run_by: v[6] }); return { rows }; } };
    const run = await startRun(fake, { batches: ['demo'], algorithm: 'miner', algo_version: '1', params: r, run_by: 'sita' }, { version: async (d, b) => ({ batch: b, counts: {}, hash: 'h' }) });
    assert.deepStrictEqual([run.id, run.kind, run.finished, run.n_tests, run.dataset_version], ['7', 'discovery', false, null, [{ batch: 'demo', counts: {}, hash: 'h' }]]);
    assert.strictEqual(await getRun({ query: async () => ({ rows: [] }) }, 7), null);
    const cnt = { x: { n: 100, both: 30, a_only: 10, b_only: 10, neither: 50 }, y: { n: 100, both: 2, a_only: 18, b_only: 10, neither: 70 } };
    const dict = [['a', 40], ['b', 40], ['c', 20]].map(([code, patients]) => ({ resource: 'Any', system: 'S', code, display: code, count: patients, patients }));
    const ra = await runAssociation({ dictionary: async () => dict, pairCounts: async (p) => (p.a.code === 'a' && p.b.code === 'b' ? cnt.x : cnt.y) }, DEMO_PARAMS.association);
    assert.deepStrictEqual([ra.kind, ra.items.length, ra.tests, ra.untested.length, ra.items[0].status, ra.items[0].counts], ['association', 3, 1, 2, 'supported', undefined]);
    const sq = await runSequence({ dictionary: async () => dict, seqCounts: async () => ({ n: 100, both_present: 40, a_then_b: 30, b_then_a: 6, same_day: 2, neither: 2, no_time: 0, kind_mismatch: 0, too_coarse: 0 }) }, DEMO_PARAMS.sequence);
    assert.deepStrictEqual([sq.kind, sq.items.length, sq.tests, sq.items[0].stats.direction, sq.items[0].stats.direction_share, sq.items[0].q, sq.items[0].status], ['sequence', 3, 3, 'a_first', null, null, 'supported']);
    const ev = { n_patients: 100, no_anchor: 20, exposed: 80, usable: 80, up: 50, down: 10, tied: 20, events_pre: 40, events_post: 90, at_anchor_events: 3 };
    const rr = await runRates({ rates: async () => ev }, readRunParams(['rate'], {}).params.rate, { targets: [{ anchor: { system: 'S', code: 'a' }, event: { system: 'S', code: 'b' } }], mask: false });
    assert.deepStrictEqual([rr.kind, rr.tests, rr.items[0].status, rr.items[0].stats.ratio, rr.items[0].stats.direction], ['rate', 1, 'supported', 2.25, 'up']);
    await assert.rejects(runRates({ rates: async () => ev }, DEMO_PARAMS.rate, {}), /targets/);
    const an = await runAnomaly({ dictionary: async () => dict, pairCounts: async () => cnt.x }, readRunParams(['unexpected', 'rare'], {}).params);
    assert.deepStrictEqual([an.kind, an.result, an.tests, an.unexpected.items.length, an.rare.listed, an.outliers], ['anomaly', 'needs_investigation', 3, 3, 0, null]);
    await assert.rejects(runAnomaly({ dictionary: async () => dict, pairCounts: async () => cnt.x }, {}), /at least one/);
    const { createJobs } = require('./jobs'), reg = createJobs(), calls = [];
    const pp = readRunParams(['association', 'sequence'], {});
    const jdb = { query: async (sql, v) => { calls.push(sql.split(' ')[0]); return sql.startsWith('INSERT') ? { rows: [{ id: '9', kind: v[0], batches: JSON.parse(v[1]), dataset_version: JSON.parse(v[2]), algorithm: v[3], algo_version: v[4], params: JSON.parse(v[5]), n_tests: null, started_at: new Date(0), finished_at: null, run_by: v[6] }] } : { rows: [{ id: '9', kind: 'discovery', batches: ['demo'], dataset_version: [], algorithm: 'm', algo_version: '1', params: {}, n_tests: v[1], started_at: new Date(0), finished_at: new Date(1), run_by: 'sita' }] }; } };
    const jid = reg.create({ owner: 'sita', kind: 'discovery', steps: JOB_STEPS, total: discoveryTotal(pp) });
    const seqRow = { n: 100, both_present: 40, a_then_b: 30, b_then_a: 6, same_day: 2, neither: 2, no_time: 0, kind_mismatch: 0, too_coarse: 0 };
    await runDiscovery({ registry: reg, id: jid, db: jdb, run: { batches: ['demo'], algorithm: 'm', algo_version: '1', run_by: 'sita' }, params: pp, version: async (d, b) => ({ batch: b, counts: {}, hash: 'h' }), logger: { error() {} },
      source: { dictionary: async () => dict, pairCounts: async () => cnt.x, seqCounts: async () => seqRow } });
    const jr = reg.get(jid, 'sita');
    assert.deepStrictEqual([jr.state, jr.done, jr.total, jr.result.n_tests, jr.result.run_id, calls, reg.get(jid, 'other')], ['done', 4, 4, 6, '9', ['INSERT', 'UPDATE'], null]);
    assert.deepStrictEqual([discoveryTotal(readRunParams(['association', 'cascade'], {})), discoveryTotal(readRunParams(['cascade'], {})), GROUPS.cascade], [4, 3, ['cascade']]);   // row O4e: the cascade group is one chunk
    console.log('run.js self-test ok');
  })().catch((e) => { console.error(e); process.exitCode = 1; });
}
