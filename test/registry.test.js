// Rows D2a to D2c tests: saving candidates to the registry. Pure part always runs; the PostgreSQL part needs SMOKE_DATABASE_URL (a throwaway database).
// Run: node --test test/registry.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execFileSync } = require('child_process');
const { createSchema } = require('../schema');
const { register } = require('../registry-schema');
const { saveDraft } = require('../registry');
const { hypothesisHash } = require('../cascade-def');

const url = process.env.SMOKE_DATABASE_URL;
if (!url) console.log('SKIP registry PostgreSQL part: SMOKE_DATABASE_URL is not set, nothing was checked on PostgreSQL.');

const S = 'http://snomed.info/sct', el = (code) => ({ system: S, code });
const DEF = { steps: [el('A'), el('B')], window: 100 };
const cand = (more) => ({ kind: 'hypothesis', title: 'A then B', definition: DEF, evidence: { run_id: 7, stats: { a: 30, b: 10 }, stat_status: 'ok', missingness: { undated: 8 }, time_summary: { median: 315 }, sample_refs: ['Condition/c1'] }, ...more });

test('selftest passes', () => {
  assert.match(execFileSync('node', [path.join(__dirname, '..', 'registry.js'), '--selftest']).toString(), /selftest: ok/);
});

async function fresh() {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: url });
  await pool.query('DROP TABLE IF EXISTS pa_evidence, pa_pattern_version, pa_pattern CASCADE; DROP SEQUENCE IF EXISTS pa_pattern_seq');   // throwaway database only
  await register(createSchema()).run(pool);
  return pool;
}

test('PostgreSQL D2a: a new candidate becomes PAT-000001 version 1 with its hash and evidence; the next gets PAT-000002', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const pool = await fresh();
  try {
    const r = await saveDraft(pool, cand(), 'avi');
    assert.deepStrictEqual([r.id, r.version, r.hash], ['PAT-000001', 1, hypothesisHash(DEF)]);
    const p = (await pool.query('SELECT * FROM pa_pattern')).rows[0], v = (await pool.query('SELECT * FROM pa_pattern_version')).rows[0], e = (await pool.query('SELECT * FROM pa_evidence')).rows[0];
    assert.deepStrictEqual([p.created_by, p.kind, p.current_version], ['avi', 'hypothesis', 1]);
    assert.deepStrictEqual([v.pattern_id, v.version, v.definition_hash, v.title, v.created_by], ['PAT-000001', 1, r.hash, 'A then B', 'avi']);
    assert.strictEqual(v.definition.window, 100); assert.strictEqual(v.definition.kind, 'sequence');
    assert.deepStrictEqual([String(e.id), e.run_id, e.pattern_id, e.version, e.stat_status], [r.evidence_id, '7', 'PAT-000001', 1, 'ok']);
    assert.deepStrictEqual([e.stats, e.missingness, e.time_summary, e.sample_refs], [{ a: 30, b: 10 }, { undated: 8 }, { median: 315 }, ['Condition/c1']]);
    const r2 = await saveDraft(pool, cand({ title: 'second', definition: { steps: [el('B'), el('A')], window: 100 }, evidence: { stats: {}, stat_status: 'insufficient_data' } }), 'avi');
    assert.strictEqual(r2.id, 'PAT-000002');
    assert.strictEqual((await pool.query('SELECT run_id, missingness FROM pa_evidence WHERE pattern_id = $1', ['PAT-000002'])).rows[0].run_id, null);
  } finally { await pool.end(); }
});

test('PostgreSQL D2a: a failure leaves nothing behind (no pattern, version or evidence)', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const pool = await fresh();
  try {
    await assert.rejects(saveDraft(pool, cand({ evidence: { stats: {}, stat_status: 'ok', run_id: 1e300 } }), 'avi'), /run_id/);                           // rejected before any SQL
    // jsonb refuses \u0000, so this fails at the third insert, after the pattern and its version were inserted: the transaction must roll both back
    await assert.rejects(saveDraft(pool, cand({ evidence: { stats: { s: 'a\u0000b' }, stat_status: 'ok' } }), 'avi'), /unicode|\\u0000/i);
    for (const t of ['pa_pattern', 'pa_pattern_version', 'pa_evidence']) assert.strictEqual((await pool.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n, 0, t);
    assert.strictEqual((await saveDraft(pool, cand(), 'avi')).version, 1);                                                                                   // and the pool still works
  } finally { await pool.end(); }
});

const defN = (n) => ({ steps: [el('A'), el('B')], window: 100 + n });   // a different window is a different definition, so a different hash
const noKind = (more) => { const c = cand(more); delete c.kind; return c; };

test('PostgreSQL D2b: a changed definition is the next version; current_version rises; evidence follows the version', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const pool = await fresh();
  try {
    const first = await saveDraft(pool, cand(), 'avi');
    const v2 = await saveDraft(pool, noKind({ pattern_id: first.id, title: 'wider window', definition: defN(1) }), 'sita');
    const v3 = await saveDraft(pool, noKind({ pattern_id: first.id, title: 'wider still', definition: defN(2) }), 'avi');
    assert.deepStrictEqual([v2.id, v2.version, v3.version], [first.id, 2, 3]);
    assert.notStrictEqual(v2.hash, first.hash);
    const p = (await pool.query('SELECT created_by, kind, current_version FROM pa_pattern')).rows;
    assert.deepStrictEqual(p, [{ created_by: 'avi', kind: 'hypothesis', current_version: 3 }]);       // identity unchanged, only current_version moved
    const v = (await pool.query('SELECT version, title, created_by, definition_hash FROM pa_pattern_version ORDER BY version')).rows;
    assert.deepStrictEqual(v.map((x) => [x.version, x.title, x.created_by]), [[1, 'A then B', 'avi'], [2, 'wider window', 'sita'], [3, 'wider still', 'avi']]);
    assert.strictEqual(new Set(v.map((x) => x.definition_hash)).size, 3);
    const e = (await pool.query('SELECT version FROM pa_evidence ORDER BY version')).rows.map((x) => x.version);
    assert.deepStrictEqual(e, [1, 2, 3]);
    // the old versions are untouched
    assert.strictEqual((await pool.query('SELECT definition FROM pa_pattern_version WHERE version = 1')).rows[0].definition.window, 100);
  } finally { await pool.end(); }
});

test('PostgreSQL D2b: unknown pattern, same definition, and a failing save leave the pattern as it was; parallel saves get different versions', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const pool = await fresh();
  try {
    const first = await saveDraft(pool, cand(), 'avi');
    await assert.rejects(saveDraft(pool, noKind({ pattern_id: 'PAT-000099', definition: defN(1) }), 'avi'), /does not exist/);
    // jsonb refuses \u0000: fails at the evidence insert, after the version row and the current_version change; both must roll back
    await assert.rejects(saveDraft(pool, noKind({ pattern_id: first.id, definition: defN(1), evidence: { stats: { s: 'a\u0000b' }, stat_status: 'ok' } }), 'avi'), /unicode|\\u0000/i);
    assert.strictEqual((await pool.query('SELECT current_version FROM pa_pattern')).rows[0].current_version, 1);
    assert.strictEqual((await pool.query('SELECT count(*)::int AS n FROM pa_pattern_version')).rows[0].n, 1);
    assert.strictEqual((await pool.query('SELECT count(*)::int AS n FROM pa_evidence')).rows[0].n, 1);
    const both = await Promise.all([1, 2, 3].map((n) => saveDraft(pool, noKind({ pattern_id: first.id, title: `p${n}`, definition: defN(n) }), 'avi')));
    assert.deepStrictEqual(both.map((x) => x.version).sort(), [2, 3, 4]);
    assert.strictEqual((await pool.query('SELECT current_version FROM pa_pattern')).rows[0].current_version, 4);
  } finally { await pool.end(); }
});

test('PostgreSQL D2c: the same definition adds evidence only, to the version that has it; never a version, never a changed row', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const pool = await fresh();
  try {
    const first = await saveDraft(pool, cand(), 'avi');
    const v2 = await saveDraft(pool, noKind({ pattern_id: first.id, title: 'wider', definition: defN(1) }), 'avi');
    // same definition as version 1 (steps written in another key order), saved again under a different title: evidence only, for version 1
    const again = await saveDraft(pool, noKind({ pattern_id: first.id, title: 'ignored new title', definition: { window: 100, steps: [el('A'), el('B')] }, evidence: { run_id: 8, stats: { a: 31, b: 9 }, stat_status: 'ok' } }), 'sita');
    assert.deepStrictEqual([again.id, again.version, again.new_version, again.hash], [first.id, 1, false, first.hash]);
    assert.strictEqual((await pool.query('SELECT current_version FROM pa_pattern')).rows[0].current_version, 2);                 // not moved back, not raised
    const v = (await pool.query('SELECT version, title, created_by FROM pa_pattern_version ORDER BY version')).rows;
    assert.deepStrictEqual(v, [{ version: 1, title: 'A then B', created_by: 'avi' }, { version: 2, title: 'wider', created_by: 'avi' }]);
    const e = (await pool.query('SELECT version, run_id, stats FROM pa_evidence ORDER BY id')).rows;
    assert.deepStrictEqual(e.map((x) => [x.version, x.run_id]), [[1, '7'], [2, '7'], [1, '8']]);                                // earlier evidence kept; the new run sits beside it
    assert.deepStrictEqual(e[2].stats, { a: 31, b: 9 });
    assert.strictEqual(v2.new_version, true);
    // the same definition on the current version too
    const cur = await saveDraft(pool, noKind({ pattern_id: first.id, definition: defN(1) }), 'avi');
    assert.deepStrictEqual([cur.version, cur.new_version], [2, false]);
    assert.strictEqual((await pool.query('SELECT count(*)::int AS n FROM pa_pattern_version')).rows[0].n, 2);
    // a failing evidence insert still stores nothing
    await assert.rejects(saveDraft(pool, noKind({ pattern_id: first.id, evidence: { stats: { s: 'a\u0000b' }, stat_status: 'ok' } }), 'avi'), /unicode|\\u0000/i);
    assert.strictEqual((await pool.query('SELECT count(*)::int AS n FROM pa_evidence')).rows[0].n, 4);
  } finally { await pool.end(); }
});

// ---- Row D3: lifecycle(), listPatterns(), getPattern() ----
const { lifecycle, listPatterns, getPattern, LABELS } = require('../registry');
const T0 = '2026-12-01T00:00:00Z', T1 = '2026-12-02T00:00:00Z', T2 = '2026-12-03T00:00:00Z';
const ev = (...ids) => ids.map((id) => ({ id }));
const human = (decision, o = {}) => ({ version: 1, evidence_id: 1, decision, reviewer: 'Dr Rai', created_at: T1, ...o });

// Every state of plan 5.3, table driven: [name, input, expected label]
const CASES = [
  ['no evidence run: no label', { version: 1, evidence: [], reviews: {} }, null],
  ['evidence, no review: Draft', { version: 1, evidence: ev(1), reviews: {} }, 'Draft'],
  ['AI review of the current run: AI Reviewed', { version: 1, evidence: ev(1), reviews: { ai: [{ version: 1, evidence_id: 1, created_at: T1 }] } }, 'AI Reviewed'],
  ['E4: AI review marked stale: Draft', { version: 1, evidence: ev(1), reviews: { ai: [{ version: 1, evidence_id: 1, created_at: T1, stale: true }] } }, 'Draft'],
  ['E4: AI review not stale: AI Reviewed', { version: 1, evidence: ev(1), reviews: { ai: [{ version: 1, evidence_id: 1, created_at: T1, stale: false }] } }, 'AI Reviewed'],
  ['E4: failed AI review (error row) gives no AI Reviewed', { version: 1, evidence: ev(1), reviews: { ai: [{ version: 1, evidence_id: 1, created_at: T1, status: 'error' }] } }, 'Draft'],
  ['E4: stale old review plus fresh one: AI Reviewed', { version: 1, evidence: ev(1, 2), reviews: { ai: [{ version: 1, evidence_id: 1, created_at: T0, stale: true }, { version: 1, evidence_id: 2, created_at: T1, stale: false }] } }, 'AI Reviewed'],
  ['AI review of an older run only: Draft', { version: 1, evidence: ev(1, 2), reviews: { ai: [{ version: 1, evidence_id: 1, created_at: T1 }] } }, 'Draft'],
  ['AI review of another version: Draft', { version: 2, evidence: ev(3), reviews: { ai: [{ version: 1, evidence_id: 3, created_at: T1 }] } }, 'Draft'],
  ['verified on the current run: Human Verified', { version: 1, evidence: ev(1), reviews: { human: [human('verified')] } }, 'Human Verified'],
  ['verified beats AI review', { version: 1, evidence: ev(1), reviews: { ai: [{ version: 1, evidence_id: 1, created_at: T0 }], human: [human('verified')] } }, 'Human Verified'],
  ['rejected: Rejected', { version: 1, evidence: ev(1), reviews: { human: [human('rejected')] } }, 'Rejected'],
  ['needs_investigation: Needs Investigation', { version: 1, evidence: ev(1), reviews: { human: [human('needs_investigation')] } }, 'Needs Investigation'],
  ['flagged by anomaly, no decision: Needs Investigation', { version: 1, evidence: ev(1), reviews: { anomaly_pending: true } }, 'Needs Investigation'],
  ['a later decision wins: verified then rejected', { version: 1, evidence: ev(1), reviews: { human: [human('verified'), human('rejected', { created_at: T2 })] } }, 'Rejected'],
  ['a later decision wins: rejected then verified', { version: 1, evidence: ev(1), reviews: { human: [human('rejected'), human('verified', { created_at: T2 })] } }, 'Human Verified'],
  ['same time: the later row wins', { version: 1, evidence: ev(1), reviews: { human: [human('rejected'), human('verified')] } }, 'Human Verified'],
  ['verified, newer run weaker: Revalidation Required', { version: 1, evidence: ev(1, 2), reviews: { human: [human('verified')], revalidations: [{ from_evidence: 1, to_evidence: 2, classification: 'weaker' }] } }, 'Revalidation Required'],
  ['verified, newer run unsupported: Revalidation Required', { version: 1, evidence: ev(1, 2), reviews: { human: [human('verified')], revalidations: [{ from_evidence: 1, to_evidence: 2, classification: 'unsupported' }] } }, 'Revalidation Required'],
  ['verified, newer run remains_supported: still Human Verified', { version: 1, evidence: ev(1, 2), reviews: { human: [human('verified')], revalidations: [{ from_evidence: 1, to_evidence: 2, classification: 'remains_supported' }] } }, 'Human Verified'],
  ['verified, newer run stronger: still Human Verified', { version: 1, evidence: ev(1, 2), reviews: { human: [human('verified')], revalidations: [{ from_evidence: 1, to_evidence: 2, classification: 'stronger_or_new_evidence' }] } }, 'Human Verified'],
  ['verified, newer run never classified: Revalidation Required', { version: 1, evidence: ev(1, 2), reviews: { human: [human('verified')] } }, 'Revalidation Required'],
  ['verified, newer run insufficient_data: Revalidation Required', { version: 1, evidence: ev(1, 2), reviews: { human: [human('verified')], revalidations: [{ from_evidence: 1, to_evidence: 2, classification: 'insufficient_data' }] } }, 'Revalidation Required'],
  ['verified, data changed since: Revalidation Required', { version: 1, evidence: ev(1), reviews: { human: [human('verified')], data_changed: true } }, 'Revalidation Required'],
  ['re-decided on the newer run: Human Verified again', { version: 1, evidence: ev(1, 2), reviews: { human: [human('verified'), human('verified', { evidence_id: 2, created_at: T2 })], revalidations: [{ from_evidence: 1, to_evidence: 2, classification: 'weaker' }] } }, 'Human Verified'],
  ['verification does not carry to a new version', { version: 2, evidence: ev(3), reviews: { human: [human('verified', { version: 1, evidence_id: 3 })] } }, 'Draft'],
  ['rejection does not carry to a new version', { version: 2, evidence: ev(3), reviews: { human: [human('rejected', { version: 1, evidence_id: 3 })] } }, 'Draft'],
  ['verified without a reviewer name counts for nothing', { version: 1, evidence: ev(1), reviews: { human: [human('verified', { reviewer: '' })] } }, 'Draft'],
  ['verified without a time counts for nothing', { version: 1, evidence: ev(1), reviews: { human: [human('verified', { created_at: null })] } }, 'Draft'],
  ['verified without a run id counts for nothing', { version: 1, evidence: ev(1), reviews: { human: [human('verified', { evidence_id: null })] } }, 'Draft'],
  ['an unknown decision counts for nothing', { version: 1, evidence: ev(1), reviews: { human: [human('approved')] } }, 'Draft'],
  ['run ids may be numbers or strings', { version: 1, evidence: ev('1'), reviews: { human: [human('verified', { evidence_id: 1 })] } }, 'Human Verified']
];
for (const [name, input, want] of CASES) test(`lifecycle: ${name}`, () => assert.strictEqual(lifecycle(input).label, want));

test('lifecycle: every label is reachable, and Human Verified always carries reviewer, time, version and run id', () => {
  assert.deepStrictEqual([...new Set(CASES.map((c) => c[2]).filter(Boolean))].sort(), [...LABELS].sort());
  const v = lifecycle(CASES.find((c) => c[0].startsWith('verified on the current run'))[1]);
  assert.deepStrictEqual(v.basis, { decision: 'verified', reviewer: 'Dr Rai', decided_at: T1, version: 1, evidence_id: '1' });
  assert.deepStrictEqual(lifecycle(undefined), { label: null, basis: { reason: 'no evidence run' } });
});

test('PostgreSQL D3: list with filters, paging and lifecycle; get with versions and evidence; unknown id; bad filters', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const pool = await fresh();
  try {
    const a = await saveDraft(pool, cand({ title: 'DM2: repeated HTN then CKD' }), 'avi');
    await saveDraft(pool, noKind({ pattern_id: a.id, title: 'wider window', definition: defN(1) }), 'avi');
    await saveDraft(pool, cand({ kind: 'cascade', title: '100% sure_thing', definition: { steps: [el('X'), el('Y')], window: 50 } }), 'sita');
    await saveDraft(pool, cand({ title: 'Third', definition: { steps: [el('P'), el('Q')], window: 50 } }), 'avi');
    const all = await listPatterns(pool);
    assert.deepStrictEqual(all.patterns.map((p) => p.id), ['PAT-000001', 'PAT-000002', 'PAT-000003']);
    assert.strictEqual(all.total, 3);
    const first = all.patterns[0];
    assert.deepStrictEqual([first.current_version, first.title, first.evidence_count, first.lifecycle.label, first.stat_status], [2, 'wider window', 2, 'Draft', 'ok']);   // title of the CURRENT version; one run per version, two in all
    assert.strictEqual(first.lifecycle.basis.evidence_id, '2');
    assert.deepStrictEqual((await listPatterns(pool, { kind: 'cascade' })).patterns.map((p) => p.id), ['PAT-000002']);
    assert.deepStrictEqual((await listPatterns(pool, { created_by: 'avi' })).patterns.map((p) => p.id), ['PAT-000001', 'PAT-000003']);
    assert.deepStrictEqual((await listPatterns(pool, { title: 'WINDOW' })).patterns.map((p) => p.id), ['PAT-000001']);                       // any case
    assert.deepStrictEqual((await listPatterns(pool, { title: '100%' })).patterns.map((p) => p.id), ['PAT-000002']);                         // % is text, not a wildcard
    assert.deepStrictEqual((await listPatterns(pool, { title: '%' })).patterns.map((p) => p.id), ['PAT-000002']);
    assert.deepStrictEqual((await listPatterns(pool, { title: 'sure_thing' })).patterns.map((p) => p.id), ['PAT-000002']);
    assert.deepStrictEqual((await listPatterns(pool, { title: 'sure-thing' })).patterns, []);                                                // _ is text too
    const page = await listPatterns(pool, { limit: 1, offset: 1 });
    assert.deepStrictEqual([page.total, page.patterns.map((p) => p.id)], [3, ['PAT-000002']]);
    // lifecycle filter and the reviews loader
    const reviews = async (ids) => ({ 'PAT-000003': { human: [{ version: 1, evidence_id: 4, decision: 'verified', reviewer: 'Dr Rai', created_at: T1 }] } });
    const ver = await listPatterns(pool, { lifecycle: 'Human Verified' }, { reviews });
    assert.deepStrictEqual(ver.patterns.map((p) => p.id), ['PAT-000003']);
    assert.strictEqual((await listPatterns(pool, { lifecycle: 'Draft' }, { reviews })).total, 2);
    for (const bad of [{ limit: 0 }, { limit: 201 }, { offset: -1 }, { lifecycle: 'Approved' }, { kind: '' }, { title: 5 }]) await assert.rejects(listPatterns(pool, bad), /must be|unknown|1 to 200|0 or more/, JSON.stringify(bad));
    // get
    const g = await getPattern(pool, a.id);
    assert.deepStrictEqual([g.id, g.kind, g.current_version, g.created_by], ['PAT-000001', 'hypothesis', 2, 'avi']);
    assert.deepStrictEqual(g.versions.map((v) => [v.version, v.title]), [[1, 'DM2: repeated HTN then CKD'], [2, 'wider window']]);
    assert.deepStrictEqual(g.evidence.map((e) => [e.id, e.version, e.stat_status]), [['1', 1, 'ok'], ['2', 2, 'ok']]);
    assert.strictEqual(g.lifecycle.label, 'Draft'); assert.strictEqual(g.evidence[0].stats.a, 30);
    const gv = await getPattern(pool, a.id, { reviews: async () => ({ [a.id]: { human: [{ version: 2, evidence_id: 2, decision: 'rejected', reviewer: 'Dr Rai', created_at: T1 }] } }) });
    assert.strictEqual(gv.lifecycle.label, 'Rejected');
    assert.strictEqual(await getPattern(pool, 'PAT-000099'), null);
    await assert.rejects(getPattern(pool, "PAT-1'; DROP TABLE pa_pattern;--"), /must look like/);
    assert.strictEqual((await listPatterns(pool, {})).total, 3);
  } finally { await pool.end(); }
});

// ---- Row D6a: ai_status and human_status beside the label, never merged ----
const { statuses } = require('../registry');
const aiRow = (o = {}) => ({ version: 1, evidence_id: 1, created_at: T1, ...o });
test('D6a statuses: none by default', () => {
  assert.deepStrictEqual(statuses({ version: 1, evidence: ev(1), reviews: {} }), { ai_status: { state: 'none' }, human_status: { state: 'none' } });
  assert.deepStrictEqual(statuses(undefined), { ai_status: { state: 'none' }, human_status: { state: 'none' } });
});
test('D6a statuses: AI reviewed, stale (flag or older run), error; other versions ignored', () => {
  const st = (ai, evidence = ev(1)) => statuses({ version: 1, evidence, reviews: { ai } }).ai_status.state;
  assert.strictEqual(st([aiRow()]), 'reviewed');
  assert.strictEqual(st([aiRow({ stale: true })]), 'stale');
  assert.strictEqual(st([aiRow()], ev(1, 2)), 'stale');
  assert.strictEqual(st([aiRow({ status: 'error' })]), 'error');
  assert.strictEqual(st([aiRow({ status: 'error', created_at: T0 }), aiRow()]), 'reviewed');   // the newest row decides
  assert.strictEqual(st([aiRow({ version: 2 })]), 'none');
});
test('D6a statuses: human decision of this version only, newest wins, current flag; kept apart from the label', () => {
  const h = (list, evidence = ev(1)) => statuses({ version: 1, evidence, reviews: { human: list } }).human_status;
  assert.deepStrictEqual(h([human('verified')]), { state: 'verified', decided_at: T1, current: true });
  assert.strictEqual(h([human('verified')], ev(1, 2)).current, false);
  assert.strictEqual(h([human('verified'), human('rejected', { created_at: T2 })]).state, 'rejected');
  assert.strictEqual(h([human('verified', { version: 2 })]).state, 'none');
  assert.strictEqual(h([human('verified', { reviewer: '' })]).state, 'none');
  const both = { version: 1, evidence: ev(1, 2), reviews: { human: [human('verified')], ai: [aiRow({ evidence_id: 2 })] } };
  assert.deepStrictEqual([lifecycle(both).label, statuses(both).ai_status.state, statuses(both).human_status.state], ['Revalidation Required', 'reviewed', 'verified']);
});
test('D6a listPatterns and getPattern carry both statuses (fake pool)', async () => {
  const row = { id: 'PAT-000001', kind: 'hypothesis', created_at: T0, created_by: 'a', current_version: 1, title: 'T', definition_hash: 'h', evidence_count: 1, evidence_ids: ['1'], stat_status: 'ok' };
  const pool = { query: async (q) => (q.includes('FROM pa_pattern p JOIN') ? { rows: [row] } : q.includes('FROM pa_pattern WHERE') ? { rows: [{ id: row.id, kind: row.kind, created_at: T0, created_by: 'a', current_version: 1 }] } : q.includes('pa_pattern_version') ? { rows: [] } : { rows: [{ id: '1', version: 1 }] }) };
  const reviews = async () => ({ 'PAT-000001': { human: [human('rejected')], ai: [aiRow()] } });
  const l = (await listPatterns(pool, {}, { reviews })).patterns[0];
  assert.deepStrictEqual([l.lifecycle.label, l.ai_status.state, l.human_status.state], ['Rejected', 'reviewed', 'rejected']);
  const g = await getPattern(pool, 'PAT-000001', { reviews });
  assert.deepStrictEqual([g.lifecycle.label, g.ai_status.state, g.human_status.state], ['Rejected', 'reviewed', 'rejected']);
});

// ---- Row D5a: pair-kind definitions (fake pool, always runs) ----
const { checkCandidate } = require('../registry');
const { definitionHash } = require('../pattern-def');
const PAIR = { kind: 'association', title: 'A with B', definition: { kind: 'association', a: el('A'), b: el('B') }, evidence: { run_id: 7, stats: { lift: 1.9 }, stat_status: 'supported' } };
function fakePool() {
  const sent = [];
  const client = { query: async (sql, p) => { sent.push({ sql, p }); return { rows: [{ id: sql.includes('pa_pattern (') ? 'PAT-000001' : 7 }] }; }, release() {} };
  return { sent, pool: { connect: async () => client } };
}
test('D5a: an association definition is saved normalized and hashed with definitionHash; the kind is part of the hash', async () => {
  const t = fakePool(), r = await saveDraft(t.pool, PAIR, 'avi');
  assert.strictEqual(r.hash, definitionHash(PAIR.definition));
  const ins = t.sent.find((x) => x.sql.includes('INSERT INTO pa_pattern_version'));
  const stored = JSON.parse(ins.p[2]);
  assert.deepStrictEqual([stored.kind, stored.schema_version, stored.parameters.min_exposed, ins.p[3]], ['association', 1, 20, r.hash]);
  assert.ok(t.sent.some((x) => x.sql.includes('INSERT INTO pa_evidence')));
  assert.notStrictEqual(checkCandidate({ ...PAIR, definition: { kind: 'sequence', steps: [el('A'), el('B')], window: 100 } }, 'avi').hash, r.hash);
});
test('D5a: key order does not change the hash; bad pair definitions and unknown kinds are refused before any SQL', async () => {
  assert.strictEqual(checkCandidate({ ...PAIR, definition: { b: el('B'), kind: 'association', a: el('A') } }, 'avi').hash, checkCandidate(PAIR, 'avi').hash);
  for (const definition of [{ kind: 'association', a: el('A') }, { kind: 'association', a: el('A'), b: el('A'), x: 1 }, { kind: 'nope' }, { kind: 'anomaly', mode: 'both' }]) {
    const t = fakePool();
    await assert.rejects(saveDraft(t.pool, { ...PAIR, definition }, 'avi'), /invalid definition/);
    assert.strictEqual(t.sent.length, 0);
  }
});
test('D5a: cascade hypotheses are unchanged (no kind, or kind sequence, still use the hypothesis rules)', () => {
  const h = { kind: 'hypothesis', title: 't', definition: DEF, evidence: { stats: {}, stat_status: 'ok' } };
  assert.strictEqual(checkCandidate(h, 'avi').hash, hypothesisHash(DEF));
  assert.strictEqual(checkCandidate({ ...h, definition: { ...DEF, kind: 'sequence' } }, 'avi').hash, hypothesisHash(DEF));
  assert.throws(() => checkCandidate({ ...h, definition: { steps: [el('A'), el('A')], window: 100, kind: 'sequence' } }, 'avi'), /same element/);
});

// ---- Row G3: the label follows the comparisons from the verified run to the latest run; the live loader reads pa_revalidation ----
const rvr = (from, to, classification) => ({ from_evidence: from, to_evidence: to, classification });
const KEEP = 'remains_supported', UP = 'stronger_or_new_evidence';
test('G3 a comparison keeps a verification only along an unbroken chain of kept steps back to the verified run', () => {
  const L = (evidence, revalidations, more = {}) => lifecycle({ version: 1, evidence, reviews: { human: [human('verified')], revalidations, ...more } });
  assert.strictEqual(L(ev(1, 2, 3), [rvr(1, 2, KEEP), rvr(2, 3, UP)]).label, 'Human Verified');
  assert.strictEqual(L(ev(1, 2, 3), [rvr(2, 3, KEEP)]).label, 'Revalidation Required');                    // run 2 was never compared with the verified run
  assert.strictEqual(L(ev(1, 2, 3), [rvr(1, 2, 'weaker'), rvr(2, 3, KEEP)]).label, 'Revalidation Required');  // a weaker step in the chain
  assert.strictEqual(L(ev(1, 2), [{ to_evidence: 2, classification: KEEP }]).label, 'Revalidation Required');  // no from_evidence: nothing vouches
  assert.strictEqual(L(ev(1, 2), [rvr(1, 2, KEEP)], { data_changed: true }).label, 'Revalidation Required');
  assert.strictEqual(L(ev(1, 2, 3), [rvr(3, 2, KEEP), rvr(2, 3, KEEP)]).label, 'Revalidation Required');      // a loop ends, it never hangs
  const r = L(ev(1, 2), [rvr(1, 2, 'weaker')]);
  assert.deepStrictEqual([r.label, r.basis.classification, r.basis.latest_evidence_id, r.basis.evidence_id], ['Revalidation Required', 'weaker', '2', '1']);
  assert.strictEqual(L(ev(1, 2, 3), [rvr(2, 3, KEEP)], {}).label, 'Revalidation Required');
  const redone = lifecycle({ version: 1, evidence: ev(1, 2), reviews: { human: [human('verified'), human('verified', { evidence_id: 2, created_at: T2 })], revalidations: [rvr(1, 2, 'weaker')] } });
  assert.strictEqual(redone.label, 'Human Verified');                                                       // a new decision on the latest run counts
});
test('G3 revalidationsOf reads ids and words per pattern (no delta); reviewsFor merges it, so the label follows the chain', async () => {
  const { revalidationsOf, reviewsFor } = require('../patterns-routes');
  const calls = [], pool = { query: async (sql, v) => {
    calls.push({ sql, v });
    if (/FROM pa_revalidation/.test(sql)) return { rows: [{ pattern_id: 'PAT-000001', version: 1, from_evidence: '1', to_evidence: '2', classification: KEEP, created_at: T2 }] };
    if (/FROM pa_review_human/.test(sql)) return { rows: [{ id: '1', pattern_id: 'PAT-000001', version: 1, evidence_id: '1', decision: 'verified', note: null, limitations_ack: true, reviewer: 'Dr Rai', created_at: T1 }] };
    return { rows: [] };
  } };
  assert.deepStrictEqual(await revalidationsOf(pool, []), {}); assert.strictEqual(calls.length, 0);
  const one = await revalidationsOf(pool, ['PAT-000001']);
  assert.deepStrictEqual(one, { 'PAT-000001': { revalidations: [{ version: 1, from_evidence: '1', to_evidence: '2', classification: KEEP, created_at: T2 }] } });
  assert.ok(/^SELECT/.test(calls[0].sql) && !/delta/.test(calls[0].sql) && JSON.stringify(calls[0].v) === '[["PAT-000001"]]');
  const merged = await reviewsFor(pool)(['PAT-000001', 'PAT-000002']);
  assert.deepStrictEqual(Object.keys(merged), ['PAT-000001']);
  assert.strictEqual(lifecycle({ version: 1, evidence: ev(1, 2), reviews: merged['PAT-000001'] }).label, 'Human Verified');
  assert.strictEqual(lifecycle({ version: 1, evidence: ev(1, 2, 3), reviews: merged['PAT-000001'] }).label, 'Revalidation Required');   // run 3 has no comparison
});
