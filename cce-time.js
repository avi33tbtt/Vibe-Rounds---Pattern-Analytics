// VibeRounds Pattern Analytics: time rules for Contextual Clinical Elements (row B4, PD-12, plan 5.1). Pure functions, no database.
// - PRIMARY holds, per resource type, which FHIR field is the primary time and its kind. Edit it here only (owner-reviewable).
// - A kind is never substituted: if the primary field is missing, t is null and the reason says so. Another kind is read only when asked for by name.
// - Precision is kept: year, month, day, instant. `t` is the start of the period the value covers, as an ISO string in UTC
//   ('2020-01-01' for 2020, '2020-03-01' for 2020-03, '2020-03-05' for a day, '2020-03-05T10:30:00.000Z' for an instant).
//   A day taken from an instant is its UTC date; an offset near midnight can move the event one day.
// Self-test: node cce-time.js --selftest
'use strict';

const KINDS = ['effective', 'onset', 'recorded', 'encounter'];
const PRECISIONS = ['year', 'month', 'day', 'instant'];

// type -> { primary: kind, kinds: { kind: [field paths, first present wins] } , note }
// A path ending in .start is a Period: its .end sibling becomes t_end.
const PRIMARY = Object.freeze({
  Condition:           { primary: 'onset',     kinds: { onset: ['onsetDateTime', 'onsetPeriod.start'], recorded: ['recordedDate'] }, note: 'onset[x]; recordedDate only when asked for as kind recorded' },
  Observation:         { primary: 'effective', kinds: { effective: ['effectiveDateTime', 'effectiveInstant', 'effectivePeriod.start'], recorded: ['issued', 'meta.lastUpdated'] }, note: 'effective[x]; issued is when the result was released' },
  Procedure:           { primary: 'effective', kinds: { effective: ['performedDateTime', 'performedPeriod.start'], recorded: ['meta.lastUpdated'] }, note: 'performed[x] counts as effective (PD-12)' },
  Immunization:        { primary: 'effective', kinds: { effective: ['occurrenceDateTime'], recorded: ['recorded', 'meta.lastUpdated'] }, note: 'occurrence[x]' },
  MedicationRequest:   { primary: 'recorded',  kinds: { recorded: ['authoredOn'], effective: ['dispenseRequest.validityPeriod.start'] }, note: 'authoredOn is when the order was written, not when the drug was taken: owner to confirm (PD-12)' },
  MedicationStatement: { primary: 'effective', kinds: { effective: ['effectiveDateTime', 'effectivePeriod.start'], recorded: ['dateAsserted', 'meta.lastUpdated'] }, note: 'effective[x]' },
  AllergyIntolerance:  { primary: 'onset',     kinds: { onset: ['onsetDateTime', 'onsetPeriod.start'], recorded: ['recordedDate'] }, note: 'onset[x]; recordedDate only as kind recorded' },
  Encounter:           { primary: 'encounter', kinds: { encounter: ['period.start'] }, note: 'period.start, period.end as t_end' }
});

const get = (o, p) => p.split('.').reduce((v, k) => (v === null || v === undefined ? undefined : v[k]), o);
// Date.UTC reads the years 0 to 99 as 1900 to 1999, so the year is set separately. mo is 0-based; overflow rolls over.
const utc = (y, mo, d, h = 0, mi = 0, s = 0, ms = 0) => { const x = new Date(0); x.setUTCFullYear(y, mo, d); return x.setUTCHours(h, mi, s, ms); };
const daysIn = (y, m) => new Date(utc(y, m, 0)).getUTCDate();   // m is 1..12

// FHIR date / dateTime / instant text -> { t, precision, startMs, endMs } or null. endMs is exclusive.
function parseTime(text) {
  if (typeof text !== 'string') return null;
  const s = text.trim();
  const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|[+-]\d{2}:\d{2})?)?)?)?$/.exec(s);
  if (!m) return null;
  const y = +m[1], mo = m[2] === undefined ? null : +m[2], d = m[3] === undefined ? null : +m[3];
  if (y < 1 || (mo !== null && (mo < 1 || mo > 12)) || (d !== null && (d < 1 || d > daysIn(y, mo)))) return null;
  const ymd = (yy, mm, dd) => `${String(yy).padStart(4, '0')}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
  if (mo === null) return { t: ymd(y, 1, 1), precision: 'year', startMs: utc(y, 0, 1), endMs: utc(y + 1, 0, 1) };
  if (d === null) return { t: ymd(y, mo, 1), precision: 'month', startMs: utc(y, mo - 1, 1), endMs: utc(y, mo, 1) };
  if (m[4] === undefined) return { t: ymd(y, mo, d), precision: 'day', startMs: utc(y, mo - 1, d), endMs: utc(y, mo - 1, d + 1) };
  const hh = +m[4], mi = +m[5], ss = m[6] === undefined ? 0 : +m[6];
  if (hh > 23 || mi > 59 || ss > 60) return null;
  let off = 0;
  if (m[8] && m[8] !== 'Z') {
    const oh = +m[8].slice(1, 3), om = +m[8].slice(4, 6);
    if (oh > 14 || om > 59) return null;
    off = (m[8][0] === '-' ? -1 : 1) * (oh * 60 + om) * 60000;
  }
  const ms = m[7] === undefined ? 0 : Math.floor(+('0.' + m[7]) * 1000);
  const startMs = utc(y, mo - 1, d, hh, mi, Math.min(ss, 59), ms) - off;
  return { t: new Date(startMs).toISOString(), precision: 'instant', startMs, endMs: startMs + 1 };
}

// One resource -> { t_kind, t, t_precision, t_end, source_field, reason }. Missing or unreadable time stays null (never guessed).
function timeOf(resource, kind) {
  const def = resource && PRIMARY[resource.resourceType];
  if (!def) return { t_kind: kind || null, t: null, t_precision: null, t_end: null, source_field: null, reason: 'no_time_rule' };
  const k = kind || def.primary;
  const paths = def.kinds[k];
  if (!paths) return { t_kind: k, t: null, t_precision: null, t_end: null, source_field: null, reason: 'no_such_kind' };
  let bad = false;
  for (const p of paths) {
    const v = get(resource, p);
    if (v === undefined || v === null || v === '') continue;
    const a = parseTime(v);
    if (!a) { bad = true; continue; }
    let t_end = null;
    if (p.endsWith('.start')) { const e = parseTime(get(resource, p.replace(/\.start$/, '.end'))); t_end = e ? e.t : null; }
    return { t_kind: k, t: a.t, t_precision: a.precision, t_end, source_field: p, reason: null };
  }
  return { t_kind: k, t: null, t_precision: null, t_end: null, source_field: null, reason: bad ? 'unparseable' : 'missing' };
}

// Order of two events given as { t, t_precision }: 'before' | 'after' | 'simultaneous' | 'indeterminate' | 'unknown'.
// Same day at day precision (or day against an instant) is 'simultaneous', not 'before' (PD-12). Two instants are ordered by time.
// Overlap at a coarser precision (a month and a day inside it, two events in one year) is 'indeterminate'.
function compare(a, b) {
  const x = a && a.t ? parseTime(a.t) : null, y = b && b.t ? parseTime(b.t) : null;
  if (!x || !y) return 'unknown';
  const pa = a.t_precision || x.precision, pb = b.t_precision || y.precision;
  const ia = span(x, pa), ib = span(y, pb);
  if (pa === 'instant' && pb === 'instant') return ia[0] < ib[0] ? 'before' : ia[0] > ib[0] ? 'after' : 'simultaneous';
  if (ia[1] <= ib[0]) return 'before';
  if (ib[1] <= ia[0]) return 'after';
  const dayOrFiner = (p) => p === 'day' || p === 'instant';
  return dayOrFiner(pa) && dayOrFiner(pb) && dayStart(ia[0]) === dayStart(ib[0]) ? 'simultaneous' : 'indeterminate';
}
const dayStart = (ms) => Math.floor(ms / 86400000);
function span(p, precision) {   // the period an event covers, from its start and its stated precision (the text of t alone cannot tell a month from a day)
  const d = new Date(p.startMs), y = d.getUTCFullYear(), mo = d.getUTCMonth();
  if (precision === 'instant') return [p.startMs, p.startMs + 1];
  if (precision === 'day') { const s = dayStart(p.startMs) * 86400000; return [s, s + 86400000]; }
  if (precision === 'month') return [utc(y, mo, 1), utc(y, mo + 1, 1)];
  return [utc(y, 0, 1), utc(y + 1, 0, 1)];
}

// Whole days from a to b (b minus a) when both are day precision or finer; otherwise null (a month cannot give a day count).
function diffDays(a, b) {
  const x = a && a.t ? parseTime(a.t) : null, y = b && b.t ? parseTime(b.t) : null;
  const fine = (p) => p === 'day' || p === 'instant';
  if (!x || !y || !fine(a.t_precision || x.precision) || !fine(b.t_precision || y.precision)) return null;
  return dayStart(y.startMs) - dayStart(x.startMs);
}

module.exports = { KINDS, PRECISIONS, PRIMARY, parseTime, timeOf, compare, diffDays };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  // precision parser, hand-written expectations
  const P = (s) => { const r = parseTime(s); return r && [r.t, r.precision]; };
  assert.deepStrictEqual(P('2020'), ['2020-01-01', 'year']);
  assert.deepStrictEqual(P('2020-03'), ['2020-03-01', 'month']);
  assert.deepStrictEqual(P('2020-03-05'), ['2020-03-05', 'day']);
  assert.deepStrictEqual(P('2020-03-05T10:30:00Z'), ['2020-03-05T10:30:00.000Z', 'instant']);
  assert.deepStrictEqual(P('2020-03-05T10:30:00+05:30'), ['2020-03-05T05:00:00.000Z', 'instant']);
  assert.deepStrictEqual(P('2020-03-05T10:30:00.250-02:00'), ['2020-03-05T12:30:00.250Z', 'instant']);
  assert.deepStrictEqual(P('2024-02-29'), ['2024-02-29', 'day']);
  for (const bad of ['2023-02-29', '2020-13', '2020-00-10', '2020-03-32', '2020-03-05T25:00:00Z', '20200305', 'yesterday', '', null, 5, '2020-03-05T10:30:00+15:00']) assert.strictEqual(parseTime(bad), null, String(bad));
  // early years are not moved into the 1900s
  assert.deepStrictEqual(P('0050-01-01T00:00:00Z'), ['0050-01-01T00:00:00.000Z', 'instant']);
  assert.strictEqual(parseTime('0050').startMs, Date.parse('0050-01-01T00:00:00Z'));
  assert.strictEqual(compare({ t: '0050-01-01', t_precision: 'year' }, { t: '1900-01-01', t_precision: 'day' }), 'before');
  // primary time per type; kinds are never substituted
  assert.deepStrictEqual(timeOf({ resourceType: 'Condition', onsetDateTime: '2019-06', recordedDate: '2021-01-01' }), { t_kind: 'onset', t: '2019-06-01', t_precision: 'month', t_end: null, source_field: 'onsetDateTime', reason: null });
  const noOnset = timeOf({ resourceType: 'Condition', recordedDate: '2021-01-01' });
  assert.strictEqual(noOnset.t, null); assert.strictEqual(noOnset.reason, 'missing'); assert.strictEqual(noOnset.t_kind, 'onset');
  assert.strictEqual(timeOf({ resourceType: 'Condition', recordedDate: '2021-01-01' }, 'recorded').t, '2021-01-01');
  assert.strictEqual(timeOf({ resourceType: 'Observation', issued: '2020-01-01T00:00:00Z' }).t, null);
  assert.strictEqual(timeOf({ resourceType: 'Observation', effectiveDateTime: 'soon' }).reason, 'unparseable');
  const enc = timeOf({ resourceType: 'Encounter', period: { start: '2020-05-01T09:00:00Z', end: '2020-05-01T10:00:00Z' } });
  assert.deepStrictEqual([enc.t_kind, enc.t, enc.t_end, enc.t_precision], ['encounter', '2020-05-01T09:00:00.000Z', '2020-05-01T10:00:00.000Z', 'instant']);
  assert.strictEqual(timeOf({ resourceType: 'Procedure', performedPeriod: { start: '2018-02-03' } }).t_kind, 'effective');
  assert.strictEqual(timeOf({ resourceType: 'Patient', birthDate: '1980-01-01' }).reason, 'no_time_rule');
  assert.strictEqual(timeOf({ resourceType: 'Condition' }, 'effective').reason, 'no_such_kind');
  for (const [type, def] of Object.entries(PRIMARY)) { assert.ok(KINDS.includes(def.primary), type); assert.ok(def.kinds[def.primary], type); Object.keys(def.kinds).forEach((k) => assert.ok(KINDS.includes(k), `${type} ${k}`)); }
  // comparison rule
  const E = (t, p) => ({ t, t_precision: p });
  assert.strictEqual(compare(E('2020-03-05', 'day'), E('2020-03-05', 'day')), 'simultaneous');   // same day is not "before"
  assert.strictEqual(compare(E('2020-03-05', 'day'), E('2020-03-06', 'day')), 'before');
  assert.strictEqual(compare(E('2020-03-06', 'day'), E('2020-03-05', 'day')), 'after');
  assert.strictEqual(compare(E('2020-03-05', 'day'), E('2020-03-05T23:00:00Z', 'instant')), 'simultaneous');
  assert.strictEqual(compare(E('2020-03-05T08:00:00Z', 'instant'), E('2020-03-05T09:00:00Z', 'instant')), 'before');
  assert.strictEqual(compare(E('2020-03-05T09:00:00Z', 'instant'), E('2020-03-05T09:00:00Z', 'instant')), 'simultaneous');
  assert.strictEqual(compare(E('2020-03-05', 'day'), E('2020-03-06T00:00:00Z', 'instant')), 'before');
  assert.strictEqual(compare(E('2020-03-01', 'month'), E('2020-03-20', 'day')), 'indeterminate');
  assert.strictEqual(compare(E('2020-01-01', 'year'), E('2020-01-01', 'year')), 'indeterminate');
  assert.strictEqual(compare(E('2020-03-01', 'month'), E('2020-04-02', 'day')), 'before');
  assert.strictEqual(compare(E('2021-01-01', 'year'), E('2020-12-31', 'day')), 'after');
  assert.strictEqual(compare(E(null, null), E('2020-03-05', 'day')), 'unknown');
  assert.strictEqual(compare(null, null), 'unknown');
  // day counts
  assert.strictEqual(diffDays(E('2020-02-27', 'day'), E('2020-03-01', 'day')), 3);   // 2020 is a leap year
  assert.strictEqual(diffDays(E('2021-02-27', 'day'), E('2021-03-01', 'day')), 2);
  assert.strictEqual(diffDays(E('2020-03-05T23:59:00Z', 'instant'), E('2020-03-06T00:01:00Z', 'instant')), 1);
  assert.strictEqual(diffDays(E('2020-03-01', 'month'), E('2020-03-20', 'day')), null);
  console.log('cce-time.js selftest: ok');
}
