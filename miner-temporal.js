// VibeRounds Pattern Analytics: temporal miner, part 1a (row C7a, plan 5.2, PD-12). Pure: no database, no patient data.
// patientWindows(anchor, values, params) puts the lab values of ONE patient into windows around that patient's first anchor event (a diagnosis, a drug start).
// anchor: { t, kind, precision } or null. values: list of { t, kind, precision, value, unit } (t as cce-time.js gives it, kind = t_kind). params (all passed in, nothing hard-coded):
//   window_days: whole number, 1 or more (a value counts when it is at most that many days from the anchor, inclusive);  unit: the one unit of this lab (text);
//   allow_kind_pairs: optional list of [anchorKind, valueKind] that the run explicitly allows to be compared, e.g. [['onset', 'effective']]. Without it only equal kinds are compared:
//   kinds are never merged or swapped silently (PD-12), so a cross-kind comparison is a visible, owner-reviewable choice of the run, not a rule hidden in the code.
// Order of checks for each value (first hit wins): no_value (value is null), unit_mismatch (units are never converted), no_time, kind_mismatch, too_coarse (precision year or month), then day precision on the calendar date (an instant counts by its UTC date):
// same day as the anchor -> at_anchor (neither before nor after); farther than window_days -> outside; earlier -> pre; later -> post. If the anchor itself is unusable
// (anchor_status no_anchor, anchor_no_time or anchor_too_coarse) nothing can be placed: every value is counted in unplaced and pre and post are null. Malformed input (bad kind, precision, date, value) is refused, not guessed.
// pre = the latest value before the anchor, post = the earliest after it, each { value, unit, days (distance from the anchor in days), tied } where tied is true when several values share that day and time text
// (then the smaller value is taken, a fixed rule, and tied says so). Returns { anchor_status, counts, unplaced, pre, post }. counts add up with unplaced to the number of values: no value is dropped without a count.
// Descriptive of order of recording in this dataset, crude and unadjusted: no cause is implied (PD-9). // Row C7c: temporalQuery(batch, anchor, lab, params) gives { text, values }: ONE parameterised SELECT over cce_<batch> that does what patientWindows and changeSummary do, inside the database, and returns one row of aggregates only:
// { n_patients, n_pairs, only_pre, only_post, neither, up, down, unchanged, median_change, q1, q3 }. No patient id, date or value leaves the database. anchor and lab are plain elements { system, code } (value rules, episode counts are refused).
// Per patient the anchor is the FIRST dated row of the anchor element (as in miner-seq.js); it is usable only at day or instant precision. Lab rows count when they have a number, the run's unit, a time at day or instant precision, an equal kind
// (or a pair the run lists), are not on the anchor day and are at most window_days away. pre = nearest before (ties: later time text, then smaller value), post = nearest after (ties: earlier time text, then smaller value), time text compared bytewise (COLLATE "C").
// Patients without an anchor, or with no usable lab value either side, are counted in neither / only_pre / only_post, so n_pairs + only_pre + only_post + neither = n_patients. Run it with the read-only pool (getReadonly), SELECT only.
// temporalSummaryOf(row) checks that row and gives the same shape as changeSummary (with the exact sign test done here, from up and down); temporal(db, ...) runs both.
// Row C7d: applyTemporalCellRule(summary, params, opts) is the small-cell rule (PD-10) on a summary (the changeSummary / temporalSummaryOf shape). Two separate things:
// STATUS: insufficient_data (reason too_few_pairs; cells and every statistic null) when n_pairs is under the minimum pairs: params.min_pairs (whole number, 1 or more, passed in), and never lower than MIN_CELL (5, cascade-strength.js) whatever the parameter says.
// A direction that is 0 beside a large other one is NOT a small cell: the statistics may run. DISPLAY: with opts.mask (the default) every count under 5 shows as '<5' (a 0 too): n_pairs, up, down, unchanged and the left-out only_pre, only_post, neither.
// Whenever one is hidden, n_patients (the sum of the others), n_tested and ties_left_out are null, and so are median_change, q1, q3, p and direction: they would give a hidden count away or rest on it. Only the owner's own signed-in view may pass mask: false.
// With a status ok and no hidden count the summary statistics are handed on; cells (n_pairs, up, down, unchanged, whole numbers) are given when ok, for the statistics rows that follow. Counts only: no patient, date or value is ever involved.
// Row C8: event rates before vs after the anchor. eventWindows(anchor, events, params) is patientWindows for events (no value, no unit): params window_days and allow_kind_pairs as above; counts pre, at_anchor, post, outside, no_time, kind_mismatch, too_coarse
// (same order of checks, same day rule, same unplaced rule when the anchor is unusable). eventRates(windows, params) takes one eventWindows result per patient and params { window_days, min_usable_time_share }.
// Patients with no anchor (anchor_status no_anchor) are counted in no_anchor and are not exposed. A patient has a usable time when the anchor is usable AND none of his events is no_time, kind_mismatch or too_coarse.
// usable_share = usable / exposed; under params.min_usable_time_share (plan 5.2, demo value 0.7, passed in) the result is unusable_dates and time_ok is false. Rates are worked out over usable patients only, with equal windows on both sides:
// rate = events / (usable * window_days) * 365 (events per patient-year; the windows are full windows, follow-up is NOT checked, so it is crude); ratio = rate_post / rate_pre (null when no event before). Events on the anchor day are counted in at_anchor and left out of both rates.
// Test: per patient, more events after than before (up), fewer (down) or equal (tied, left out); exact two-sided sign test (stats.js) on up against down: the patient is the unit, so many events in one patient count once. Crude, unadjusted: no cause is implied (PD-9).
// Row C8b: rateQuery(batch, anchor, event, params) gives { text, values }: ONE parameterised SELECT over cce_<batch> doing eventWindows + eventRates inside the database (same rules: first dated anchor row, day or instant precision, equal kinds or listed pairs,
// anchor-day events out of both rates, usable patient = usable anchor and no no_time, kind_mismatch or too_coarse event; a usable patient with no event at all counts, tied). One answer row of aggregates only:
// { n_patients, no_anchor, exposed, usable, events_pre, events_post, at_anchor_events, up, down, tied }. No patient id, date or value leaves the database; SELECT only; read-only pool. params: window_days, allow_kind_pairs (no unit: events have no value).
// rateSummaryOf(row, params) checks that row and gives the eventRates shape (same derived numbers, shared code); rates(db, ...) runs both.
// Row C8c: applyRateCellRule(result, params, opts) is the small-cell rule (PD-10) on an eventRates / rateSummaryOf result. STATUS: insufficient_data (cells and every statistic null) with the reasons unusable_dates (time_ok is false, the 70% rule) and/or
// too_few_usable (usable patients under params.min_usable, a whole number, 1 or more, passed in, never lower than MIN_CELL, 5). A direction of 0 beside a large other one is NOT a small cell. DISPLAY: with opts.mask (the default) every count under 5 shows as '<5' (a 0 too):
// no_anchor, exposed, usable, up, down, tied, events_pre, events_post, at_anchor_events. Whenever one is hidden, n_patients, usable_share, n_tested, the rates, ratio, p and direction are null (they are sums or rest on a hidden count). Only the owner's own signed-in view may pass mask: false.
// cells (usable, up, down, tied, events_pre, events_post, whole numbers) are given when the status is ok, for the statistics rows that follow. Counts only.
// rateStatus(result, params) with result = eventRates output plus q (adjustRun): insufficient_data when the dates are unusable or no patient changed; else supported (q below q_max AND ratio at least lift_min or at most lift_max), weak (one of the two) or unsupported. A ratio that cannot be worked out never counts as an effect.
// changeSummary(pairs, params) (row C7b): pairs = one { pre, post } per patient, each side null or { value, unit } (the pre and post that patientWindows gives). params: unit (text, every value must be in it, units never converted);
//   tolerance: optional, 0 or more, default 0: a change whose size is at most the tolerance counts as unchanged. Change = post minus pre, rounded to 10 decimals so float noise cannot make a change.
// Only patients with BOTH a pre and a post value are pairs. Patients with only pre, only post or neither are counted (only_pre, only_post, neither), never dropped. n_patients = every entry.
// Quartiles: Q1 is the median of the lower half and Q3 of the upper half of the sorted changes; with an odd count the middle one is in neither half. With fewer than 2 pairs they are null (a fixed rule).
// up, down, unchanged count the pairs. The exact two-sided sign test (stats.js signTest) uses up against down only; unchanged pairs are left out and reported as ties_left_out, with n_tested = up + down. p is null when n_tested is 0.
// direction: up, down or balanced (up equals down) from the counts, null with no tested pair. Crude, unadjusted, descriptive of this dataset (PD-9): not an effect of anything.
// Self-test: node miner-temporal.js --selftest
'use strict';

const { dayNumber } = require('./miner-seq');
const { signTest, median } = require('./stats');
const { validSuffix } = require('./fhir-tables');
const { MIN_CELL, hide } = require('./cascade-strength');

const CLASSES = ['pre', 'at_anchor', 'post', 'outside', 'no_value', 'unit_mismatch', 'no_time', 'kind_mismatch', 'too_coarse'];
const PRECISIONS = ['year', 'month', 'day', 'instant'];
const KINDS = ['effective', 'onset', 'recorded', 'encounter'];
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isStr = (x) => typeof x === 'string' && x.trim() !== '';
const whole = (x, lo) => Number.isInteger(x) && x >= lo;
function bad(msg) { const e = new Error(msg); e.code = 'invalid'; throw e; }

function readParams(params, needUnit = true) {
  const p = isObj(params) ? params : {};
  if (!whole(p.window_days, 1)) bad('params.window_days must be a whole number, 1 or more');
  if (needUnit && !isStr(p.unit)) bad('params.unit must be the unit of the lab, as text');
  let allowed = [];
  if (p.allow_kind_pairs !== undefined) {
    if (!Array.isArray(p.allow_kind_pairs)) bad('params.allow_kind_pairs must be a list of [anchorKind, valueKind]');
    allowed = p.allow_kind_pairs.map((x, i) => {
      if (!Array.isArray(x) || x.length !== 2 || !KINDS.includes(x[0]) || !KINDS.includes(x[1])) bad(`params.allow_kind_pairs[${i}] must be [anchorKind, valueKind], each one of ${KINDS.join(', ')}`);
      return `${x[0]}|${x[1]}`;
    });
  }
  return { window: p.window_days, unit: p.unit, allowed: new Set(allowed) };
}

function readTime(x, who) {
  if (!isObj(x)) bad(`${who} must be { t, kind, precision }`);
  if (x.t === null || x.t === undefined) return { missing: true };
  if (!KINDS.includes(x.kind)) bad(`${who}.kind must be one of ${KINDS.join(', ')}`);
  if (!PRECISIONS.includes(x.precision)) bad(`${who}.precision must be one of ${PRECISIONS.join(', ')}`);
  return { kind: x.kind, precision: x.precision, t: x.t, day: dayNumber(x.t, who) };
}

function patientWindows(anchor, values, params) {
  const p = readParams(params);
  if (!Array.isArray(values)) bad('values must be a list');
  const counts = Object.fromEntries(CLASSES.map((c) => [c, 0]));
  const a = anchor === null || anchor === undefined ? null : (isObj(anchor) ? readTime(anchor, 'anchor') : bad('anchor must be { t, kind, precision } or null'));
  const items = values.map((v, i) => {
    if (!isObj(v)) bad(`values[${i}] must be an object`);
    if (v.value !== null && v.value !== undefined && (typeof v.value !== 'number' || !Number.isFinite(v.value))) bad(`values[${i}].value must be a finite number or null`);
    return v;
  });
  const anchorStatus = a === null ? 'no_anchor' : a.missing ? 'anchor_no_time' : ['year', 'month'].includes(a.precision) ? 'anchor_too_coarse' : 'ok';
  if (anchorStatus !== 'ok') {
    items.forEach((v, i) => { readTime(v, `values[${i}]`); });   // still refuse malformed input
    return { anchor_status: anchorStatus, counts, unplaced: items.length, pre: null, post: null };
  }
  const pre = [], post = [];
  items.forEach((v, i) => {
    const who = `values[${i}]`;
    if (v.value === null || v.value === undefined) { counts.no_value += 1; return; }
    if (v.unit !== p.unit) { counts.unit_mismatch += 1; return; }
    const t = readTime(v, who);
    if (t.missing) { counts.no_time += 1; return; }
    if (t.kind !== a.kind && !p.allowed.has(`${a.kind}|${t.kind}`)) { counts.kind_mismatch += 1; return; }
    if (['year', 'month'].includes(t.precision)) { counts.too_coarse += 1; return; }
    const diff = t.day - a.day;
    if (diff === 0) { counts.at_anchor += 1; return; }
    if (Math.abs(diff) > p.window) { counts.outside += 1; return; }
    const rec = { value: v.value, unit: v.unit, days: Math.abs(diff), tx: String(v.t) };
    if (diff < 0) { counts.pre += 1; pre.push(rec); } else { counts.post += 1; post.push(rec); }
  });
  const pick = (list, latest) => {
    if (!list.length) return null;
    const best = list.reduce((m, r) => (r.days < m ? r.days : m), Infinity), near = list.filter((r) => r.days === best);
    const key = (r) => r.tx, pickT = near.reduce((m, r) => (m === null ? key(r) : latest ? (key(r) > m ? key(r) : m) : (key(r) < m ? key(r) : m)), null);
    const tied = near.filter((r) => key(r) === pickT);
    return { value: Math.min(...tied.map((r) => r.value)), unit: tied[0].unit, days: best, tied: tied.length > 1 };
  };
  return { anchor_status: 'ok', counts, unplaced: 0, pre: pick(pre, true), post: pick(post, false) };
}

function readSide(x, who, unit) {
  if (x === null || x === undefined) return null;
  if (!isObj(x) || typeof x.value !== 'number' || !Number.isFinite(x.value)) bad(`${who} must be null or { value, unit } with a finite number`);
  if (x.unit !== unit) bad(`${who}.unit must be ${unit} (units are never converted)`);
  return x.value;
}

function changeSummary(pairs, params) {
  const p = isObj(params) ? params : {};
  if (!isStr(p.unit)) bad('params.unit must be the unit of the lab, as text');
  if (p.tolerance !== undefined && !(typeof p.tolerance === 'number' && Number.isFinite(p.tolerance) && p.tolerance >= 0)) bad('params.tolerance must be a number, 0 or more');
  const tol = p.tolerance === undefined ? 0 : p.tolerance;
  if (!Array.isArray(pairs)) bad('pairs must be a list');
  const out = { n_patients: pairs.length, n_pairs: 0, only_pre: 0, only_post: 0, neither: 0, up: 0, down: 0, unchanged: 0 };
  const changes = [];
  pairs.forEach((x, i) => {
    if (!isObj(x)) bad(`pairs[${i}] must be { pre, post }`);
    const a = readSide(x.pre, `pairs[${i}].pre`, p.unit), b = readSide(x.post, `pairs[${i}].post`, p.unit);
    if (a === null && b === null) { out.neither += 1; return; }
    if (b === null) { out.only_pre += 1; return; }
    if (a === null) { out.only_post += 1; return; }
    const d = Math.round((b - a) * 1e10) / 1e10;
    changes.push(d);
    if (Math.abs(d) <= tol) out.unchanged += 1; else if (d > 0) out.up += 1; else out.down += 1;
  });
  out.n_pairs = changes.length;
  const s = [...changes].sort((m, n) => m - n), h = s.length >> 1;
  out.median_change = median(changes);
  out.q1 = s.length < 2 ? null : median(s.slice(0, h));
  out.q3 = s.length < 2 ? null : median(s.slice(s.length - h));
  out.n_tested = out.up + out.down;
  out.ties_left_out = out.unchanged;
  out.p = out.n_tested === 0 ? null : Math.min(1, signTest(out.up, out.down));
  out.p_method = 'sign_test_exact';
  out.direction = out.n_tested === 0 ? null : out.up > out.down ? 'up' : out.up < out.down ? 'down' : 'balanced';
  return out;
}

function temporalQuery(batch, anchor, lab, params) {
  if (!validSuffix(batch)) bad('Invalid batch id');
  for (const [who, e] of [['anchor', anchor], ['lab', lab]]) {
    if (!isObj(e) || !isStr(e.system) || !isStr(e.code)) bad(`${who} needs a system and a code`);
    if (e.value_rule !== undefined || e.min_episodes !== undefined || e.window !== undefined) bad(`${who}: value rules, episode counts and windows are not supported for counts yet`);
  }
  const p = readParams(params), src = isObj(params) ? params : {};
  if (src.tolerance !== undefined && !(typeof src.tolerance === 'number' && Number.isFinite(src.tolerance) && src.tolerance >= 0)) bad('params.tolerance must be a number, 0 or more');
  const pairs = [...p.allowed].map((x) => x.split('|'));
  const real = "NULLIF(btrim(patient), '') IS NOT NULL AND patient <> 'unknown'";
  const text = `WITH pt AS (SELECT patient FROM cce_${batch} WHERE ${real} GROUP BY patient),
an AS (SELECT DISTINCT ON (patient) patient, t, t_kind, t_precision FROM cce_${batch}
  WHERE ${real} AND system = $1 AND code = $2
  ORDER BY patient, (t IS NULL), left(t, 10), t, t_kind, t_precision),
ok AS (SELECT patient, left(t, 10)::date AS d, t_kind AS k FROM an WHERE t IS NOT NULL AND t_precision IN ('day', 'instant')),
lv AS (SELECT l.patient, l.t, l.value_num AS v, left(l.t, 10)::date - ok.d AS diff FROM cce_${batch} l JOIN ok ON ok.patient = l.patient
  WHERE ${real.replace(/patient/g, 'l.patient')} AND l.system = $3 AND l.code = $4 AND l.value_num IS NOT NULL AND l.unit = $6
    AND l.t IS NOT NULL AND l.t_precision IN ('day', 'instant')
    AND (l.t_kind = ok.k OR EXISTS (SELECT 1 FROM unnest($7::text[], $8::text[]) AS k2(ak, vk) WHERE k2.ak = ok.k AND k2.vk = l.t_kind))
    AND left(l.t, 10)::date <> ok.d AND abs(left(l.t, 10)::date - ok.d) <= $5::int),
pre AS (SELECT DISTINCT ON (patient) patient, v FROM lv WHERE diff < 0 ORDER BY patient, abs(diff), t COLLATE "C" DESC, v),
post AS (SELECT DISTINCT ON (patient) patient, v FROM lv WHERE diff > 0 ORDER BY patient, abs(diff), t COLLATE "C", v),
ch AS (SELECT round(post.v - pre.v, 10)::float8 AS d FROM pre JOIN post USING (patient)),
rk AS (SELECT d, row_number() OVER (ORDER BY d) AS rn, count(*) OVER () AS cnt FROM ch)
SELECT (SELECT count(*) FROM pt)::int AS n_patients,
  (SELECT count(*) FROM ch)::int AS n_pairs,
  (SELECT count(*) FROM pre WHERE NOT EXISTS (SELECT 1 FROM post WHERE post.patient = pre.patient))::int AS only_pre,
  (SELECT count(*) FROM post WHERE NOT EXISTS (SELECT 1 FROM pre WHERE pre.patient = post.patient))::int AS only_post,
  (SELECT count(*) FROM pt WHERE NOT EXISTS (SELECT 1 FROM pre WHERE pre.patient = pt.patient) AND NOT EXISTS (SELECT 1 FROM post WHERE post.patient = pt.patient))::int AS neither,
  (SELECT count(*) FROM ch WHERE d > $9::float8)::int AS up,
  (SELECT count(*) FROM ch WHERE d < -$9::float8)::int AS down,
  (SELECT count(*) FROM ch WHERE abs(d) <= $9::float8)::int AS unchanged,
  (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY d) FROM rk) AS median_change,
  (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY d) FILTER (WHERE rn <= cnt / 2) FROM rk) AS q1,
  (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY d) FILTER (WHERE rn > cnt - cnt / 2) FROM rk) AS q3`;
  return { text, values: [anchor.system, anchor.code, lab.system, lab.code, p.window, p.unit, pairs.map((x) => x[0]), pairs.map((x) => x[1]), src.tolerance === undefined ? 0 : src.tolerance] };
}

const COUNT_KEYS = ['n_patients', 'n_pairs', 'only_pre', 'only_post', 'neither', 'up', 'down', 'unchanged'];
function temporalSummaryOf(row) {
  if (!isObj(row)) bad('the temporal query gave no row');
  const out = {};
  for (const k of COUNT_KEYS) { const v = Number(row[k]); if (!whole(v, 0)) bad(`count ${k} is not a whole number`); out[k] = v; }
  if (out.up + out.down + out.unchanged !== out.n_pairs) bad('up, down and unchanged do not add up to the pairs');
  if (out.n_pairs + out.only_pre + out.only_post + out.neither !== out.n_patients) bad('pairs and the left-out counts do not add up to the patients');
  const num = (k) => { const x = row[k]; if (x === null || x === undefined) return null; const v = Number(x); if (!Number.isFinite(v)) bad(`${k} is not a number`); return v; };
  const med = num('median_change'), q1 = num('q1'), q3 = num('q3');
  if ((med === null) !== (out.n_pairs === 0)) bad('median_change must be present exactly when there are pairs');
  out.median_change = med; out.q1 = q1; out.q3 = q3;
  out.n_tested = out.up + out.down;
  out.ties_left_out = out.unchanged;
  out.p = out.n_tested === 0 ? null : Math.min(1, signTest(out.up, out.down));
  out.p_method = 'sign_test_exact';
  out.direction = out.n_tested === 0 ? null : out.up > out.down ? 'up' : out.up < out.down ? 'down' : 'balanced';
  return out;
}

async function temporal(db, batch, anchor, lab, params) {
  const q = temporalQuery(batch, anchor, lab, params);
  const r = await db.query(q.text, q.values);
  return temporalSummaryOf(r.rows[0]);
}

const SHOWN = ['n_pairs', 'up', 'down', 'unchanged', 'only_pre', 'only_post', 'neither'];
function applyTemporalCellRule(summary, params, opts) {
  const c = temporalSummaryOf(summary), p = isObj(params) ? params : {}, o = isObj(opts) ? opts : {};
  if (!whole(p.min_pairs, 1)) bad('params.min_pairs must be a whole number, 1 or more');
  const minPairs = Math.max(MIN_CELL, p.min_pairs), mask = o.mask !== false;
  const reasons = c.n_pairs < minPairs ? ['too_few_pairs'] : [];
  const ok = reasons.length === 0;
  const hidden = mask && SHOWN.some((k) => c[k] < MIN_CELL);
  const table = Object.fromEntries(SHOWN.map((k) => [k, mask ? hide(c[k]) : c[k]]));
  const stats = ok && !hidden;
  return { ok, status: ok ? null : 'insufficient_data', reasons, min_pairs: minPairs, table,
    n_patients: hidden ? null : c.n_patients, n_tested: hidden ? null : c.n_tested, ties_left_out: hidden ? null : c.ties_left_out,
    median_change: stats ? c.median_change : null, q1: stats ? c.q1 : null, q3: stats ? c.q3 : null,
    p: stats ? c.p : null, p_method: c.p_method, direction: stats ? c.direction : null,
    cells: ok ? { n_pairs: c.n_pairs, up: c.up, down: c.down, unchanged: c.unchanged } : null };
}

const EVENT_CLASSES = ['pre', 'at_anchor', 'post', 'outside', 'no_time', 'kind_mismatch', 'too_coarse'];
function eventWindows(anchor, events, params) {
  const p = readParams(params, false);
  if (!Array.isArray(events)) bad('events must be a list');
  const counts = Object.fromEntries(EVENT_CLASSES.map((c) => [c, 0]));
  const a = anchor === null || anchor === undefined ? null : (isObj(anchor) ? readTime(anchor, 'anchor') : bad('anchor must be { t, kind, precision } or null'));
  const items = events.map((e, i) => (isObj(e) ? e : bad(`events[${i}] must be an object`)));
  const anchorStatus = a === null ? 'no_anchor' : a.missing ? 'anchor_no_time' : ['year', 'month'].includes(a.precision) ? 'anchor_too_coarse' : 'ok';
  if (anchorStatus !== 'ok') { items.forEach((e, i) => { readTime(e, `events[${i}]`); }); return { anchor_status: anchorStatus, counts, unplaced: items.length }; }
  items.forEach((e, i) => {
    const t = readTime(e, `events[${i}]`);
    if (t.missing) { counts.no_time += 1; return; }
    if (t.kind !== a.kind && !p.allowed.has(`${a.kind}|${t.kind}`)) { counts.kind_mismatch += 1; return; }
    if (['year', 'month'].includes(t.precision)) { counts.too_coarse += 1; return; }
    const diff = t.day - a.day;
    if (diff === 0) counts.at_anchor += 1; else if (Math.abs(diff) > p.window) counts.outside += 1; else if (diff < 0) counts.pre += 1; else counts.post += 1;
  });
  return { anchor_status: 'ok', counts, unplaced: 0 };
}

function rateStats(out, q) {
  out.usable_share = out.exposed === 0 ? null : out.usable / out.exposed;
  out.time_ok = out.exposed > 0 && out.usable_share >= q.min_usable_time_share;
  out.status = out.time_ok ? null : 'unusable_dates';
  const days = out.usable * q.window_days;
  out.rate_pre = days === 0 ? null : out.events_pre / days * 365;
  out.rate_post = days === 0 ? null : out.events_post / days * 365;
  out.ratio = out.rate_pre === null || out.events_pre === 0 ? null : out.rate_post / out.rate_pre;
  out.n_tested = out.up + out.down;
  out.p = out.n_tested === 0 ? null : Math.min(1, signTest(out.up, out.down));
  out.p_method = 'sign_test_exact';
  out.direction = out.n_tested === 0 ? null : out.up > out.down ? 'up' : out.up < out.down ? 'down' : 'balanced';
  return out;
}

function eventRates(windows, params) {
  const q = isObj(params) ? params : {};
  if (!whole(q.window_days, 1)) bad('params.window_days must be a whole number, 1 or more');
  if (!(typeof q.min_usable_time_share === 'number' && q.min_usable_time_share > 0 && q.min_usable_time_share <= 1)) bad('params.min_usable_time_share must be above 0 and at most 1');
  if (!Array.isArray(windows)) bad('windows must be a list of eventWindows results');
  const out = { n_patients: windows.length, no_anchor: 0, exposed: 0, usable: 0, up: 0, down: 0, tied: 0, events_pre: 0, events_post: 0, at_anchor_events: 0 };
  windows.forEach((w, i) => {
    if (!isObj(w) || !isObj(w.counts) || typeof w.anchor_status !== 'string' || !EVENT_CLASSES.every((c) => whole(w.counts[c], 0)) || !whole(w.unplaced, 0)) bad(`windows[${i}] must be an eventWindows result`);
    if (w.anchor_status === 'no_anchor') { out.no_anchor += 1; return; }
    out.exposed += 1;
    const c = w.counts;
    if (w.anchor_status !== 'ok' || c.no_time + c.kind_mismatch + c.too_coarse > 0) return;
    out.usable += 1; out.events_pre += c.pre; out.events_post += c.post; out.at_anchor_events += c.at_anchor;
    if (c.post > c.pre) out.up += 1; else if (c.post < c.pre) out.down += 1; else out.tied += 1;
  });
  return rateStats(out, q);
}

function rateStatus(result, params) {
  if (!isObj(result)) bad('result must be an eventRates output plus q');
  const p = isObj(params) ? params : {};
  const inRange = (x, lo, hi) => typeof x === 'number' && x > lo && x <= hi;
  if (!inRange(p.q_max, 0, 1)) bad('params.q_max must be a number above 0 and at most 1');
  if (!(typeof p.lift_min === 'number' && p.lift_min > 1)) bad('params.lift_min must be a number above 1');
  if (!(typeof p.lift_max === 'number' && p.lift_max > 0 && p.lift_max < 1)) bad('params.lift_max must be a number above 0 and below 1');
  if (result.time_ok !== true) return { status: 'insufficient_data', q_ok: null, effect_ok: null, reasons: ['unusable_dates'] };
  if (result.p === null || result.p === undefined) return { status: 'insufficient_data', q_ok: null, effect_ok: null, reasons: ['nothing_to_test'] };
  if (typeof result.q !== 'number' || !(result.q >= 0 && result.q <= 1)) bad('result.q must be a number from 0 to 1 (run adjustRun first)');
  const r = result.ratio, defined = typeof r === 'number' && Number.isFinite(r);
  const q_ok = result.q < p.q_max, effect_ok = defined && (r >= p.lift_min || r <= p.lift_max), reasons = [];
  if (!q_ok) reasons.push('q_not_below_max');
  if (!defined) reasons.push('ratio_undefined'); else if (!effect_ok) reasons.push('ratio_within_limits');
  return { status: q_ok && effect_ok ? 'supported' : q_ok || effect_ok ? 'weak' : 'unsupported', q_ok, effect_ok, reasons };
}

function rateQuery(batch, anchor, event, params) {
  if (!validSuffix(batch)) bad('Invalid batch id');
  for (const [who, e] of [['anchor', anchor], ['event', event]]) {
    if (!isObj(e) || !isStr(e.system) || !isStr(e.code)) bad(`${who} needs a system and a code`);
    if (e.value_rule !== undefined || e.min_episodes !== undefined || e.window !== undefined) bad(`${who}: value rules, episode counts and windows are not supported for counts yet`);
  }
  const p = readParams(params, false), pairs = [...p.allowed].map((x) => x.split('|'));
  const real = (c) => `NULLIF(btrim(${c}), '') IS NOT NULL AND ${c} <> 'unknown'`;
  const text = `WITH pt AS (SELECT patient FROM cce_${batch} WHERE ${real('patient')} GROUP BY patient),
an AS (SELECT DISTINCT ON (patient) patient, t, t_kind, t_precision FROM cce_${batch}
  WHERE ${real('patient')} AND system = $1 AND code = $2
  ORDER BY patient, (t IS NULL), left(t, 10), t, t_kind, t_precision),
ok AS (SELECT patient, left(t, 10)::date AS d, t_kind AS k FROM an WHERE t IS NOT NULL AND t_precision IN ('day', 'instant')),
ev AS (SELECT e.patient, CASE
    WHEN e.t IS NULL THEN 'no_time'
    WHEN e.t_kind IS DISTINCT FROM ok.k AND NOT EXISTS (SELECT 1 FROM unnest($6::text[], $7::text[]) AS k2(ak, vk) WHERE k2.ak = ok.k AND k2.vk = e.t_kind) THEN 'kind_mismatch'
    WHEN e.t_precision IN ('year', 'month') THEN 'too_coarse'
    WHEN left(e.t, 10)::date = ok.d THEN 'at_anchor'
    WHEN abs(left(e.t, 10)::date - ok.d) > $5::int THEN 'outside'
    WHEN left(e.t, 10)::date < ok.d THEN 'pre'
    ELSE 'post' END AS cls
  FROM cce_${batch} e JOIN ok ON ok.patient = e.patient WHERE ${real('e.patient')} AND e.system = $3 AND e.code = $4),
pp AS (SELECT ok.patient,
    count(*) FILTER (WHERE cls = 'pre') AS pre, count(*) FILTER (WHERE cls = 'post') AS post, count(*) FILTER (WHERE cls = 'at_anchor') AS at_anchor,
    count(*) FILTER (WHERE cls IN ('no_time', 'kind_mismatch', 'too_coarse')) AS unusable
  FROM ok LEFT JOIN ev ON ev.patient = ok.patient GROUP BY ok.patient),
us AS (SELECT * FROM pp WHERE unusable = 0)
SELECT (SELECT count(*) FROM pt)::int AS n_patients,
  ((SELECT count(*) FROM pt) - (SELECT count(*) FROM an))::int AS no_anchor,
  (SELECT count(*) FROM an)::int AS exposed,
  (SELECT count(*) FROM us)::int AS usable,
  (SELECT coalesce(sum(pre), 0) FROM us)::int AS events_pre,
  (SELECT coalesce(sum(post), 0) FROM us)::int AS events_post,
  (SELECT coalesce(sum(at_anchor), 0) FROM us)::int AS at_anchor_events,
  (SELECT count(*) FROM us WHERE post > pre)::int AS up,
  (SELECT count(*) FROM us WHERE post < pre)::int AS down,
  (SELECT count(*) FROM us WHERE post = pre)::int AS tied`;
  return { text, values: [anchor.system, anchor.code, event.system, event.code, p.window, pairs.map((x) => x[0]), pairs.map((x) => x[1])] };
}

const RATE_KEYS = ['n_patients', 'no_anchor', 'exposed', 'usable', 'events_pre', 'events_post', 'at_anchor_events', 'up', 'down', 'tied'];
function rateSummaryOf(row, params) {
  const q = isObj(params) ? params : {};
  if (!whole(q.window_days, 1)) bad('params.window_days must be a whole number, 1 or more');
  if (!(typeof q.min_usable_time_share === 'number' && q.min_usable_time_share > 0 && q.min_usable_time_share <= 1)) bad('params.min_usable_time_share must be above 0 and at most 1');
  if (!isObj(row)) bad('the rate query gave no row');
  const out = {};
  for (const k of RATE_KEYS) { const v = Number(row[k]); if (!whole(v, 0)) bad(`count ${k} is not a whole number`); out[k] = v; }
  if (out.no_anchor + out.exposed !== out.n_patients) bad('patients with and without an anchor do not add up to the patients');
  if (out.usable > out.exposed) bad('more usable patients than exposed patients');
  if (out.up + out.down + out.tied !== out.usable) bad('up, down and tied do not add up to the usable patients');
  return rateStats({ n_patients: out.n_patients, no_anchor: out.no_anchor, exposed: out.exposed, usable: out.usable, up: out.up, down: out.down, tied: out.tied, events_pre: out.events_pre, events_post: out.events_post, at_anchor_events: out.at_anchor_events }, q);
}

async function rates(db, batch, anchor, event, params) {
  const q = rateQuery(batch, anchor, event, params);
  const r = await db.query(q.text, q.values);
  return rateSummaryOf(r.rows[0], params);
}

const RATE_SHOWN = ['no_anchor', 'exposed', 'usable', 'up', 'down', 'tied', 'events_pre', 'events_post', 'at_anchor_events'];
function applyRateCellRule(result, params, opts) {
  const p = isObj(params) ? params : {}, o = isObj(opts) ? opts : {};
  if (!isObj(result)) bad('result must be an eventRates output');
  const c = {};
  for (const k of ['n_patients', ...RATE_SHOWN]) { if (!whole(result[k], 0)) bad(`result.${k} must be a whole number, 0 or more`); c[k] = result[k]; }
  if (typeof result.time_ok !== 'boolean') bad('result.time_ok must be true or false');
  if (c.no_anchor + c.exposed !== c.n_patients || c.usable > c.exposed || c.up + c.down + c.tied !== c.usable) bad('the counts of the result do not add up');
  const num = (k) => { const x = result[k]; if (x === null || x === undefined) return null; if (typeof x !== 'number' || !Number.isFinite(x)) bad(`result.${k} must be a number or null`); return x; };
  if (!whole(p.min_usable, 1)) bad('params.min_usable must be a whole number, 1 or more');
  const minUsable = Math.max(MIN_CELL, p.min_usable), mask = o.mask !== false;
  const reasons = [];
  if (!result.time_ok) reasons.push('unusable_dates');
  if (c.usable < minUsable) reasons.push('too_few_usable');
  const ok = reasons.length === 0, hidden = mask && RATE_SHOWN.some((k) => c[k] < MIN_CELL), stats = ok && !hidden;
  const table = Object.fromEntries(RATE_SHOWN.map((k) => [k, mask ? hide(c[k]) : c[k]]));
  const show = (k) => (hidden ? null : num(k));
  return { ok, status: ok ? null : 'insufficient_data', reasons, min_usable: minUsable, time_ok: result.time_ok, table,
    n_patients: hidden ? null : c.n_patients, usable_share: show('usable_share'), n_tested: show('n_tested'),
    rate_pre: stats ? num('rate_pre') : null, rate_post: stats ? num('rate_post') : null, ratio: stats ? num('ratio') : null,
    p: stats ? num('p') : null, p_method: 'sign_test_exact', direction: stats ? (result.direction ?? null) : null,
    cells: ok ? { usable: c.usable, up: c.up, down: c.down, tied: c.tied, events_pre: c.events_pre, events_post: c.events_post } : null };
}

module.exports = { readParams, applyRateCellRule, patientWindows, changeSummary, temporalQuery, temporalSummaryOf, temporal, applyTemporalCellRule, eventWindows, eventRates, rateStatus, rateQuery, rateSummaryOf, rates, CLASSES, EVENT_CLASSES };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  const ev = (t, kind = 'onset', precision = 'day') => ({ t, kind, precision });
  const lab = (t, value, kind = 'onset', precision = 'day', unit = '%') => ({ t, kind, precision, value, unit });
  const P = { window_days: 30, unit: '%' };
  const r = patientWindows(ev('2018-06-01'), [lab('2018-05-20', 8.1), lab('2018-05-30', 7.9), lab('2018-06-01', 7.8), lab('2018-06-10', 7.0), lab('2018-09-01', 6.5), lab('2018-06-02', 7.2, 'onset', 'day', 'mmol/mol')], P);
  assert.deepStrictEqual([r.anchor_status, r.counts.pre, r.counts.at_anchor, r.counts.post, r.counts.outside, r.counts.unit_mismatch, r.unplaced], ['ok', 2, 1, 1, 1, 1, 0]);
  assert.deepStrictEqual([r.pre.value, r.pre.days, r.post.value, r.post.days], [7.9, 2, 7.0, 9]);
  assert.strictEqual(patientWindows(null, [lab('2018-05-20', 8)], P).unplaced, 1);
  assert.strictEqual(patientWindows(ev('2018-06-01'), [lab('2018-06-03', 8, 'effective')], P).counts.kind_mismatch, 1);
  assert.strictEqual(patientWindows(ev('2018-06-01'), [lab('2018-06-03', 8, 'effective')], { ...P, allow_kind_pairs: [['onset', 'effective']] }).counts.post, 1);
  const pr = (a, b) => ({ pre: a === null ? null : { value: a, unit: '%' }, post: b === null ? null : { value: b, unit: '%' } });
  const c = changeSummary([pr(8, 7), pr(9, 7.5), pr(7, 7), pr(7, 8), pr(8, null), pr(null, 6), pr(null, null)], { unit: '%' });
  assert.deepStrictEqual([c.n_patients, c.n_pairs, c.only_pre, c.only_post, c.neither, c.up, c.down, c.unchanged, c.n_tested], [7, 4, 1, 1, 1, 1, 2, 1, 3]);
  assert.deepStrictEqual([c.median_change, c.q1, c.q3, c.p], [-0.5, -1.25, 0.5, 1]);
  const ew = eventWindows(ev('2018-06-01'), [{ t: '2018-05-20', kind: 'onset', precision: 'day' }, { t: '2018-06-10', kind: 'onset', precision: 'day' }, { t: '2018-06-12', kind: 'onset', precision: 'day' }, { t: '2019-06-12', kind: 'onset', precision: 'day' }], P);
  assert.deepStrictEqual([ew.anchor_status, ew.counts.pre, ew.counts.post, ew.counts.outside], ['ok', 1, 2, 1]);
  const er = eventRates([ew, eventWindows(ev('2018-06-01'), [], P), eventWindows(null, [], P)], { window_days: 30, min_usable_time_share: 0.7 });
  assert.deepStrictEqual([er.no_anchor, er.exposed, er.usable, er.events_pre, er.events_post, er.up, er.tied, er.time_ok], [1, 2, 2, 1, 2, 1, 1, true]);
  console.log('miner-temporal self-test ok');
}
