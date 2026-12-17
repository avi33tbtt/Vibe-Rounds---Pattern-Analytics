// VibeRounds Pattern Analytics: cascade time rules (row M4, plan CS2, PD-24, PD-25). Pure functions, no database.
// Events are { patient, code, t, t_precision, encounter_id? } as made by cce-time.js. Order and day counts come from cce-time.js only.
// - Windows: same encounter, same day, 7, 30, 90, 180, 365 days, custom, lifetime. Order is never read as cause.
// - Episodes (PD-25): same patient and code, events closer than the episode gap form one episode.
// - Outcome of a patient with A for a later B (PD-24): six outcomes, never merged.
// Self-test: node cascade-time.js --selftest
'use strict';
const { compare, diffDays } = require('./cce-time');

const WINDOWS = Object.freeze({ same_encounter: 'encounter', same_day: 0, d7: 7, d30: 30, d90: 90, d180: 180, d365: 365, lifetime: Infinity });
const OUTCOMES = Object.freeze(['b_after_in_window', 'b_before_a', 'same_time', 'no_b_follow_up_ok', 'insufficient_follow_up', 'unknown']);
const DIRECTIONS = Object.freeze(['a_first', 'b_first', 'same_time', 'both_ways', 'unknown']);
// Demo gaps in days (PD-25, proposed): Observation 1, Condition 30. Types not listed use DEFAULT_GAP.
const EPISODE_GAP = Object.freeze({ Observation: 1, Condition: 30 });
const DEFAULT_GAP = 1;

// Window spec -> 'encounter' | number of days | Infinity. A name from WINDOWS, or a custom whole number of days (0 or more).
function windowOf(spec) {
  if (typeof spec === 'string' && Object.prototype.hasOwnProperty.call(WINDOWS, spec)) return WINDOWS[spec];
  if (Number.isInteger(spec) && spec >= 0) return spec;
  throw new Error(`unknown window: ${String(spec)}`);
}

const dated = (e) => !!(e && e.t && compare(e, e) !== 'unknown');
const order = (a, b) => { const c = compare(a, b); return c === 'before' ? -1 : c === 'after' ? 1 : 0; };

// Group one patient's events of one code into episodes. Returns { episodes, undated }.
// An episode is { patient, code, start, end, n, events } (start and end are the first and last events). Gap is in whole days
// and needs day precision or finer: two events are in one episode when they are closer than the gap (same day counts when the gap is 1).
// Events whose gap cannot be counted (month or year precision) start a new episode; events with no usable time go to `undated`.
function groupEpisodes(events, gapDays) {
  const gap = gapDays === undefined ? DEFAULT_GAP : gapDays;
  if (!Number.isInteger(gap) || gap < 1) throw new Error('episode gap must be a whole number of days, at least 1');
  const undated = events.filter((e) => !dated(e));
  const sorted = events.filter(dated).sort(order);
  const episodes = [];
  for (const e of sorted) {
    const cur = episodes[episodes.length - 1];
    const d = cur ? diffDays(cur.end, e) : null;
    if (cur && cur.patient === e.patient && cur.code === e.code && d !== null && d < gap) { cur.end = e; cur.n += 1; cur.events.push(e); }
    else episodes.push({ patient: e.patient, code: e.code, start: e, end: e, n: 1, events: [e] });
  }
  return { episodes, undated };
}

// Direction of A and B for one patient (lists of events). 'a_first' | 'b_first' | 'same_time' | 'both_ways' | 'unknown'.
// both_ways: A then B and B then A both occur in the time-ordered run of A and B. 'same_time': every A and B falls at the same time.
// 'unknown': an A or B has no usable time, or two events overlap at a coarser precision so their order cannot be told.
function direction(aEvents, bEvents) {
  if (!aEvents.length || !bEvents.length || ![...aEvents, ...bEvents].every(dated)) return 'unknown';
  let ab = false, ba = false, same = 0, pairs = 0;
  for (const a of aEvents) for (const b of bEvents) {
    pairs += 1;
    const c = compare(a, b);
    if (c === 'indeterminate' || c === 'unknown') return 'unknown';
    if (c === 'before') ab = true; else if (c === 'after') ba = true; else same += 1;
  }
  if (same === pairs) return 'same_time';
  if (ab && ba) {
    // alternation needs a real A -> B and a real B -> A in the merged run; any such pair of pairs is enough for "both ways"
    return 'both_ways';
  }
  return ab ? 'a_first' : ba ? 'b_first' : 'same_time';
}

// Sequence step check: events in the given step order, each strictly before the next and at most maxGapDays apart (when given).
function sequenceHolds(steps, maxGapDays) {
  for (let i = 1; i < steps.length; i++) {
    if (!dated(steps[i - 1]) || !dated(steps[i]) || compare(steps[i - 1], steps[i]) !== 'before') return false;
    if (maxGapDays !== undefined && maxGapDays !== null) { const d = diffDays(steps[i - 1], steps[i]); if (d === null || d > maxGapDays) return false; }
  }
  return true;
}

// Outcome (PD-24) of one patient who has A, for a later B. a = the A event used (the patient's first A), bEvents = the patient's B events,
// windowSpec as in windowOf, lastDated = the patient's last dated element (or null). Order of checks, first match wins:
//  unknown (A has no usable time, or B has no usable time and nothing else decides) < b_after_in_window < same_time < b_before_a < no B.
// With no B in the window: no_b_follow_up_ok when follow-up from A reaches the window, else insufficient_follow_up.
// Lifetime and same-encounter windows count follow-up as long enough. A B after A but beyond the window is "no B in the window".
function outcome(a, bEvents, windowSpec, lastDated) {
  const w = windowOf(windowSpec);
  if (!dated(a)) return 'unknown';
  let inWin = false, same = false, before = false, unclear = false, undatedB = false;
  for (const b of bEvents || []) {
    if (!dated(b)) { undatedB = true; continue; }
    const c = compare(a, b);
    if (c === 'unknown' || c === 'indeterminate') { unclear = true; continue; }
    if (c === 'simultaneous') { same = true; continue; }
    if (c === 'after') { before = true; continue; }          // a is after b: B before A
    if (w === 'encounter') { if (a.encounter_id && a.encounter_id === b.encounter_id) inWin = true; }
    else { const d = diffDays(a, b); if (d === null) unclear = true; else if (d <= w) inWin = true; }
  }
  if (inWin) return 'b_after_in_window';
  if (same) return 'same_time';
  if (before) return 'b_before_a';
  if (unclear || undatedB) return 'unknown';
  if (w === 'encounter' || w === Infinity) return 'no_b_follow_up_ok';
  const reach = [lastDated, ...(bEvents || [])].filter(dated).reduce((m, e) => (m === null || order(m, e) < 0 ? e : m), null);
  const d = reach ? diffDays(a, reach) : null;
  return d !== null && d >= w ? 'no_b_follow_up_ok' : 'insufficient_follow_up';
}

module.exports = { WINDOWS, OUTCOMES, DIRECTIONS, EPISODE_GAP, DEFAULT_GAP, windowOf, groupEpisodes, direction, sequenceHolds, outcome };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  const D = (t, extra) => ({ patient: 'p', code: 'x', t, t_precision: t.length > 10 ? 'instant' : t.length === 7 ? 'month' : 'day', ...extra });
  // windows
  assert.strictEqual(windowOf('d30'), 30); assert.strictEqual(windowOf(45), 45); assert.strictEqual(windowOf('lifetime'), Infinity); assert.strictEqual(windowOf('same_day'), 0);
  assert.throws(() => windowOf('d31')); assert.throws(() => windowOf(-1)); assert.throws(() => windowOf(1.5));
  // episodes: ten readings in one day are one episode (gap 1); a day later is a new one; gap 30 joins them
  const bp = Array.from({ length: 10 }, (_, i) => D(`2020-03-05T${String(8 + i).padStart(2, '0')}:00:00Z`));
  let g = groupEpisodes([...bp, D('2020-03-06'), D('2020-04-20'), D('2020')], EPISODE_GAP.Observation);
  assert.deepStrictEqual(g.episodes.map((e) => e.n).sort((x, y) => y - x), [10, 1, 1, 1]); assert.strictEqual(g.undated.length, 0);   // the year-only event overlaps everything, so it stays its own episode
  g = groupEpisodes([D('2020-03-05'), D('2020-03-06'), D('2020-03-30'), D('2020-05-01')], EPISODE_GAP.Condition);
  assert.deepStrictEqual(g.episodes.map((e) => e.n), [3, 1]);   // 03-05, 03-06, 03-30 are each < 30 days from the one before
  g = groupEpisodes([D('2020-03-05'), { patient: 'p', code: 'x', t: null, t_precision: null }]);
  assert.strictEqual(g.episodes.length, 1); assert.strictEqual(g.undated.length, 1);
  assert.strictEqual(groupEpisodes([D('2020-03-05', { patient: 'q' }), D('2020-03-05')]).episodes.length, 2);   // different patients
  assert.throws(() => groupEpisodes([], 0));
  // direction
  assert.strictEqual(direction([D('2020-01-01')], [D('2020-02-01')]), 'a_first');
  assert.strictEqual(direction([D('2020-03-01')], [D('2020-02-01')]), 'b_first');
  assert.strictEqual(direction([D('2020-02-01')], [D('2020-02-01')]), 'same_time');
  assert.strictEqual(direction([D('2020-01-01'), D('2020-03-01')], [D('2020-02-01')]), 'both_ways');
  assert.strictEqual(direction([D('2020-02')], [D('2020-02-10')]), 'unknown');   // month against day overlaps
  assert.strictEqual(direction([D('2020-02-01')], []), 'unknown');
  // sequences
  assert.ok(sequenceHolds([D('2020-01-01'), D('2020-01-10'), D('2020-01-20')], 10));
  assert.ok(!sequenceHolds([D('2020-01-01'), D('2020-01-10'), D('2020-01-25')], 10));
  assert.ok(!sequenceHolds([D('2020-01-01'), D('2020-01-01')]));   // same day is not "before"
  // the six outcomes (window 30 days from 2020-03-01; 2020-03-31 is day 30, 2020-04-01 is day 31)
  const A = D('2020-03-01'), O = (b, last, w = 30) => outcome(A, b, w, last);
  assert.strictEqual(O([D('2020-03-31')], null), 'b_after_in_window');
  assert.strictEqual(O([D('2020-04-01')], D('2020-05-01')), 'no_b_follow_up_ok');   // B after, but beyond the window
  assert.strictEqual(O([D('2020-02-01')], D('2020-03-10')), 'b_before_a');
  assert.strictEqual(O([D('2020-03-01T10:00:00Z')], null), 'same_time');
  assert.strictEqual(O([], D('2020-03-31')), 'no_b_follow_up_ok');   // follow-up is exactly the window
  assert.strictEqual(O([], D('2020-03-30')), 'insufficient_follow_up');
  assert.strictEqual(O([], null), 'insufficient_follow_up');
  assert.strictEqual(O([{ patient: 'p', code: 'b', t: null, t_precision: null }], D('2021-01-01')), 'unknown');
  assert.strictEqual(O([D('2020-03')], D('2021-01-01')), 'unknown');   // month overlaps A's day
  assert.strictEqual(outcome({ t: null, t_precision: null }, [D('2020-03-05')], 30, null), 'unknown');
  assert.strictEqual(O([D('2020-02-01'), D('2020-03-10')], null), 'b_after_in_window');   // a later B in the window wins over an earlier one
  assert.strictEqual(outcome(A, [], 'lifetime', null), 'no_b_follow_up_ok');
  assert.strictEqual(outcome(A, [D('2020-03-05')], 'same_day', D('2020-03-05')), 'no_b_follow_up_ok');   // B is 4 days later, outside a same-day window; follow-up reaches it
  // same encounter
  const E1 = D('2020-03-01', { encounter_id: 'e1' });
  assert.strictEqual(outcome(E1, [D('2020-03-02', { encounter_id: 'e1' })], 'same_encounter', null), 'b_after_in_window');
  assert.strictEqual(outcome(E1, [D('2020-03-02', { encounter_id: 'e2' })], 'same_encounter', null), 'no_b_follow_up_ok');
  OUTCOMES.forEach((o) => assert.strictEqual(typeof o, 'string'));
  console.log('cascade-time.js selftest: ok');
}
