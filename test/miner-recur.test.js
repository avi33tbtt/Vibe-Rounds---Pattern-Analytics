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

// ---- Row P2: population recurrence support, planted (readings differ from episodes) ----
const fs = require('fs'), path = require('path');
const { recurrenceSupport } = require('../miner-recur');
const FX = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'recurrence-planted.json'), 'utf8'));
const results = (code) => Object.entries(FX.patients).filter(([, v]) => v[code]).map(([pid, v]) => patientRecurrence(v[code].map((e) => ({ patient: pid, code, ...e })), P));
const SP = { min_patients: 10 };

test('P2 planted blood pressure: 15 patients have 2 or more reading rows but only 6 recur; readings 105, episodes 31 (not the same number)', () => {
  const X = FX.expected.bp, r = recurrenceSupport(results('bp'), SP, { mask: false });
  assert.deepStrictEqual(r.classes, X.classes);
  assert.deepStrictEqual([r.n, r.usable, r.recurring_patients, r.repeaters], [X.with_element, 19, 6, X.patients_with_two_or_more_readings]);
  assert.deepStrictEqual(r.rows, { repeats: X.repeats, readings: X.readings, diagnoses: 0, episodes: X.episodes });
  assert.ok(r.rows.readings !== r.rows.episodes);
  assert.strictEqual(Math.round(r.recurring_share * 1000), Math.round(6 / 19 * 1000));
  assert.deepStrictEqual([r.ok, r.status, r.reasons], [true, null, []]);
});

test('P2 planted asthma (Condition, gap 30): three records 10 days apart are ONE episode; two records far apart are two; diagnoses 27, episodes 17', () => {
  const X = FX.expected.asthma, r = recurrenceSupport(results('asthma'), SP);
  assert.deepStrictEqual(r.classes, { no_events: '<5', no_time: '<5', once: '<5', one_episode: 5, recurring: 6 });   // an empty class shows <5 like every count under 5
  assert.deepStrictEqual([r.n, r.usable, r.recurring_patients, r.repeaters, r.ok], [X.with_element, 11, 6, 11, true]);
  assert.deepStrictEqual(r.rows, { repeats: X.repeats, readings: 0, diagnoses: X.diagnoses, episodes: X.episodes });
});

test('P2 masking: the one undated patient is a count of 1, so the masked blood pressure view hides what would let it be worked out', () => {
  const r = recurrenceSupport(results('bp'), SP);
  assert.deepStrictEqual([r.classes.no_time, r.classes.once, r.classes.one_episode, r.classes.recurring], ['<5', 5, 8, 6]);
  assert.deepStrictEqual([r.usable, r.recurring_share, r.repeaters, r.rows], [null, null, null, null]);
  assert.strictEqual(r.recurring_patients, 6);
  assert.ok(!JSON.stringify(r).includes('pr0'), 'no patient number in the answer');
});

test('P2 rules: too few usable patients and a small key cell give insufficient_data; the settings are checked; bad answers are refused', () => {
  let r = recurrenceSupport(results('bp'), { min_patients: 50 }, { mask: false });
  assert.deepStrictEqual([r.ok, r.status, r.reasons, r.cells], [false, 'insufficient_data', ['too_few_patients'], null]);
  r = recurrenceSupport(results('asthma').slice(0, 7), { min_patients: 3 }, { mask: false });   // 5 one_episode + 2 recurring
  assert.deepStrictEqual([r.ok, r.reasons], [false, ['small_key_cell']]);
  r = recurrenceSupport(results('asthma'), { min_patients: 3, min_cell: 7 }, { mask: false });
  assert.deepStrictEqual(r.reasons, ['small_key_cell']);   // 6 recurring is under the chosen minimum cell of 7
  assert.throws(() => recurrenceSupport([], {}), /min_patients/); assert.throws(() => recurrenceSupport([], { min_patients: 1, min_cell: 0 }), /min_cell/);
  assert.throws(() => recurrenceSupport([{ class: 'maybe' }], SP), /patientRecurrence/); assert.throws(() => recurrenceSupport('x', SP), /list/);
  assert.deepStrictEqual(recurrenceSupport([], SP, { mask: false }).reasons, ['too_few_patients', 'small_key_cell']);
});

// ---- Row P3: repeated sequences within a patient, planted through the real episodeSequence (row O2a) ----
const { patternRepeats, sequenceRepeatSupport, REPEAT_CLASSES } = require('../miner-recur');
const { episodeSequence } = require('../miner-cascade');
const day0 = Date.UTC(2019, 0, 1), dayText = (n) => new Date(day0 + n * 86400000).toISOString().slice(0, 10);
const E = (element, n) => ({ element, resource: 'Condition', t: dayText(n), t_precision: 'day' });
const stepsOf = (events) => episodeSequence(events, {}).steps;
const PAT = ['S|exac', 'S|ster'], RP = { min_repeats: 2 };
const PLANTED = [];
for (let i = 0; i < 6; i++) PLANTED.push([0, 200, 400].flatMap((c) => [E('S|exac', c + i), E('S|ster', c + 20 + i)]));          // the pair three times: 3 occurrences
for (let i = 0; i < 5; i++) PLANTED.push([E('S|exac', i), E('S|ster', 20 + i)]);                                                    // once
for (let i = 0; i < 5; i++) PLANTED.push([E('S|exac', i), E('S|exac', 100 + i), E('S|exac', 200 + i), E('S|ster', 300 + i)]);       // A A A B: one
for (let i = 0; i < 5; i++) PLANTED.push([E('S|ster', i), E('S|exac', 40 + i)]);                                                    // B then A: no match
const planted = () => PLANTED.map((ev) => patternRepeats(stepsOf(ev), PAT, RP));

test('P3 occurrences: A,B,A,B is two; A,A,B,B is one; a gap rule applies inside one occurrence; same time is not before; no steps', () => {
  const st = (...xs) => xs.map(([e, n]) => ({ elements: [e], t: dayText(n), t_precision: 'day' }));
  assert.deepStrictEqual(patternRepeats(st(['A', 0], ['B', 4], ['A', 60], ['B', 64]), ['A', 'B'], RP), { occurrences: 2, class: 'repeated' });
  assert.strictEqual(patternRepeats(st(['A', 0], ['A', 4], ['B', 60], ['B', 64]), ['A', 'B'], RP).occurrences, 1);
  assert.strictEqual(patternRepeats(st(['A', 0], ['B', 100], ['A', 200], ['B', 210]), ['A', 'B'], { ...RP, max_gap_days: 30 }).occurrences, 1);
  assert.strictEqual(patternRepeats(st(['A', 0], ['B', 5], ['A', 60], ['B', 62]), ['A', 'B'], { ...RP, min_gap_days: 3 }).occurrences, 1);
  assert.strictEqual(patternRepeats([{ elements: ['A', 'B'], t: dayText(0), t_precision: 'day' }], ['A', 'B'], RP).class, 'no_match');
  assert.strictEqual(patternRepeats(st(['A', 0], ['A', 9]), ['A'], RP).occurrences, 2);   // a one-step pattern repeats too
  assert.deepStrictEqual(patternRepeats([], PAT, RP), { occurrences: 0, class: 'no_steps' });
  assert.strictEqual(patternRepeats(st(['A', 0], ['B', 3], ['A', 60], ['B', 63]), ['A', 'B'], { min_repeats: 3 }).class, 'few');
});

test('P3 settings: min_repeats 2 or more, typos and bad gaps refused', () => {
  const s = [{ elements: ['A'], t: dayText(0), t_precision: 'day' }];
  assert.throws(() => patternRepeats(s, ['A'], { min_repeats: 1 }), /min_repeats/); assert.throws(() => patternRepeats(s, ['A'], {}), /min_repeats/);
  assert.throws(() => patternRepeats(s, ['A'], { ...RP, window: 3 }), /not read by the repeated-sequence miner/);
  assert.throws(() => patternRepeats(s, ['A'], { ...RP, max_gap_days: 5, min_gap_days: 9 }), /max_gap_days/); assert.throws(() => patternRepeats('x', ['A'], RP), /list/);
  assert.throws(() => patternRepeats(s, [], RP), /pattern/);
});

test('P3 planted: 6 patients repeat the exacerbation then steroid pair 3 times, 5 have it once, 5 have A A A B (one), 5 have it in the wrong order', () => {
  const r = planted(), r0 = r.slice(0, 6), rest = r.slice(6);
  assert.ok(r0.every((x) => x.occurrences === 3 && x.class === 'repeated'));
  assert.deepStrictEqual([r.slice(6, 11), r.slice(11, 16)].map((g) => g.every((x) => x.occurrences === 1 && x.class === 'once')), [true, true]);
  assert.ok(r.slice(16).every((x) => x.occurrences === 0 && x.class === 'no_match')); assert.strictEqual(rest.length, 15);
  const s = sequenceRepeatSupport(r, { min_patients: 10 }, { mask: false });
  assert.deepStrictEqual(s.classes, { no_steps: 0, no_match: 5, once: 10, few: 0, repeated: 6 });
  assert.deepStrictEqual([s.n, s.with_pattern, s.repeated_patients, s.occurrences, s.max_occurrences, s.ok], [21, 16, 6, 28, 3, true]);   // 16 patients have the pattern, only 6 repeat it; 28 occurrences
  assert.strictEqual(Math.round(s.repeated_share * 1000), Math.round(6 / 16 * 1000));
});

test('P3 masked view and rules: a class of 1 to 4 patients hides what could be worked out; no patient data in the answer; too few patients or a small key cell is insufficient_data', () => {
  const r = planted(), few = r.filter((x, i) => i < 8 || i >= 16);   // 6 repeated, 2 once, 5 no_match
  const m = sequenceRepeatSupport(few, { min_patients: 3 });
  assert.deepStrictEqual([m.classes.once, m.with_pattern, m.occurrences, m.repeated_share, m.repeated_patients], ['<5', null, null, null, 6]);
  assert.ok(!/pr\d|S\|exac/.test(JSON.stringify(m)));
  assert.deepStrictEqual(sequenceRepeatSupport(r, { min_patients: 50 }, { mask: false }).reasons, ['too_few_patients']);
  assert.deepStrictEqual(sequenceRepeatSupport(r.slice(0, 3), { min_patients: 1 }, { mask: false }).reasons, ['small_key_cell']);
  assert.deepStrictEqual(sequenceRepeatSupport(r, { min_patients: 1, min_cell: 7 }, { mask: false }).reasons, ['small_key_cell']);
  assert.throws(() => sequenceRepeatSupport([], {}), /min_patients/); assert.throws(() => sequenceRepeatSupport([{ class: 'x', occurrences: 1 }], { min_patients: 1 }), /patternRepeats/);
  assert.deepStrictEqual(REPEAT_CLASSES, ['no_steps', 'no_match', 'once', 'few', 'repeated']);
});
