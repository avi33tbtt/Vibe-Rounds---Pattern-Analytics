// VibeRounds Pattern Analytics: cascade miner, part 1a (row O2a, plan CS2, CS3, PD-25). Pure: no database, no patient data.
// episodeSequence(events, params) turns the events of ONE patient into the ordered steps a sequence miner works on.
// events: list of { element, resource, t, t_precision } (element = the text that names one contextual element, e.g. 'system|code'; resource = FHIR type such as Observation or Condition; t as cce-time.js gives it).
// params (optional): episode_gap = { Observation: 1, Condition: 30, ... } whole days, 1 or more, overriding the demo gaps of cascade-time.js (EPISODE_GAP); default_gap for a type not listed (else DEFAULT_GAP).
// 1. Events of the same element form episodes (cascade-time.js groupEpisodes, PD-25): ten blood pressure readings in a day are one episode. Readings, episodes and steps are counted apart.
// 2. An episode whose start has month or year precision cannot be put in day order: it is left out of the steps and COUNTED (coarse_episodes, coarse_events). An event with no usable time is left out and COUNTED (undated_events). Nothing is dropped without a count.
// 3. The dated episodes are ordered by start (compare of cce-time.js). Episodes that start at the same time share ONE step: a step is a set of elements, never ordered inside (same time is not "before"). Elements in a step are sorted by name.
// Returns { steps: [{ elements, t, t_precision, n_episodes, n_events }], n_events, n_episodes, undated_events, coarse_episodes, coarse_events }. n_events = all events given; the steps, undated and coarse add up to it.
// No patient id is taken or returned. The steps describe order of recording in this dataset: an association in time, never a cause (PD-9).
// Row O2b: frequent elements, so low support is pruned BEFORE any sequence is built (PD-23). An element is named 'system|code' (a system is a URL, so the first '|' splits it).
// elementPatientCountsQuery(batch, bucket, buckets) gives { text, values }: ONE parameterised SELECT over cce_<batch> for the patients of ONE bucket (chunked.js bucketClause on patient): per element the DISTINCT patients (never events) and the patients of the bucket (n).
// elementCountsOf(rows) checks the rows and gives { n, elements: { 'system|code': patients } }, which chunked.js mergeCounts adds up over the buckets (every patient is in one bucket, so distinct patients add). Rows without a patient (blank or 'unknown') are not patients.
// Patients with an undated row of the element still count here: this is only an upper bound for pruning, so pruning keeps too much rather than too little. Heavy work: run the buckets with runChunked (rule 10), never inside one request.
// keepFrequent(counts, params) is pure: params.min_patients (whole, 1 or more; never below MIN_CELL 5, PD-10), optional min_support (above 0, at most 1: the share of the eligible patients n) and optional min_eligible (whole: fewer patients than that -> insufficient_data, nothing kept).
// Returns { ok, status, reasons, n, min_patients, kept: [{ element, system, code, patients }] (most patients first, then name), dropped (a number of elements, never their counts: a count under 5 is not shown, PD-10) }.
// Counts are distinct patients in this dataset, crude: support is not a risk and not a cause (PD-9). The three parameters never stand in for each other (CS3).
// Row O2c: the rows behind the steps. sequenceRowsQuery(batch, elements, bucket, buckets) gives { text, values }: ONE parameterised SELECT over cce_<batch> for the patients of ONE bucket (bucketClause on patient), only rows of the KEPT elements
// (elements: [{ system, code }], 1 to 1000, as keepFrequent gives them; they travel as arrays, never in the text), ordered by patient, then time (undated last). Columns: patient, resource, system, code, t, t_precision, encounter. Run it with the read-only pool.
// rowsByPatient(rows) is pure: it checks the rows and groups them per patient into lists of events { element ('system|code'), resource, t, t_precision, encounter_id? } ready for episodeSequence. The patient id is used for grouping only and is NOT returned:
// { patients: [events, ...] (in the order of the ids), n_patients, n_events }. Rows without a patient (blank or 'unknown') are not patients. The rows stay in the server's memory for one bucket; nothing here leaves it. Heavy work: buckets run as chunks (rule 10, O2d).
// Row O2d: buildSequences(db, batch, params, opts) builds the sequence database of a batch, as a chunked job (TRACKER rule 10), never inside one request. Two passes over the patient buckets (chunked.js runChunked, so progress, cancel and a turn for other requests between chunks):
// pass 1 counts the distinct patients per element (O2b) and keepFrequent prunes low support; pass 2 reads the rows of the kept elements bucket by bucket (O2c) and turns each patient into steps (O2a). params: min_patients (and optional min_support, min_eligible) for keepFrequent, episode_gap and default_gap for episodeSequence;
// they are checked BEFORE any query runs. opts: buckets (default 16), resources (row O5a), onProgress({ phase: 'counts' | 'rows', done, total }) with NUMBERS only (a partial never carries patient data), shouldStop(), yieldTurn.
// Result { ok, status, stopped, reasons, n (eligible patients), min_patients, kept: [{ element, system, code, patients }], dropped, sequences, n_sequences, no_steps_patients, n_events, n_episodes, undated_events, coarse_episodes, coarse_events }.
// sequences: one entry per patient with at least one step, each a list of steps { elements, t, t_precision }: NO patient id (nor any order by patient) is in it. It stays in the server's memory for the miner (O3); the owner-only result of the job shows counts, never these. A patient whose events all lack a usable day is counted in no_steps_patients.
// Not ok: stopped (cancelled, nothing returned but the progress), or insufficient_data (too few patients, or no element has enough patients): then there are no sequences. Order of recording in this dataset, crude: never a cause (PD-9).
// Row O5a: scope modes (PD-22, v1). modeResources(mode) gives the FHIR types of a mode: 'conditions' = ['Condition'], 'observations' = ['Observation'], 'mixed' = both; any other mode is refused. elementPatientCountsQuery(batch, bucket, buckets, resources?), sequenceRowsQuery(batch, elements, bucket, buckets, resources?) and buildSequences(db, batch, params, { resources }) take the optional list: only rows of those types are counted and read (resource = ANY(a value array), parameterised; both passes get the same list, so pruning matches the rows read).
// Only Condition and Observation are allowed in v1 (medications and procedures come later in the same engine); no list means every type, as before. The eligible patients n stay ALL patients with a row (the support share keeps one denominator whatever the mode); an element's patients count only rows of the chosen types.
// Row O3a: the plain reference matcher. holds(sequence, pattern, params) says whether ONE patient's steps (the shape buildSequences gives: [{ elements, t, t_precision }, ...] in time order) contain the pattern (a list of element names, 'system|code') in order:
// each pattern element matches an element of a step, each next one in a LATER step (one step never matches twice, so A then A needs two steps; two elements of one step are at the same time, not in order). params (optional): min_gap_days (whole, 0 or more) and max_gap_days (whole, at least min_gap_days):
// the whole days from one matched step to the next (day counts of cce-time.js diffDays; steps made by episodeSequence are day precision or finer, anything coarser is refused). No gap parameter: any later step does.
// With a maximum gap the EARLIEST match is not enough (an early match can break the gap while a later one holds), so every step where each pattern prefix can end is tracked (dynamic programming over the steps, not a guess); endPositions(sequence, pattern, params) gives those step numbers for the whole pattern, holds is endPositions non-empty.
// The miner (O3b, O3c) is checked against this. Order of recording in this dataset: an association in time, never a cause (PD-9). Pure: no database, no patient data.
// Row O3b: prefixSpan(sequences, params) is PrefixSpan written in the repo (PD-23, no dependency). sequences: one list of steps per patient (buildSequences gives them; only step.elements is read, each step a set of element names). It finds the frequent ordered patterns:
// support = DISTINCT patients (one patient counts once however often the pattern occurs in them); params.min_patients (whole, 1 or more; never below MIN_CELL 5, PD-10) and params.max_length (whole, 1 to 10; the demo value is 4) are passed in, nothing is hard-coded. Low support is pruned at every extension (a pattern under the minimum is never grown),
// the same rule as keepFrequent; elements repeat (A then A is allowed, it needs two steps); two elements of one step are at the same time and never form an ordered pattern. Order only here: no gap rules yet (O3c), so the earliest end of a pattern is enough.
// Result { patterns: [{ pattern: ['system|code', ...], length, patients }], n (patients), min_patients (the one used), max_length }, ordered by length, then most patients, then name: the same input in any order gives the same answer. Length 1 patterns are the single elements; a cascade is length 2 or more.
// Checked against holds (O3a) in the tests: every pattern's patients equal the holds count, and no pattern over the minimum is missing. These count order of recording in this dataset, crude: support is not a risk and not a cause (PD-9).
// Row O3c: prefixSpan also takes params.min_gap_days and params.max_gap_days (the same rules and checks as holds, O3a: whole days from one matched step to the next, day precision or finer). With a gap the EARLIEST end of a pattern is not enough, so the projection keeps EVERY step where the pattern so far can end, per patient;
// an extension is kept when ANY kept end has the next element at a later step inside the gap. Support is still distinct patients, and low support is still pruned (a pattern that holds still holds for its prefix with the same gap, so pruning stays sound). No gap parameter: the earliest end only, as in O3b. Counts equal holds patient by patient (checked in the tests).
// Row O3d: cascadeTree(patterns, params) turns the frequent patterns of prefixSpan (the list, or the whole result) into a tree: one node per pattern { id, parent, pattern, element (its last element), length, patients (exact, owner's session), patients_shown (hide: under 5 is '<5', PD-10), children, branching (more than one continuation: a shared prefix) }.
// Ids are c1, c2, ... in the order length, most patients, name (the same patterns in any order give the same tree); a parent is the pattern without its last element and must be in the list (prefixSpan guarantees it, anything else is refused). roots are the length 1 nodes; cascades are the maximal patterns of length 2 or more (not a sub-sequence, gaps allowed, of any other pattern in the tree, so a>b>c hides a>c and b>c): a cascade is order of recording in this dataset, crude, never a cause (PD-9).
// params.max_patterns (whole, 1 or more, default 500) caps the nodes kept (shortest first, so a kept node always has its parent); over it: truncated true and n_patterns says how many there were. Pure: no database, no patient data.
// Self-test: node miner-cascade.js --selftest
'use strict';

const CT = require('./cascade-time');
const { compare, parseTime, diffDays } = require('./cce-time');

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const whole = (x, lo) => Number.isInteger(x) && x >= lo;
const fine = (p) => p === 'day' || p === 'instant';
function bad(msg) { const e = new Error(msg); e.code = 'invalid'; throw e; }

function gapOf(resource, params) {
  const p = isObj(params) ? params : {};
  if (p.episode_gap !== undefined && !isObj(p.episode_gap)) bad('params.episode_gap must be an object of whole days by resource type');
  const table = p.episode_gap || {};
  for (const [k, v] of Object.entries(table)) if (!whole(v, 1)) bad(`params.episode_gap.${k} must be a whole number, 1 or more`);
  if (p.default_gap !== undefined && !whole(p.default_gap, 1)) bad('params.default_gap must be a whole number, 1 or more');
  if (Object.prototype.hasOwnProperty.call(table, resource)) return table[resource];
  if (Object.prototype.hasOwnProperty.call(CT.EPISODE_GAP, resource)) return CT.EPISODE_GAP[resource];
  return p.default_gap === undefined ? CT.DEFAULT_GAP : p.default_gap;
}

function episodeSequence(events, params) {
  if (!Array.isArray(events)) bad('events must be a list');
  gapOf('', params);   // checks the parameters even when there are no events
  const byElement = new Map();
  events.forEach((e, i) => {
    if (!isObj(e)) bad(`events[${i}] must be an object`);
    if (typeof e.element !== 'string' || e.element.trim() === '') bad(`events[${i}].element must be a non-empty text`);
    if (e.resource !== undefined && e.resource !== null && typeof e.resource !== 'string') bad(`events[${i}].resource must be a text`);
    if (e.t !== null && e.t !== undefined && typeof e.t !== 'string') bad(`events[${i}].t must be a date text or null`);
    if (!byElement.has(e.element)) byElement.set(e.element, []);
    byElement.get(e.element).push({ patient: 'p', code: e.element, resource: e.resource || '', t: e.t === undefined ? null : e.t, t_precision: e.t_precision || null });
  });
  let undated = 0, coarseEpisodes = 0, coarseEvents = 0;
  const dated = [];
  for (const [element, list] of byElement) {
    const g = CT.groupEpisodes(list, gapOf(list[0].resource, params));
    undated += g.undated.length;
    for (const ep of g.episodes) {
      if (!fine(ep.start.t_precision || inferred(ep.start))) { coarseEpisodes += 1; coarseEvents += ep.n; continue; }
      dated.push({ element, start: ep.start, n: ep.n });
    }
  }
  const order = (a, b) => { const c = compare(a.start, b.start); return c === 'before' ? -1 : c === 'after' ? 1 : a.element < b.element ? -1 : a.element > b.element ? 1 : 0; };
  dated.sort(order);
  const steps = [];
  for (const d of dated) {
    const cur = steps[steps.length - 1];
    if (cur && compare(cur.first, d.start) === 'simultaneous') { cur.elements.push(d.element); cur.n_episodes += 1; cur.n_events += d.n; }
    else steps.push({ first: d.start, elements: [d.element], n_episodes: 1, n_events: d.n });
  }
  return {
    steps: steps.map((s) => ({ elements: s.elements.sort(), t: s.first.t, t_precision: s.first.t_precision || inferred(s.first), n_episodes: s.n_episodes, n_events: s.n_events })),
    n_events: events.length, n_episodes: dated.length + coarseEpisodes, undated_events: undated, coarse_episodes: coarseEpisodes, coarse_events: coarseEvents
  };
}

// The precision of a time text when the event did not state one (cce-time.js parseTime knows it).
function inferred(e) { const p = parseTime(e.t); return p ? p.precision : null; }

const { validSuffix } = require('./fhir-tables');
const { bucketClause } = require('./chunked');
const { MIN_CELL, hide } = require('./cascade-strength');

const MODES = Object.freeze({ conditions: Object.freeze(['Condition']), observations: Object.freeze(['Observation']), mixed: Object.freeze(['Condition', 'Observation']) });
function modeResources(mode) {
  if (typeof mode !== 'string' || !Object.prototype.hasOwnProperty.call(MODES, mode)) bad("mode must be 'conditions', 'observations' or 'mixed'");
  return [...MODES[mode]];
}
// resources: undefined (every type) or a list of 1 to 2 different allowed types; gives a new sorted list or null.
function resourcesOf(resources) {
  if (resources === undefined || resources === null) return null;
  const allowed = MODES.mixed;
  if (!Array.isArray(resources) || resources.length < 1 || resources.length > allowed.length || resources.some((r) => !allowed.includes(r)) || new Set(resources).size !== resources.length) bad(`resources must be a list of different types from: ${allowed.join(', ')}`);
  return [...resources].sort();
}

function elementPatientCountsQuery(batch, bucket, buckets, resources) {
  if (!validSuffix(batch)) bad('Invalid batch id');
  const res = resourcesOf(resources);
  let split;
  try { split = bucketClause('patient', buckets, bucket, 1); } catch (e) { bad(e.message); }
  const valid = "NULLIF(btrim(patient), '') IS NOT NULL AND patient <> 'unknown'";
  const text = `SELECT system, code, count(DISTINCT patient)::int AS patients,
  (SELECT count(DISTINCT patient) FROM cce_${batch} WHERE ${valid} AND ${split.text})::int AS n
FROM cce_${batch} WHERE ${valid} AND ${split.text} AND NULLIF(btrim(system), '') IS NOT NULL AND NULLIF(btrim(code), '') IS NOT NULL${res ? ' AND resource = ANY($3::text[])' : ''}
GROUP BY system, code ORDER BY system, code`;
  return { text, values: res ? [...split.params, res] : split.params };
}

function elementCountsOf(rows) {
  if (!Array.isArray(rows)) bad('the count query gave no rows');
  const elements = {}; let n = null;
  rows.forEach((r, i) => {
    if (!isObj(r) || typeof r.system !== 'string' || typeof r.code !== 'string') bad(`rows[${i}] needs a system and a code`);
    const k = Number(r.patients), nb = Number(r.n);
    if (!whole(k, 1) || !whole(nb, 0)) bad(`rows[${i}] counts must be whole numbers`);
    if (n !== null && n !== nb) bad('the rows disagree on the patients of the bucket');
    if (k > nb) bad(`rows[${i}]: more patients have the element than there are patients`);
    n = nb;
    const key = `${r.system}|${r.code}`;
    if (Object.prototype.hasOwnProperty.call(elements, key)) bad(`rows[${i}] repeats ${key}`);
    elements[key] = k;
  });
  return { n: n === null ? 0 : n, elements };
}

async function elementPatientCounts(db, batch, bucket, buckets, resources) {
  const q = elementPatientCountsQuery(batch, bucket, buckets, resources);
  return elementCountsOf((await db.query(q.text, q.values)).rows);
}

function keepFrequent(counts, params) {
  if (!isObj(counts) || !whole(counts.n, 0) || !isObj(counts.elements)) bad('counts must be { n, elements } (elementCountsOf, merged over the buckets)');
  const p = isObj(params) ? params : {};
  if (!whole(p.min_patients, 1)) bad('params.min_patients must be a whole number, 1 or more');
  if (p.min_support !== undefined && !(typeof p.min_support === 'number' && p.min_support > 0 && p.min_support <= 1)) bad('params.min_support must be a number above 0 and at most 1');
  if (p.min_eligible !== undefined && !whole(p.min_eligible, 1)) bad('params.min_eligible must be a whole number, 1 or more');
  const entries = Object.entries(counts.elements);
  for (const [k, v] of entries) if (!whole(v, 1) || v > counts.n || !k.includes('|')) bad(`elements.${k} must be a whole number of patients, at most n, under a 'system|code' name`);
  const min = Math.max(MIN_CELL, p.min_patients);
  if (p.min_eligible !== undefined && counts.n < p.min_eligible) return { ok: false, status: 'insufficient_data', reasons: ['too_few_patients'], n: counts.n, min_patients: min, kept: [], dropped: entries.length };
  const kept = entries.filter(([, v]) => v >= min && (p.min_support === undefined || v / counts.n >= p.min_support))
    .map(([k, v]) => { const i = k.indexOf('|'); return { element: k, system: k.slice(0, i), code: k.slice(i + 1), patients: v }; })
    .sort((a, b) => b.patients - a.patients || (a.element < b.element ? -1 : a.element > b.element ? 1 : 0));
  return { ok: true, status: null, reasons: [], n: counts.n, min_patients: min, kept, dropped: entries.length - kept.length };
}

const MAX_ELEMENTS = 1000;

function sequenceRowsQuery(batch, elements, bucket, buckets, resources) {
  if (!validSuffix(batch)) bad('Invalid batch id');
  if (!Array.isArray(elements) || elements.length < 1 || elements.length > MAX_ELEMENTS) bad(`elements must be a list of 1 to ${MAX_ELEMENTS} { system, code }`);
  elements.forEach((e, i) => { if (!isObj(e) || typeof e.system !== 'string' || e.system.trim() === '' || typeof e.code !== 'string' || e.code.trim() === '') bad(`elements[${i}] needs a system and a code`); });
  const res = resourcesOf(resources);
  let split;
  try { split = bucketClause('patient', buckets, bucket, 1); } catch (e) { bad(e.message); }
  const text = `SELECT patient, resource, system, code, t, t_precision, encounter FROM cce_${batch}
WHERE NULLIF(btrim(patient), '') IS NOT NULL AND patient <> 'unknown' AND ${split.text}
  AND (system, code) IN (SELECT * FROM unnest($3::text[], $4::text[]))${res ? '\n  AND resource = ANY($5::text[])' : ''}
ORDER BY patient, (t IS NULL), left(t, 10), t, system, code`;
  return { text, values: [...split.params, elements.map((e) => e.system), elements.map((e) => e.code), ...(res ? [res] : [])] };
}

function rowsByPatient(rows) {
  if (!Array.isArray(rows)) bad('rows must be a list');
  const by = new Map(); let n = 0;
  rows.forEach((r, i) => {
    if (!isObj(r)) bad(`rows[${i}] must be an object`);
    if (typeof r.system !== 'string' || typeof r.code !== 'string' || r.system === '' || r.code === '') bad(`rows[${i}] needs a system and a code`);
    if (r.t !== null && r.t !== undefined && typeof r.t !== 'string') bad(`rows[${i}].t must be a date text or null`);
    if (r.resource !== null && r.resource !== undefined && typeof r.resource !== 'string') bad(`rows[${i}].resource must be a text or null`);
    if (typeof r.patient !== 'string' || r.patient.trim() === '' || r.patient === 'unknown') return;   // not a patient
    const ev = { element: `${r.system}|${r.code}`, resource: r.resource || '', t: r.t === undefined ? null : r.t, t_precision: r.t_precision || null };
    if (typeof r.encounter === 'string' && r.encounter.trim() !== '') ev.encounter_id = r.encounter;
    if (!by.has(r.patient)) by.set(r.patient, []);
    by.get(r.patient).push(ev); n += 1;
  });
  const ids = [...by.keys()].sort();
  return { patients: ids.map((id) => by.get(id)), n_patients: ids.length, n_events: n };
}

const { runChunked, DEFAULT_BUCKETS } = require('./chunked');

const SUMS = ['n_events', 'n_episodes', 'undated_events', 'coarse_episodes', 'coarse_events', 'no_steps_patients'];
const mergeRows = (a, b) => (a === undefined ? b : { sequences: a.sequences.concat(b.sequences), ...Object.fromEntries(SUMS.map((k) => [k, a[k] + b[k]])) });

async function buildSequences(db, batch, params, opts) {
  const o = isObj(opts) ? opts : {}, buckets = o.buckets === undefined ? DEFAULT_BUCKETS : o.buckets;
  if (!validSuffix(batch)) bad('Invalid batch id');
  if (!db || typeof db.query !== 'function') bad('db must have a query function');
  const resources = resourcesOf(o.resources);   // checked before any query runs, like the parameters
  keepFrequent({ n: 0, elements: {} }, params);
  episodeSequence([], params);
  const common = { buckets, shouldStop: o.shouldStop, yieldTurn: o.yieldTurn };
  const report = (phase, offset) => (p) => { if (typeof o.onProgress === 'function') o.onProgress({ phase, done: offset + p.done, total: 2 * p.total }); };
  const stopped = (done, total) => ({ ok: false, status: 'stopped', stopped: true, reasons: [], done, total, sequences: [], kept: [], n_sequences: 0 });
  const one = await runChunked({ ...common, work: (b, bs) => elementPatientCounts(db, batch, b, bs, resources || undefined), onProgress: report('counts', 0) });
  if (one.stopped) return stopped(one.done, 2 * one.total);
  const keep = keepFrequent(one.result, params);
  const empty = { ok: false, stopped: false, n: keep.n, min_patients: keep.min_patients, kept: [], dropped: keep.dropped, sequences: [], n_sequences: 0 };
  if (!keep.ok) return { ...empty, status: keep.status, reasons: keep.reasons };
  if (keep.kept.length === 0) return { ...empty, status: 'insufficient_data', reasons: ['no_frequent_elements'] };
  const two = await runChunked({ ...common, merge: mergeRows, onProgress: report('rows', buckets),
    work: async (b, bs) => {
      const q = sequenceRowsQuery(batch, keep.kept, b, bs, resources || undefined), g = rowsByPatient((await db.query(q.text, q.values)).rows);
      const out = { sequences: [], ...Object.fromEntries(SUMS.map((k) => [k, 0])) };
      for (const events of g.patients) {
        const r = episodeSequence(events, params);
        for (const k of ['n_events', 'n_episodes', 'undated_events', 'coarse_episodes', 'coarse_events']) out[k] += r[k];
        if (r.steps.length) out.sequences.push(r.steps.map((x) => ({ elements: x.elements, t: x.t, t_precision: x.t_precision }))); else out.no_steps_patients += 1;
      }
      return out;
    } });
  if (two.stopped) return stopped(buckets + two.done, 2 * buckets);
  const r = two.result;
  return { ok: true, status: null, stopped: false, reasons: [], n: keep.n, min_patients: keep.min_patients, kept: keep.kept, dropped: keep.dropped, sequences: r.sequences, n_sequences: r.sequences.length, ...Object.fromEntries(SUMS.map((k) => [k, r[k]])) };
}

function gapRules(params) {
  const p = isObj(params) ? params : {};
  if (p.min_gap_days !== undefined && !whole(p.min_gap_days, 0)) bad('params.min_gap_days must be a whole number, 0 or more');
  if (p.max_gap_days !== undefined && !whole(p.max_gap_days, 0)) bad('params.max_gap_days must be a whole number, 0 or more');
  if (p.max_gap_days !== undefined && p.min_gap_days !== undefined && p.max_gap_days < p.min_gap_days) bad('params.max_gap_days must not be below min_gap_days');
  return { min: p.min_gap_days === undefined ? 0 : p.min_gap_days, max: p.max_gap_days === undefined ? Infinity : p.max_gap_days, any: p.min_gap_days === undefined && p.max_gap_days === undefined };
}

function endPositions(sequence, pattern, params) {
  if (!Array.isArray(sequence)) bad('sequence must be a list of steps');
  if (!Array.isArray(pattern) || pattern.length < 1 || pattern.some((e) => typeof e !== 'string' || e === '')) bad('pattern must be a non-empty list of element names');
  const g = gapRules(params);
  sequence.forEach((st, i) => {
    if (!isObj(st) || !Array.isArray(st.elements) || st.elements.length < 1 || typeof st.t !== 'string') bad(`sequence[${i}] must be { elements, t, t_precision }`);
    if (i > 0 && compare(sequence[i - 1], st) !== 'before') bad(`sequence[${i}] must be later than the step before it`);
  });
  const gap = (i, j) => { const d = diffDays(sequence[i], sequence[j]); if (d === null) bad('step times must be day precision or finer'); return d; };
  let ends = sequence.map((st, i) => i).filter((i) => sequence[i].elements.includes(pattern[0]));
  for (let k = 1; k < pattern.length && ends.length; k++) {
    const next = [];
    for (let j = 0; j < sequence.length; j++) {
      if (!sequence[j].elements.includes(pattern[k])) continue;
      if (ends.some((i) => i < j && (g.any || (gap(i, j) >= g.min && gap(i, j) <= g.max)))) next.push(j);
    }
    ends = next;
  }
  return ends;
}

const holds = (sequence, pattern, params) => endPositions(sequence, pattern, params).length > 0;

const MAX_PATTERN_LENGTH = 10;

function prefixSpan(sequences, params) {
  if (!Array.isArray(sequences)) bad('sequences must be a list (one list of steps per patient)');
  const p = isObj(params) ? params : {};
  if (!whole(p.min_patients, 1)) bad('params.min_patients must be a whole number, 1 or more');
  if (!whole(p.max_length, 1) || p.max_length > MAX_PATTERN_LENGTH) bad(`params.max_length must be a whole number from 1 to ${MAX_PATTERN_LENGTH}`);
  const min = Math.max(MIN_CELL, p.min_patients);
  const g = gapRules(p);
  const steps = sequences.map((sq, i) => {
    if (!Array.isArray(sq)) bad(`sequences[${i}] must be a list of steps`);
    sq.forEach((st, j) => {
      if (!isObj(st) || !Array.isArray(st.elements) || st.elements.some((e) => typeof e !== 'string' || e === '')) bad(`sequences[${i}][${j}] must have a list of element names`);
      if (g.any) return;   // no gap rule: only the order of the steps is read
      if (typeof st.t !== 'string') bad(`sequences[${i}][${j}] must have a time t when a gap is set`);
      if (j > 0 && compare(sq[j - 1], st) !== 'before') bad(`sequences[${i}][${j}] must be later than the step before it`);
    });
    return sq;
  });
  const seqs = steps.map((sq) => sq.map((st) => new Set(st.elements)));
  const gapOk = (s, i, j) => {
    const d = diffDays(steps[s][i], steps[s][j]);
    if (d === null) bad('step times must be day precision or finer');
    return d >= g.min && d <= g.max;
  };
  const patterns = [];
  // proj: [{ s: index of a sequence, ends: ascending steps where the pattern so far ends (no gap rule: the earliest alone) }]
  const grow = (prefix, proj) => {
    const seen = new Map();   // element -> projected sequences that have it after an end
    for (const { s, ends } of proj) {
      const found = new Map();   // element -> steps where the extended pattern ends
      for (let j = ends[0] + 1; j < seqs[s].length; j++) {
        const reached = g.any || ends.some((i) => i < j && (i < 0 || gapOk(s, i, j)));   // i = -1 is the start: any step
        if (!reached) continue;
        for (const e of seqs[s][j]) {
          if (g.any && found.has(e)) continue;
          if (!found.has(e)) found.set(e, []);
          found.get(e).push(j);
        }
      }
      for (const [e, js] of found) { if (!seen.has(e)) seen.set(e, []); seen.get(e).push({ s, ends: js }); }
    }
    for (const e of [...seen.keys()].sort()) {
      const next = seen.get(e);
      if (next.length < min) continue;   // low support: never grown
      const pattern = [...prefix, e];
      patterns.push({ pattern, length: pattern.length, patients: next.length });
      if (pattern.length < p.max_length) grow(pattern, next);
    }
  };
  grow([], seqs.map((_, s) => ({ s, ends: [-1] })));
  patterns.sort((a, b) => a.length - b.length || b.patients - a.patients || (a.pattern.join('\u0000') < b.pattern.join('\u0000') ? -1 : 1));
  return { patterns, n: seqs.length, min_patients: min, max_length: p.max_length, ...(g.any ? {} : { min_gap_days: g.min, max_gap_days: g.max === Infinity ? null : g.max }) };
}

const MAX_TREE_NODES = 500;
const isSub = (small, big) => { let k = 0; for (const e of big) if (k < small.length && e === small[k]) k++; return k === small.length; };

function cascadeTree(patterns, params) {
  const list = isObj(patterns) && Array.isArray(patterns.patterns) ? patterns.patterns : patterns;
  if (!Array.isArray(list)) bad('patterns must be a list of { pattern, length, patients }');
  const p = isObj(params) ? params : {};
  if (p.max_patterns !== undefined && !whole(p.max_patterns, 1)) bad('params.max_patterns must be a whole number, 1 or more');
  const cap = p.max_patterns === undefined ? MAX_TREE_NODES : p.max_patterns;
  const key = (pt) => pt.join('\u0000');
  const seen = new Set();
  list.forEach((x, i) => {
    if (!isObj(x) || !Array.isArray(x.pattern) || x.pattern.length < 1 || x.pattern.some((e) => typeof e !== 'string' || e === '')) bad(`patterns[${i}] must have a pattern (a non-empty list of element names)`);
    if (!whole(x.patients, 0)) bad(`patterns[${i}] must have patients, a whole number`);
    if (seen.has(key(x.pattern))) bad(`patterns[${i}] is listed twice`);
    seen.add(key(x.pattern));
  });
  const sorted = [...list].sort((a, b) => a.pattern.length - b.pattern.length || b.patients - a.patients || (key(a.pattern) < key(b.pattern) ? -1 : 1));
  const kept = sorted.slice(0, cap), ids = new Map();
  const nodes = kept.map((x, i) => {
    const id = `c${i + 1}`;
    ids.set(key(x.pattern), id);
    let parent = null;
    if (x.pattern.length > 1) {
      parent = ids.get(key(x.pattern.slice(0, -1))) || null;
      if (parent === null) bad(`patterns[] ${x.pattern.join('>')} has no parent pattern in the list`);
    }
    return { id, parent, pattern: [...x.pattern], element: x.pattern[x.pattern.length - 1], length: x.pattern.length, patients: x.patients, patients_shown: hide(x.patients), children: [], branching: false };
  });
  const byId = new Map(nodes.map((n) => [n.id, n]));
  for (const n of nodes) if (n.parent) byId.get(n.parent).children.push(n.id);
  for (const n of nodes) n.branching = n.children.length > 1;
  return {
    nodes, roots: nodes.filter((n) => n.parent === null).map((n) => n.id),
    cascades: nodes.filter((n) => n.length >= 2 && !nodes.some((o) => o.length > n.length && isSub(n.pattern, o.pattern))).map((n) => n.id),
    n_patterns: list.length, truncated: list.length > cap, max_patterns: cap,
  };
}

module.exports = { modeResources, resourcesOf, cascadeTree, prefixSpan, holds, endPositions, buildSequences, episodeSequence, sequenceRowsQuery, rowsByPatient, elementPatientCountsQuery, elementCountsOf, elementPatientCounts, keepFrequent };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  const E = (element, t, resource = 'Observation', t_precision = 'day') => ({ element, resource, t, t_precision: t === null ? null : t_precision });
  const r = episodeSequence([E('b', '2020-03-05'), E('a', '2020-03-01'), E('c', '2020-03-05'), E('a', '2020-03-01'), E('d', null), E('m', '2020-03', 'Observation', 'month')]);
  assert.deepStrictEqual(r.steps.map((s) => s.elements), [['a'], ['b', 'c']]);   // b and c share a day: one step, a set
  assert.deepStrictEqual([r.n_events, r.n_episodes, r.undated_events, r.coarse_episodes, r.coarse_events], [6, 4, 1, 1, 1]);
  assert.strictEqual(r.steps[0].n_events, 2);   // two readings of a on one day: one episode
  assert.throws(() => episodeSequence([{ element: '' }]), /element/);
  const kf = keepFrequent({ n: 100, elements: { 'S|a': 40, 'S|b': 7, 'S|c': 4 } }, { min_patients: 5, min_support: 0.1 });
  assert.deepStrictEqual([kf.kept.map((k) => k.element), kf.dropped, kf.min_patients], [['S|a'], 2, 5]);
  const g = rowsByPatient([{ patient: 'p2', system: 'S', code: 'a', t: '2020-01-01', t_precision: 'day', resource: 'Observation' }, { patient: 'p1', system: 'S', code: 'b', t: null }, { patient: 'unknown', system: 'S', code: 'a' }]);
  assert.deepStrictEqual([g.n_patients, g.n_events, g.patients[0][0].element, JSON.stringify(g).includes('p1')], [2, 2, 'S|b', false]);
  const S = (d, ...e) => ({ elements: e, t: `2020-01-${String(d).padStart(2, '0')}`, t_precision: 'day' });
  assert.ok(holds([S(1, 'a'), S(5, 'b')], ['a', 'b']) && !holds([S(1, 'a', 'b')], ['a', 'b']) && !holds([S(1, 'b'), S(5, 'a')], ['a', 'b']));
  assert.ok(holds([S(1, 'a'), S(2, 'b'), S(20, 'b'), S(25, 'c')], ['a', 'b', 'c'], { max_gap_days: 10 }) === false && holds([S(1, 'a'), S(2, 'b'), S(20, 'b'), S(25, 'c')], ['a', 'b', 'c'], { max_gap_days: 19 }));
  const T = (...e) => ({ elements: e });
  const ps = prefixSpan(Array.from({ length: 6 }, () => [T('a'), T('b')]).concat([[T('b'), T('a')]]), { min_patients: 5, max_length: 3 });
  assert.deepStrictEqual(ps.patterns.map((x) => `${x.pattern.join('>')}:${x.patients}`), ['a:7', 'b:7', 'a>b:6']);
  const tr = cascadeTree(prefixSpan(Array.from({ length: 6 }, () => [T('a'), T('b'), T('c')]), { min_patients: 5, max_length: 3 }));
  assert.deepStrictEqual([tr.cascades.length, tr.nodes.find((n) => n.pattern.join('>') === 'a>b>c').parent === tr.nodes.find((n) => n.pattern.join('>') === 'a>b').id], [1, true]);
  console.log('miner-cascade self-test ok');
}
