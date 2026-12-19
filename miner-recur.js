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

module.exports = { CLASSES, DEMO, readParams, patientRecurrence, tallyRecurrence };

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
  console.log('miner-recur.js self-test ok');
}
