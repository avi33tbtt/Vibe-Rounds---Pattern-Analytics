// VibeRounds Pattern Analytics: pattern registry, part 1 (rows D2a to D2c, plan §6, PD-4, PD-7). Tables: registry-schema.js.
// saveDraft(pool, candidate, user): saves a candidate as a new pattern, version 1, with its first evidence row, in one transaction. A pattern with evidence is a Draft (the label
//   is derived later, row D3; nothing here stores a status).
//   candidate = { kind, title, definition, evidence: { run_id?, stats, stat_status, missingness?, time_summary?, sample_refs? } }.
//   definition is a hypothesis (cascade-def.js): it is validated, stored in its canonical form, and hashed with hypothesisHash. Parameterised SQL only.
//   With candidate.pattern_id (an existing pattern) and a definition whose hash is new for that pattern, it adds the next version, raises current_version and stores the evidence
//   (row D2b). A hash the pattern already has (any of its versions) adds no version: only a new evidence row is stored for that version (row D2c, PD-7).
//   kind is then taken from the pattern. Returns { id, version, hash, evidence_id, new_version }. Nothing is written when anything fails.
// Self-test: node registry.js --selftest
'use strict';
const { validateHypothesis, hypothesisHash } = require('./cascade-def');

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
  const v = validateHypothesis(c.definition);
  need(v.ok, `invalid definition: ${(v.errors || []).join('; ')}`);
  const e = c.evidence;
  need(obj(e), 'candidate needs evidence (a Draft has an evidence run)');
  need(obj(e.stats), 'evidence needs stats');
  need(text(e.stat_status), 'evidence needs a stat_status');
  need(e.run_id === undefined || e.run_id === null || Number.isSafeInteger(e.run_id), 'run_id must be a whole number');
  for (const k of ['missingness', 'time_summary']) need(e[k] === undefined || e[k] === null || obj(e[k]), `${k} must be an object`);
  need(e.sample_refs === undefined || e.sample_refs === null || Array.isArray(e.sample_refs), 'sample_refs must be a list');
  return { definition: v.definition, hash: hypothesisHash(c.definition) };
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

module.exports = { checkCandidate, saveDraft };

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
