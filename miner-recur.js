// VibeRounds Pattern Analytics: recurrence miner, part 1 (row P1, plan CS3 D recurrence, PD-25). Pure: no database, no patient data.
// patientRecurrence(events, params) looks at ONE patient and ONE element (events are that patient's rows of one code: { patient, code, resource?, t, t_precision }, as cce-time.js gives them).
// It counts four things SEPARATELY and never merges them (PD-25):
// - readings: the Observation rows (ten blood pressure readings in one day are ten readings);
// - diagnoses: the Condition rows (a condition recorded again is another diagnosis record);
// - episodes: groupEpisodes of cascade-time.js with the episode gap (ten readings in one day are ONE episode); an undated row cannot form an episode and is counted in `undated`;
// - repeats: the rows in all, readings + diagnoses + rows of other types (what "minimum repeats" counts within one patient).
// params (passed in, never hard-coded here): min_repeats (whole, 2 or more), min_episodes (whole, 2 or more), episode_gap_days (whole, 1 or more; left out = the demo gap of the row's type, EPISODE_GAP of cascade-time.js),
// repeat_window_days (whole, 1 or more, or left out = the whole record): only episodes that START within that many days of the first episode are counted.
// Class (first hit wins): no_events (nothing), no_time (rows but not one dated: episodes cannot be told), once (fewer rows than min_repeats), one_episode (enough rows but fewer episodes than min_episodes: a repeat inside one episode, NOT a recurrence), recurring (both minimums met).
// tallyRecurrence(classes) counts a list of classes. Counts describe recurrence in this dataset, not a cause or a prognosis (PD-9). minimum repeats (within a patient) and minimum supporting patients (across patients) never replace each other.
// Row P3: patternRepeats and sequenceRepeatSupport (a whole ordered pattern again and again in one patient).
// Row P2: recurrenceSupport adds the population view (patients and rows side by side, small-cell rule, mask).
// Self-test: node miner-recur.js --selftest
'use strict';
const { groupEpisodes, EPISODE_GAP, DEFAULT_GAP } = require('./cascade-time');
const { diffDays } = require('./cce-time');

const CLASSES = Object.freeze(['no_events', 'no_time', 'once', 'one_episode', 'recurring']);
const DEMO = Object.freeze({ min_repeats: 2, min_episodes: 2 });
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const bad = (msg) => { const e = new Error(msg); e.code = 'invalid'; throw e; };
const whole = (x, min) => Number.isInteger(x) && x >= min;

function readParams(params) {
  if (!isObj(params)) bad('params must be an object');
  const known = ['min_repeats', 'min_episodes', 'episode_gap_days', 'repeat_window_days'], extra = Object.keys(params).find((k) => !known.includes(k));
  if (extra) bad(`${extra} is not read by the recurrence miner`);
  if (!whole(params.min_repeats, 2)) bad('min_repeats must be a whole number, 2 or more');
  if (!whole(params.min_episodes, 2)) bad('min_episodes must be a whole number, 2 or more');
  if (params.episode_gap_days !== undefined && !whole(params.episode_gap_days, 1)) bad('episode_gap_days must be a whole number, 1 or more');
  if (params.repeat_window_days !== undefined && !whole(params.repeat_window_days, 1)) bad('repeat_window_days must be a whole number, 1 or more');
  return params;
}

function patientRecurrence(events, params) {
  const p = readParams(params);
  if (!Array.isArray(events)) bad('events must be a list');
  const e0 = events[0];
  if (e0 && events.some((e) => !isObj(e) || e.patient !== e0.patient || e.code !== e0.code)) bad('events must be one patient and one code');
  const readings = events.filter((e) => e.resource === 'Observation').length, diagnoses = events.filter((e) => e.resource === 'Condition').length;
  const gap = p.episode_gap_days !== undefined ? p.episode_gap_days : (e0 && EPISODE_GAP[e0.resource] !== undefined ? EPISODE_GAP[e0.resource] : DEFAULT_GAP);
  const g = groupEpisodes(events, gap);
  const first = g.episodes[0];
  const inWindow = p.repeat_window_days === undefined ? g.episodes : g.episodes.filter((x) => { const d = diffDays(first.start, x.start); return d !== null && d <= p.repeat_window_days; });
  const out = { repeats: events.length, readings, diagnoses, episodes: inWindow.length, undated: g.undated.length, gap_days: gap };
  let cls;
  if (!events.length) cls = 'no_events';
  else if (!g.episodes.length) cls = 'no_time';
  else if (events.length < p.min_repeats) cls = 'once';
  else if (inWindow.length < p.min_episodes) cls = 'one_episode';
  else cls = 'recurring';
  return { ...out, class: cls };
}

function tallyRecurrence(classes) {
  if (!Array.isArray(classes)) bad('classes must be a list');
  const out = Object.fromEntries(CLASSES.map((c) => [c, 0]));
  for (const c of classes) { if (!CLASSES.includes(c)) bad(`unknown class ${String(c)}`); out[c] += 1; }
  return { ...out, n: classes.length, usable: out.once + out.one_episode + out.recurring };
}

// Row P2: recurrenceSupport(results, params, opts) is the population view of ONE element: results is one patientRecurrence answer per patient that has the element, params { min_patients (whole, 1 or more: minimum supporting patients), min_cell (optional, whole, 1 or more) }.
// It gives BOTH numbers PD-25 asks for, side by side and never one for the other: patients (how many patients recur) and rows (readings, diagnoses, repeats and episodes added over the usable patients).
// `usable` = patients with dated rows (once, one_episode, recurring); `recurring_share` = recurring / usable; `repeaters` = patients with rows >= min_repeats whatever their episodes (the naive count: it is shown so it can be told from recurring_patients).
// ok is false (status insufficient_data) when usable < min_patients (too_few_patients) or recurring patients < the minimum cell, never under 5 (small_key_cell). With opts.mask (default true) a class count under 5 shows as '<5' (PD-10); sums and shares that would let a hidden count be worked out are null.
function recurrenceSupport(results, params, opts) {
  if (!Array.isArray(results)) bad('results must be a list');
  const p = isObj(params) ? params : {}, o = isObj(opts) ? opts : {}, mask = o.mask !== false;
  if (!whole(p.min_patients, 1)) bad('params.min_patients must be a whole number, 1 or more');
  if (p.min_cell !== undefined && !whole(p.min_cell, 1)) bad('params.min_cell must be a whole number, 1 or more');
  const MIN = 5, minCell = Math.max(MIN, p.min_cell === undefined ? MIN : p.min_cell);
  for (const r of results) if (!isObj(r) || !CLASSES.includes(r.class) || !['repeats', 'readings', 'diagnoses', 'episodes'].every((k) => whole(r[k], 0))) bad('results must be answers of patientRecurrence');
  const t = tallyRecurrence(results.map((r) => r.class)), reasons = [];
  if (t.usable < p.min_patients) reasons.push('too_few_patients');
  if (t.recurring < minCell) reasons.push('small_key_cell');
  const hidden = mask && CLASSES.some((k) => t[k] > 0 && t[k] < MIN);   // 1 to 4 patients could identify them; an empty class hides nothing
  const hide = (v) => (v < MIN ? '<5' : v);   // every count under 5 shows as <5 (PD-10), an empty class too
  const rows = results.filter((r) => r.class !== 'no_events');
  const rowSum = (k) => rows.reduce((a, r) => a + r[k], 0), minRepeats = Number.isInteger(p.min_repeats) ? p.min_repeats : DEMO.min_repeats;
  const ok = reasons.length === 0;
  return { ok, status: ok ? null : 'insufficient_data', reasons, min_patients: p.min_patients, min_cell: minCell, n: t.n,
    classes: Object.fromEntries(CLASSES.map((k) => [k, mask ? hide(t[k]) : t[k]])),
    usable: hidden ? null : t.usable, recurring_patients: mask ? hide(t.recurring) : t.recurring,
    recurring_share: hidden || t.usable === 0 ? null : t.recurring / t.usable,
    repeaters: hidden ? null : results.filter((r) => r.repeats >= minRepeats).length,
    rows: hidden ? null : { repeats: rowSum('repeats'), readings: rowSum('readings'), diagnoses: rowSum('diagnoses'), episodes: rowSum('episodes') },
    cells: ok ? { ...Object.fromEntries(CLASSES.map((k) => [k, t[k]])) } : null };
}

// Row P3: repeated sequences within a patient. patternRepeats(steps, pattern, params) counts how many times ONE patient has a whole ordered pattern (a list of element names, 1 or more) again and again.
// steps: the ordered steps of that patient as episodeSequence of miner-cascade.js (row O2a) gives them ({ elements, t, t_precision }); the patient id is not taken. An occurrence is the pattern in order, each step strictly after the one before (miner-cascade.js endPositions, so min_gap_days and max_gap_days between the steps of ONE occurrence work as in the cascade miner).
// Occurrences never share a step: the next one must lie entirely after the end of the one before (earliest end first, which gives the largest number of separate occurrences). A, B, A, B is two; A, A, B, B is one (the second B has no new A before it).
// params: min_repeats (whole, 2 or more: occurrences needed to call the patient repeating), min_gap_days and max_gap_days (optional, whole, 0 or more; max not below min).
// Class (first hit wins): no_steps (no steps), no_match (the pattern never occurs), once (one occurrence), repeated (min_repeats or more; with min_repeats above 2 a patient with 2 occurrences is once-or-more but not repeated, shown as `few`).
// sequenceRepeatSupport(results, params, opts) is the population view: params { min_patients (whole, 1 or more), min_cell (optional, never under 5) }; patients (with the pattern, repeating) and occurrences added are shown side by side, never one for the other (CS3). Same small-cell rule and mask as recurrenceSupport (PD-10).
const REPEAT_CLASSES = Object.freeze(['no_steps', 'no_match', 'once', 'few', 'repeated']);
function patternRepeats(steps, pattern, params) {
  const C = require('./miner-cascade'), p = isObj(params) ? params : {};
  if (!whole(p.min_repeats, 2)) bad('min_repeats must be a whole number, 2 or more');
  const extra = Object.keys(p).find((k) => !['min_repeats', 'min_gap_days', 'max_gap_days'].includes(k));
  if (extra) bad(`${extra} is not read by the repeated-sequence miner`);
  if (!Array.isArray(steps)) bad('steps must be a list');
  const gaps = { ...(p.min_gap_days === undefined ? {} : { min_gap_days: p.min_gap_days }), ...(p.max_gap_days === undefined ? {} : { max_gap_days: p.max_gap_days }) };
  let from = 0, n = 0;
  while (from < steps.length) {
    const ends = C.endPositions(steps.slice(from), pattern, gaps);
    if (!ends.length) break;
    n += 1; from += ends[0] + 1;
  }
  if (!steps.length) { C.endPositions([], pattern, gaps); return { occurrences: 0, class: 'no_steps' }; }
  return { occurrences: n, class: n === 0 ? 'no_match' : n === 1 ? 'once' : n >= p.min_repeats ? 'repeated' : 'few' };
}

function sequenceRepeatSupport(results, params, opts) {
  if (!Array.isArray(results)) bad('results must be a list');
  const p = isObj(params) ? params : {}, mask = !(isObj(opts) && opts.mask === false);
  if (!whole(p.min_patients, 1)) bad('params.min_patients must be a whole number, 1 or more');
  if (p.min_cell !== undefined && !whole(p.min_cell, 1)) bad('params.min_cell must be a whole number, 1 or more');
  for (const r of results) if (!isObj(r) || !REPEAT_CLASSES.includes(r.class) || !whole(r.occurrences, 0)) bad('results must be answers of patternRepeats');
  const MIN = 5, minCell = Math.max(MIN, p.min_cell === undefined ? MIN : p.min_cell), t = Object.fromEntries(REPEAT_CLASSES.map((k) => [k, results.filter((r) => r.class === k).length]));
  const withPattern = t.once + t.few + t.repeated, repeating = t.few + t.repeated, reasons = [];
  if (withPattern < p.min_patients) reasons.push('too_few_patients');
  if (t.repeated < minCell) reasons.push('small_key_cell');
  const hidden = mask && REPEAT_CLASSES.some((k) => t[k] > 0 && t[k] < MIN), hide = (v) => (v < MIN ? '<5' : v), ok = reasons.length === 0;
  const occ = results.map((r) => r.occurrences);
  return { ok, status: ok ? null : 'insufficient_data', reasons, min_patients: p.min_patients, min_cell: minCell, n: results.length,
    classes: Object.fromEntries(REPEAT_CLASSES.map((k) => [k, mask ? hide(t[k]) : t[k]])),
    with_pattern: hidden ? null : withPattern, repeated_patients: mask ? hide(t.repeated) : t.repeated,
    repeated_share: hidden || withPattern === 0 ? null : t.repeated / withPattern,
    occurrences: hidden ? null : occ.reduce((a, b) => a + b, 0), max_occurrences: hidden ? null : Math.max(0, ...occ),
    cells: ok ? Object.fromEntries(REPEAT_CLASSES.map((k) => [k, t[k]])) : null, repeating_patients: hidden ? null : repeating };
}

module.exports = { CLASSES, REPEAT_CLASSES, DEMO, readParams, patientRecurrence, tallyRecurrence, recurrenceSupport, patternRepeats, sequenceRepeatSupport };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  const ev = (t, resource = 'Observation', precision = 'day') => ({ patient: 'p', code: 'bp', resource, t, t_precision: precision });
  const P = { min_repeats: 2, min_episodes: 2 };
  const ten = Array.from({ length: 10 }, () => ev('2020-03-05'));
  let r = patientRecurrence(ten, P);
  assert.deepStrictEqual([r.class, r.repeats, r.readings, r.diagnoses, r.episodes], ['one_episode', 10, 10, 0, 1]);   // ten readings in a day are one episode
  r = patientRecurrence([ev('2020-03-05'), ev('2020-03-06'), ev('2020-06-01')], P);
  assert.deepStrictEqual([r.class, r.episodes, r.gap_days], ['recurring', 3, 1]);   // readings a day apart are not closer than the gap of 1: three episodes
  r = patientRecurrence([ev('2020-03-05', 'Condition'), ev('2020-03-20', 'Condition')], P);
  assert.deepStrictEqual([r.class, r.diagnoses, r.readings, r.episodes, r.gap_days], ['one_episode', 2, 0, 1, 30]);
  r = patientRecurrence([ev('2020-03-05', 'Condition'), ev('2020-07-20', 'Condition')], P);
  assert.deepStrictEqual([r.class, r.episodes], ['recurring', 2]);
  assert.strictEqual(patientRecurrence([ev('2020-03-05')], P).class, 'once');
  assert.strictEqual(patientRecurrence([], P).class, 'no_events');
  r = patientRecurrence([ev(null, 'Observation', null), ev('2020', 'Observation', 'year')], P);
  assert.ok(['one_episode', 'once', 'no_time'].includes(r.class)); assert.strictEqual(r.undated, 1);
  assert.strictEqual(patientRecurrence([{ ...ev(null), t: null, t_precision: null }, { ...ev(null), t: null, t_precision: null }], P).class, 'no_time');
  r = patientRecurrence([ev('2020-01-01'), ev('2020-01-10'), ev('2021-01-01')], { ...P, min_episodes: 3, repeat_window_days: 30 });
  assert.deepStrictEqual([r.episodes, r.class], [2, 'one_episode']);   // the third episode starts outside the window
  assert.throws(() => patientRecurrence(ten, { min_repeats: 1, min_episodes: 2 }), /min_repeats/);
  assert.throws(() => patientRecurrence(ten, { ...P, window: 3 }), /not read/);
  assert.throws(() => patientRecurrence([ev('2020-01-01'), { ...ev('2020-01-02'), patient: 'q' }], P), /one patient/);
  assert.deepStrictEqual(tallyRecurrence(['once', 'recurring', 'recurring', 'no_time']), { no_events: 0, no_time: 1, once: 1, one_episode: 0, recurring: 2, n: 4, usable: 3 });
  assert.throws(() => tallyRecurrence(['x']), /unknown class/);
  const st = (...xs) => xs.map(([e, t]) => ({ elements: [e], t, t_precision: 'day' })), RP = { min_repeats: 2 };
  assert.deepStrictEqual(patternRepeats(st(['A', '2020-01-01'], ['B', '2020-01-05'], ['A', '2020-03-01'], ['B', '2020-03-05']), ['A', 'B'], RP), { occurrences: 2, class: 'repeated' });
  assert.strictEqual(patternRepeats(st(['A', '2020-01-01'], ['A', '2020-01-05'], ['B', '2020-03-01'], ['B', '2020-03-05']), ['A', 'B'], RP).occurrences, 1);   // A, A, B, B is one
  assert.strictEqual(patternRepeats(st(['A', '2020-01-01'], ['B', '2020-04-10'], ['A', '2020-07-01'], ['B', '2020-07-10']), ['A', 'B'], { ...RP, max_gap_days: 30 }).occurrences, 1);
  assert.strictEqual(patternRepeats([{ elements: ['A', 'B'], t: '2020-01-01', t_precision: 'day' }], ['A', 'B'], RP).class, 'no_match');   // same time is not before
  assert.strictEqual(patternRepeats([], ['A'], RP).class, 'no_steps');
  console.log('miner-recur.js self-test ok');
}
