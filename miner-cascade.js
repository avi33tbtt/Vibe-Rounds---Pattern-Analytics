// VibeRounds Pattern Analytics: cascade miner, part 1a (row O2a, plan CS2, CS3, PD-25). Pure: no database, no patient data.
// episodeSequence(events, params) turns the events of ONE patient into the ordered steps a sequence miner works on.
// events: list of { element, resource, t, t_precision } (element = the text that names one contextual element, e.g. 'system|code'; resource = FHIR type such as Observation or Condition; t as cce-time.js gives it).
// params (optional): episode_gap = { Observation: 1, Condition: 30, ... } whole days, 1 or more, overriding the demo gaps of cascade-time.js (EPISODE_GAP); default_gap for a type not listed (else DEFAULT_GAP).
// 1. Events of the same element form episodes (cascade-time.js groupEpisodes, PD-25): ten blood pressure readings in a day are one episode. Readings, episodes and steps are counted apart.
// 2. An episode whose start has month or year precision cannot be put in day order: it is left out of the steps and COUNTED (coarse_episodes, coarse_events). An event with no usable time is left out and COUNTED (undated_events). Nothing is dropped without a count.
// 3. The dated episodes are ordered by start (compare of cce-time.js). Episodes that start at the same time share ONE step: a step is a set of elements, never ordered inside (same time is not "before"). Elements in a step are sorted by name.
// Returns { steps: [{ elements, t, t_precision, n_episodes, n_events }], n_events, n_episodes, undated_events, coarse_episodes, coarse_events }. n_events = all events given; the steps, undated and coarse add up to it.
// No patient id is taken or returned. The steps describe order of recording in this dataset: an association in time, never a cause (PD-9).
// Self-test: node miner-cascade.js --selftest
'use strict';

const CT = require('./cascade-time');
const { compare, parseTime } = require('./cce-time');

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

module.exports = { episodeSequence };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  const E = (element, t, resource = 'Observation', t_precision = 'day') => ({ element, resource, t, t_precision: t === null ? null : t_precision });
  const r = episodeSequence([E('b', '2020-03-05'), E('a', '2020-03-01'), E('c', '2020-03-05'), E('a', '2020-03-01'), E('d', null), E('m', '2020-03', 'Observation', 'month')]);
  assert.deepStrictEqual(r.steps.map((s) => s.elements), [['a'], ['b', 'c']]);   // b and c share a day: one step, a set
  assert.deepStrictEqual([r.n_events, r.n_episodes, r.undated_events, r.coarse_episodes, r.coarse_events], [6, 4, 1, 1, 1]);
  assert.strictEqual(r.steps[0].n_events, 2);   // two readings of a on one day: one episode
  assert.throws(() => episodeSequence([{ element: '' }]), /element/);
  console.log('miner-cascade self-test ok');
}
