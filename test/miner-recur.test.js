// Row P1 tests: the recurrence miner, pure. Readings, episodes, diagnoses and repeats are counted separately; ten readings in one day are one episode, not a recurrence.
// Run: node --test test/miner-recur.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { patientRecurrence, tallyRecurrence, readParams, CLASSES, DEMO } = require('../miner-recur');
const ev = (t, resource = 'Observation', precision = 'day', over = {}) => ({ patient: 'p', code: 'x', resource, t, t_precision: t ? precision : null, ...over });
const P = { ...DEMO };

test('settings: demo minimums are 2 and 2; typos, small numbers and a bad gap or window are refused', () => {
  assert.deepStrictEqual(DEMO, { min_repeats: 2, min_episodes: 2 });
  assert.deepStrictEqual(readParams({ ...P, episode_gap_days: 7, repeat_window_days: 90 }), { ...P, episode_gap_days: 7, repeat_window_days: 90 });
  for (const [bad, re] of [[{ min_episodes: 2 }, /min_repeats/], [{ ...P, min_episodes: 1 }, /min_episodes/], [{ ...P, episode_gap_days: 0 }, /episode_gap_days/], [{ ...P, repeat_window_days: 1.5 }, /repeat_window_days/], [{ ...P, tolerance: 1 }, /not read by the recurrence miner/]]) assert.throws(() => readParams(bad), re);
  assert.throws(() => readParams(null), /object/);
});

test('ten readings in one day: 10 repeats, 10 readings, 1 episode, class one_episode (never recurring)', () => {
  const r = patientRecurrence(Array.from({ length: 10 }, () => ev('2020-03-05')), P);
  assert.deepStrictEqual([r.class, r.repeats, r.readings, r.diagnoses, r.episodes, r.gap_days], ['one_episode', 10, 10, 0, 1, 1]);
});

test('the same readings over distinct days are separate episodes and recur; diagnoses use the 30 day demo gap and are counted apart from readings', () => {
  let r = patientRecurrence([ev('2020-03-05'), ev('2020-03-06'), ev('2020-06-01')], P);
  assert.deepStrictEqual([r.class, r.episodes, r.readings], ['recurring', 3, 3]);
  r = patientRecurrence([ev('2020-03-05', 'Condition'), ev('2020-03-20', 'Condition')], P);
  assert.deepStrictEqual([r.class, r.diagnoses, r.readings, r.episodes, r.gap_days], ['one_episode', 2, 0, 1, 30]);
  r = patientRecurrence([ev('2020-03-05', 'Condition'), ev('2020-07-20', 'Condition')], P);
  assert.deepStrictEqual([r.class, r.episodes], ['recurring', 2]);
  r = patientRecurrence([ev('2020-03-05', 'Condition'), ev('2020-03-20', 'Condition')], { ...P, episode_gap_days: 7 });
  assert.deepStrictEqual([r.class, r.episodes, r.gap_days], ['recurring', 2, 7]);   // a given gap replaces the demo gap
});

test('once, no events, no time; min_repeats and min_episodes are separate rules', () => {
  assert.strictEqual(patientRecurrence([ev('2020-03-05')], P).class, 'once');
  assert.strictEqual(patientRecurrence([], P).class, 'no_events');
  assert.strictEqual(patientRecurrence([ev(null), ev(null)], P).class, 'no_time');
  const three = [ev('2020-01-01'), ev('2020-02-01'), ev('2020-03-01')];
  assert.strictEqual(patientRecurrence(three, { ...P, min_repeats: 4 }).class, 'once');
  assert.strictEqual(patientRecurrence(three, { ...P, min_episodes: 4 }).class, 'one_episode');
});

test('an undated row is counted as a repeat and as undated, never as an episode; a year-only row is its own episode', () => {
  const r = patientRecurrence([ev('2020-03-05'), ev(null)], P);
  assert.deepStrictEqual([r.repeats, r.undated, r.episodes, r.class], [2, 1, 1, 'one_episode']);
  assert.strictEqual(patientRecurrence([ev('2020-03-05'), ev('2020', 'Observation', 'year')], P).episodes, 2);
});

test('repeat window: only episodes that start within the window of the first episode are counted', () => {
  const r = patientRecurrence([ev('2020-01-01'), ev('2020-01-10'), ev('2021-01-01')], { ...P, min_episodes: 3, repeat_window_days: 30 });
  assert.deepStrictEqual([r.episodes, r.class], [2, 'one_episode']);
  assert.strictEqual(patientRecurrence([ev('2020-01-01'), ev('2020-01-10'), ev('2021-01-01')], { ...P, min_episodes: 3 }).class, 'recurring');
});

test('events must be one patient and one code; the order of the rows does not change the answer', () => {
  assert.throws(() => patientRecurrence([ev('2020-01-01'), ev('2020-01-05', 'Observation', 'day', { patient: 'q' })], P), /one patient/);
  assert.throws(() => patientRecurrence([ev('2020-01-01'), ev('2020-01-05', 'Observation', 'day', { code: 'y' })], P), /one patient and one code/);
  const rows = [ev('2020-05-01'), ev('2020-01-01'), ev('2020-03-01')];
  assert.deepStrictEqual(patientRecurrence(rows, P), patientRecurrence([...rows].reverse(), P));
});

test('tally: every class, n and usable; an unknown class is refused', () => {
  assert.deepStrictEqual(CLASSES, ['no_events', 'no_time', 'once', 'one_episode', 'recurring']);
  assert.deepStrictEqual(tallyRecurrence(['once', 'recurring', 'recurring', 'no_time', 'one_episode']), { no_events: 0, no_time: 1, once: 1, one_episode: 1, recurring: 2, n: 5, usable: 4 });
  assert.throws(() => tallyRecurrence(['maybe']), /unknown class/); assert.throws(() => tallyRecurrence('x'), /list/);
});

test('the module is pure: no database, no file, no patient data in its source', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'miner-recur.js'), 'utf8');
  assert.ok(!/require\('(pg|fs|http|child_process)'\)|\.query\(|localStorage/.test(src));
});
