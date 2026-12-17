// Row A5c tests: the schema bootstrap runner, with a stub pool. Run: node --test test/schema.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createSchema } = require('../schema.js');

const stubPool = (failOn) => {
  const sent = []; let released = 0;
  return { sent, released: () => released, async connect() {
    return { async query(sql) { sent.push(sql); if (failOn && sql.includes(failOn)) throw new Error('boom'); return { rows: [] }; }, release() { released++; } };
  } };
};
const T = (n) => `CREATE TABLE IF NOT EXISTS ${n} (id int)`;

test('steps run in registration order inside one locked transaction, repeatably', async () => {
  const s = createSchema(), pool = stubPool();
  s.register('one', T('pa_a'));
  s.register('two', [T('pa_b'), 'CREATE INDEX IF NOT EXISTS pa_b_i ON pa_b (id)']);
  assert.deepStrictEqual(await s.run(pool), ['one', 'two']);
  assert.strictEqual(pool.sent[0], 'BEGIN');
  assert.match(pool.sent[1], /pg_advisory_xact_lock/);
  assert.strictEqual(pool.sent[2], T('pa_a'));
  assert.strictEqual(pool.sent.at(-1), 'COMMIT');
  await s.run(pool);
  assert.strictEqual(pool.released(), 2);
});

test('a failing step rolls back, names the step and releases the client', async () => {
  const s = createSchema(), pool = stubPool('pa_b');
  s.register('one', T('pa_a'));
  s.register('two', T('pa_b'));
  await assert.rejects(s.run(pool), /step "two": boom/);
  assert.strictEqual(pool.sent.at(-1), 'ROLLBACK');
  assert.ok(!pool.sent.includes('COMMIT') && pool.released() === 1);
});

test('duplicate names, unrepeatable creates and data removal are refused', () => {
  const s = createSchema();
  s.register('one', T('pa_a'));
  assert.throws(() => s.register('one', T('pa_c')), /twice/);
  for (const bad of ['CREATE TABLE pa_c (id int)', 'CREATE UNIQUE INDEX i ON pa_a (id)', 'DROP TABLE pa_a', 'TRUNCATE pa_a', 'DELETE FROM pa_a']) {
    assert.throws(() => s.register(bad, bad), /IF NOT EXISTS|removes data/, bad);
  }
  s.register('trigger', 'CREATE OR REPLACE FUNCTION pa_f() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$');
  s.register('append-only', 'CREATE TRIGGER t BEFORE UPDATE OR DELETE OR TRUNCATE ON pa_a EXECUTE FUNCTION pa_f()');
});
