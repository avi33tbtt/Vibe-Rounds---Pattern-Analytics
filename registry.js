// VibeRounds Pattern Analytics: pattern registry, part 1 (rows D2a to D2c, plan §6, PD-4, PD-7). Tables: registry-schema.js.
// saveDraft(pool, candidate, user): saves a candidate as a new pattern, version 1, with its first evidence row, in one transaction. A pattern with evidence is a Draft (the label
//   is derived later, row D3; nothing here stores a status).
//   candidate = { kind, title, definition, evidence: { run_id?, stats, stat_status, missingness?, time_summary?, sample_refs? } }.
//   definition is a hypothesis (cascade-def.js) when it has no `kind` or kind 'sequence': it is validated, stored in its canonical form, and hashed with hypothesisHash. Parameterised SQL only.
//   Row D5a: a definition whose `kind` is association, temporal or anomaly (pattern-def.js) is checked by validate() and hashed with definitionHash, so a Discover candidate can be a Draft. The kind is part of the hash.
//   With candidate.pattern_id (an existing pattern) and a definition whose hash is new for that pattern, it adds the next version, raises current_version and stores the evidence
//   (row D2b). A hash the pattern already has (any of its versions) adds no version: only a new evidence row is stored for that version (row D2c, PD-7).
//   kind is then taken from the pattern. Returns { id, version, hash, evidence_id, new_version }. Nothing is written when anything fails.
// Part 2 (row D3): lifecycle(), listPatterns(), getPattern(). The label is derived, never stored (PD-6): it follows the latest human decision for the CURRENT version,
//   the latest evidence run and the AI reviews (plan §5.3). The review and revalidation tables do not exist yet, so list and get take them from an optional `reviews` loader
//   (default: none) which later rows fill in. Nothing here reads patient data: only definitions, titles and the masked aggregate evidence.
// Self-test: node registry.js --selftest
'use strict';
const { validateHypothesis, hypothesisHash } = require('./cascade-def');
const { validate: validateDefinition, definitionHash } = require('./pattern-def');

const need = (cond, msg) => { if (!cond) throw new Error(msg); };
const text = (x) => typeof x === 'string' && x.trim() !== '';
const obj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

// Checks a candidate before any SQL. Returns the clean pieces.
function checkCandidate(c, user) {
  need(text(user), 'a user is needed to save a pattern');
  need(obj(c), 'candidate must be an object');
  need(c.pattern_id === undefined || /^PAT-\d{6,}$/.test(c.pattern_id), 'pattern_id must look like PAT-000001');
  need(c.pattern_id !== undefined || text(c.kind), 'candidate needs a kind');
  need(text(c.title), 'candidate needs a title');
  const other = obj(c.definition) && c.definition.kind !== undefined && c.definition.kind !== 'sequence';   // D5a: association, temporal, anomaly; any other kind is refused by validate()
  const v = other ? validateDefinition(c.definition) : validateHypothesis(c.definition);
  need(v.ok, `invalid definition: ${(v.errors || []).join('; ')}`);
  const e = c.evidence;
  need(obj(e), 'candidate needs evidence (a Draft has an evidence run)');
  need(obj(e.stats), 'evidence needs stats');
  need(text(e.stat_status), 'evidence needs a stat_status');
  need(e.run_id === undefined || e.run_id === null || Number.isSafeInteger(e.run_id), 'run_id must be a whole number');
  for (const k of ['missingness', 'time_summary']) need(e[k] === undefined || e[k] === null || obj(e[k]), `${k} must be an object`);
  need(e.sample_refs === undefined || e.sample_refs === null || Array.isArray(e.sample_refs), 'sample_refs must be a list');
  return { definition: v.definition, hash: other ? definitionHash(c.definition) : hypothesisHash(c.definition) };
}

const json = (x) => (x === undefined || x === null ? null : JSON.stringify(x));
async function insertEvidence(client, id, version, e) {
  const r = await client.query(
    'INSERT INTO pa_evidence (run_id, pattern_id, version, stats, stat_status, missingness, time_summary, sample_refs) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id',
    [e.run_id === undefined ? null : e.run_id, id, version, JSON.stringify(e.stats), e.stat_status, json(e.missingness), json(e.time_summary), json(e.sample_refs)]);
  return r.rows[0].id;
}

async function saveDraft(pool, candidate, user) {
  const { definition, hash } = checkCandidate(candidate, user);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    let id, version, fresh = true;
    if (candidate.pattern_id === undefined) {
      id = (await client.query('INSERT INTO pa_pattern (created_by, kind) VALUES ($1, $2) RETURNING id', [user, candidate.kind])).rows[0].id;
      version = 1;
    } else {
      id = candidate.pattern_id;
      const cur = await client.query('SELECT current_version FROM pa_pattern WHERE id = $1 FOR UPDATE', [id]);   // the lock keeps two saves from taking the same version number
      if (!cur.rows.length) throw new Error(`pattern ${id} does not exist`);
      const same = await client.query('SELECT version FROM pa_pattern_version WHERE pattern_id = $1 AND definition_hash = $2', [id, hash]);
      if (same.rows.length) { version = same.rows[0].version; fresh = false; } else version = cur.rows[0].current_version + 1;
    }
    if (fresh) await client.query('INSERT INTO pa_pattern_version (pattern_id, version, definition, definition_hash, title, created_by) VALUES ($1, $2, $3, $4, $5, $6)',
      [id, version, JSON.stringify(definition), hash, candidate.title, user]);
    if (fresh && version > 1) await client.query('UPDATE pa_pattern SET current_version = $2 WHERE id = $1', [id, version]);
    const evidence_id = await insertEvidence(client, id, version, candidate.evidence);
    await client.query('COMMIT');
    return { id, version, hash, evidence_id: String(evidence_id), new_version: fresh };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

// ---- lifecycle (plan §5.3) ----
const LABELS = Object.freeze(['Draft', 'AI Reviewed', 'Human Verified', 'Rejected', 'Needs Investigation', 'Revalidation Required']);
const KEEPS_VERIFICATION = new Set(['remains_supported', 'stronger_or_new_evidence']);   // a newer run that someone may rely on; every other newer run needs a new decision
const at = (x) => (x && x.created_at ? new Date(x.created_at).getTime() : 0);
const latest = (list) => list.map((x, i) => [x, i]).sort((a, b) => at(a[0]) - at(b[0]) || a[1] - b[1]).map((p) => p[0]).pop() || null;
const whole = (d) => d && text(d.reviewer) && d.created_at && Number.isFinite(new Date(d.created_at).getTime()) && d.evidence_id !== undefined && d.evidence_id !== null && String(d.evidence_id).trim() !== '' && Number.isInteger(d.version);   // F5: a real time and a non-blank run id too

// Row G3: a comparison keeps a verification only along an unbroken chain. links: the revalidation rows by the run they produced (to_evidence); carried(rows, pinnedRun, latestRun) walks from the latest run back to the verified run
// and needs every step to be remains_supported or stronger_or_new_evidence with a known from_evidence. A newer run nobody compared with the verified run (a discovery run, a missing or weaker step) breaks the chain.
const links = (rows) => new Map((rows || []).filter((r) => r && r.to_evidence !== undefined && r.to_evidence !== null).map((r) => [String(r.to_evidence), r]));
function carried(rows, pinnedRun, latestRun) {
  const by = links(rows), seen = new Set();
  let cur = latestRun;
  while (cur !== pinnedRun) {
    const r = by.get(cur);
    if (!r || seen.has(cur) || !KEEPS_VERIFICATION.has(r.classification) || r.from_evidence === undefined || r.from_evidence === null) return false;
    seen.add(cur); cur = String(r.from_evidence);
  }
  return true;
}

// input: { version: current version, evidence: [{ id }] of that version in order, reviews: { ai: [{ version, evidence_id, created_at }], human: [{ version, evidence_id, decision, reviewer, created_at }],
//   revalidations: [{ from_evidence, to_evidence, classification }], anomaly_pending, data_changed } }. Returns { label, basis } or { label: null } when the version has no evidence run.
// A human decision counts only for the current version, and a decision without reviewer, time, version and run id counts for nothing.
function lifecycle(input) {
  const { version, evidence = [], reviews = {} } = input || {};
  if (!evidence.length) return { label: null, basis: { reason: 'no evidence run' } };
  const runId = String(evidence[evidence.length - 1].id);
  const human = (reviews.human || []).filter((d) => d && d.version === version && whole(d) && ['verified', 'rejected', 'needs_investigation'].includes(d.decision));
  const d = latest(human);
  if (d && d.decision === 'rejected') return { label: 'Rejected', basis: pinned(d) };
  if (d && d.decision === 'needs_investigation') return { label: 'Needs Investigation', basis: pinned(d) };
  if (d && d.decision === 'verified') {
    const rv = links(reviews.revalidations).get(runId);
    if (carried(reviews.revalidations, String(d.evidence_id), runId) && !reviews.data_changed) return { label: 'Human Verified', basis: pinned(d) };
    return { label: 'Revalidation Required', basis: { ...pinned(d), latest_evidence_id: runId, classification: rv ? rv.classification : null, data_changed: !!reviews.data_changed } };
  }
  if (reviews.anomaly_pending) return { label: 'Needs Investigation', basis: { reason: 'flagged, awaiting a decision' } };
  const ai = (reviews.ai || []).filter((r) => r && r.stale !== true && r.status !== 'error' && r.version === version && String(r.evidence_id) === runId);   // E4: a stale review or a failed one never counts
  if (ai.length) return { label: 'AI Reviewed', basis: { evidence_id: runId, reviewed_at: latest(ai).created_at } };
  return { label: 'Draft', basis: { evidence_id: runId } };
}
const pinned = (d) => ({ decision: d.decision, reviewer: d.reviewer, decided_at: d.created_at, version: d.version, evidence_id: String(d.evidence_id) });

// Row D6a: the AI and the human status of the CURRENT version, kept apart from each other and from the label (never merged). Same input as lifecycle().
// ai_status.state: none | reviewed | stale | error (the newest AI row of this version decides; stale = marked stale or not on the latest run).
// human_status.state: none | verified | rejected | needs_investigation (newest whole decision of this version); `current` tells whether it was made on the latest run.
function statuses(input) {
  const { version, evidence = [], reviews = {} } = input || {};
  const runId = evidence.length ? String(evidence[evidence.length - 1].id) : null;
  const ai = latest((reviews.ai || []).filter((r) => r && r.version === version));
  const d = latest((reviews.human || []).filter((x) => x && x.version === version && whole(x) && ['verified', 'rejected', 'needs_investigation'].includes(x.decision)));
  return {
    ai_status: ai ? { state: ai.status === 'error' ? 'error' : (ai.stale === true || String(ai.evidence_id) !== runId ? 'stale' : 'reviewed'), reviewed_at: ai.created_at || null } : { state: 'none' },
    human_status: d ? { state: d.decision, decided_at: d.created_at, current: String(d.evidence_id) === runId } : { state: 'none' }
  };
}

// ---- list and get ----
const MAX_LIST = 1000;
const likeEscape = (x) => String(x).replace(/[\\%_]/g, (c) => `\\${c}`);
const noReviews = async () => ({});                          // reviews: async (patternIds) => { [id]: { ai, human, revalidations, anomaly_pending, data_changed } }

// filters: { kind, created_by, title (part of the title, any case), lifecycle (one label), limit (default 50, at most 200), offset }.
async function listPatterns(pool, filters = {}, { reviews = noReviews } = {}) {
  const f = filters || {};
  for (const k of ['kind', 'created_by', 'title', 'lifecycle']) need(f[k] === undefined || text(f[k]), `${k} must be text`);
  need(f.lifecycle === undefined || LABELS.includes(f.lifecycle), 'unknown lifecycle label');
  const limit = f.limit === undefined ? 50 : f.limit, offset = f.offset === undefined ? 0 : f.offset;
  need(Number.isInteger(limit) && limit >= 1 && limit <= 200, 'limit must be 1 to 200');
  need(Number.isInteger(offset) && offset >= 0, 'offset must be 0 or more');
  const r = await pool.query(
    `SELECT p.id, p.kind, p.created_at, p.created_by, p.current_version, v.title, v.definition_hash,
            (SELECT count(*)::int FROM pa_evidence e WHERE e.pattern_id = p.id) AS evidence_count,
            (SELECT array_agg(e.id::text ORDER BY e.id) FROM pa_evidence e WHERE e.pattern_id = p.id AND e.version = p.current_version) AS evidence_ids,
            (SELECT e.stat_status FROM pa_evidence e WHERE e.pattern_id = p.id AND e.version = p.current_version ORDER BY e.id DESC LIMIT 1) AS stat_status
       FROM pa_pattern p JOIN pa_pattern_version v ON v.pattern_id = p.id AND v.version = p.current_version
      WHERE ($1::text IS NULL OR p.kind = $1) AND ($2::text IS NULL OR p.created_by = $2) AND ($3::text IS NULL OR v.title ILIKE '%' || $3 || '%' ESCAPE '\\')
      ORDER BY p.id LIMIT ${MAX_LIST}`,
    [f.kind || null, f.created_by || null, f.title ? likeEscape(f.title) : null]);
  const rev = r.rows.length ? await reviews(r.rows.map((x) => x.id)) : {};
  const rows = r.rows.map(({ evidence_ids, ...x }) => { const input = { version: x.current_version, evidence: (evidence_ids || []).map((id) => ({ id })), reviews: rev[x.id] || {} }; return { ...x, lifecycle: lifecycle(input), ...statuses(input) }; })
    .filter((x) => f.lifecycle === undefined || x.lifecycle.label === f.lifecycle);
  return { total: rows.length, patterns: rows.slice(offset, offset + limit) };
}

// One pattern: identity, every version, every evidence row (aggregate only) and the derived label. Returns null when there is no such pattern.
async function getPattern(pool, id, { reviews = noReviews } = {}) {
  need(/^PAT-\d{6,}$/.test(String(id)), 'id must look like PAT-000001');
  const p = (await pool.query('SELECT id, kind, created_at, created_by, current_version FROM pa_pattern WHERE id = $1', [id])).rows[0];
  if (!p) return null;
  const versions = (await pool.query('SELECT version, definition, definition_hash, title, created_at, created_by FROM pa_pattern_version WHERE pattern_id = $1 ORDER BY version', [id])).rows;
  // Row D8: each evidence row carries the run record it came from (kind, batches, dataset version, algorithm, parameters, start time), or run: null for evidence with no run (Test Your Cascade). No patient data is in a run record.
  const evidence = (await pool.query(`SELECT e.id::text AS id, e.run_id::text AS run_id, e.version, e.stats, e.stat_status, e.missingness, e.time_summary, e.created_at,
            r.kind AS run_kind, r.batches AS run_batches, r.dataset_version AS run_dataset_version, r.algorithm AS run_algorithm, r.algo_version AS run_algo_version, r.params AS run_params, r.started_at AS run_started_at
       FROM pa_evidence e LEFT JOIN pa_run r ON r.id = e.run_id WHERE e.pattern_id = $1 ORDER BY e.id`, [id])).rows.map((x) => {
    const { run_kind, run_batches, run_dataset_version, run_algorithm, run_algo_version, run_params, run_started_at, ...e } = x;
    return { ...e, run: run_algorithm ? { kind: run_kind, batches: run_batches, dataset_version: run_dataset_version, algorithm: run_algorithm, algo_version: run_algo_version, params: run_params, started_at: run_started_at } : null };
  });
  const rev = (await reviews([id]))[id] || {};
  const cur = { version: p.current_version, evidence: evidence.filter((e) => e.version === p.current_version), reviews: rev };
  return { ...p, versions, evidence, lifecycle: lifecycle(cur), ...statuses(cur) };
}

module.exports = { LABELS, checkCandidate, saveDraft, lifecycle, statuses, listPatterns, getPattern };

if (require.main === module && process.argv.includes('--selftest')) {
  (async () => {
    const assert = require('assert');
    const S = 'http://snomed.info/sct', el = (code) => ({ system: S, code });
    const def = { steps: [el('A'), el('B')], window: 100 };
    const good = { kind: 'hypothesis', title: 'A then B', definition: def, evidence: { stats: { a: 1 }, stat_status: 'ok' } };
    const c = checkCandidate(good, 'me');
    assert.strictEqual(c.hash, hypothesisHash(def)); assert.match(c.hash, /^[0-9a-f]{64}$/);
    assert.strictEqual(checkCandidate({ ...good, definition: { window: 100, steps: [el('A'), el('B')] } }, 'me').hash, c.hash);   // key order does not matter
    for (const [bad, re] of [[{ ...good, kind: '' }, /kind/], [{ ...good, title: ' ' }, /title/], [{ ...good, definition: { steps: [] } }, /invalid definition/],
      [{ ...good, evidence: undefined }, /evidence/], [{ ...good, evidence: { stats: {}, stat_status: '' } }, /stat_status/], [{ ...good, evidence: { stats: {}, stat_status: 'ok', run_id: 1.5 } }, /run_id/],
      [{ ...good, evidence: { stats: {}, stat_status: 'ok', sample_refs: {} } }, /sample_refs/]]) assert.throws(() => checkCandidate(bad, 'me'), re);
    assert.throws(() => checkCandidate(good, ''), /user/);
    const pair = { kind: 'association', title: 'A with B', definition: { kind: 'association', a: el('A'), b: el('B') }, evidence: { stats: {}, stat_status: 'supported' } };
    const pc = checkCandidate(pair, 'me');
    assert.deepStrictEqual([pc.definition.kind, pc.hash === definitionHash(pair.definition), pc.hash !== c.hash], ['association', true, true]);
    assert.throws(() => checkCandidate({ ...pair, definition: { kind: 'association', a: el('A') } }, 'me'), /invalid definition/);
    assert.throws(() => checkCandidate({ ...pair, definition: { kind: 'nope' } }, 'me'), /invalid definition/);
    // transaction shape with a fake pool: BEGIN, three inserts, COMMIT; a failing insert rolls back and releases
    const run = async (failAt) => {
      const sent = []; let released = 0;
      const client = { query: async (sql, p) => { sent.push(sql.split(' ').slice(0, 3).join(' ')); if (failAt && sql.includes(failAt)) throw new Error('boom'); return { rows: [{ id: sql.includes('pa_pattern (') ? 'PAT-000001' : 7 }] }; }, release: () => { released += 1; } };
      return { sent, get released() { return released; }, pool: { connect: async () => client } };
    };
    let t = await run(); const ok = await saveDraft(t.pool, good, 'me');
    assert.deepStrictEqual(ok, { id: 'PAT-000001', version: 1, hash: c.hash, evidence_id: '7', new_version: true });
    assert.deepStrictEqual(t.sent, ['BEGIN', 'INSERT INTO pa_pattern', 'INSERT INTO pa_pattern_version', 'INSERT INTO pa_evidence', 'COMMIT']); assert.strictEqual(t.released, 1);
    t = await run('pa_evidence'); await assert.rejects(saveDraft(t.pool, good, 'me'), /boom/);
    assert.ok(t.sent.includes('ROLLBACK') && !t.sent.includes('COMMIT')); assert.strictEqual(t.released, 1);
    t = await run(); await assert.rejects(saveDraft(t.pool, { ...good, title: '' }, 'me'), /title/); assert.deepStrictEqual(t.sent, []);   // a bad candidate never reaches SQL
    // existing pattern (D2b): lock, hash check, next version, current_version raised
    const runE = async (rows) => { const sent = []; const client = { query: async (sql) => { sent.push(sql.split(' ').slice(0, 3).join(' ')); return { rows: sql.startsWith('SELECT current_version') ? rows.cur : sql.startsWith('SELECT version') ? rows.same : [{ id: 8 }] }; }, release: () => {} }; return { sent, pool: { connect: async () => client } }; };
    const ex = { ...good, pattern_id: 'PAT-000004', kind: undefined };
    t = await runE({ cur: [{ current_version: 2 }], same: [] }); const r3 = await saveDraft(t.pool, ex, 'me');
    assert.deepStrictEqual([r3.id, r3.version, r3.new_version], ['PAT-000004', 3, true]);
    assert.deepStrictEqual(t.sent, ['BEGIN', 'SELECT current_version FROM', 'SELECT version FROM', 'INSERT INTO pa_pattern_version', 'UPDATE pa_pattern SET', 'INSERT INTO pa_evidence', 'COMMIT']);
    t = await runE({ cur: [], same: [] }); await assert.rejects(saveDraft(t.pool, ex, 'me'), /does not exist/); assert.ok(t.sent.includes('ROLLBACK'));
    // same hash (D2c): no version insert, no current_version change; evidence goes to the version that has the hash
    t = await runE({ cur: [{ current_version: 2 }], same: [{ version: 1 }] }); const r4 = await saveDraft(t.pool, ex, 'me');
    assert.deepStrictEqual([r4.version, r4.new_version], [1, false]);
    assert.deepStrictEqual(t.sent, ['BEGIN', 'SELECT current_version FROM', 'SELECT version FROM', 'INSERT INTO pa_evidence', 'COMMIT']);
    assert.throws(() => checkCandidate({ ...good, pattern_id: 'x' }, 'me'), /pattern_id/);
    console.log('registry.js selftest: ok');
  })().catch((e) => { console.error(e); process.exit(1); });
}
