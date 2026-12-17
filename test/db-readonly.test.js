// Row A5b tests: the read-only check and db-readonly.sql, with a stub database. Run: node --test test/db-readonly.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { verifyReadonly, checkReadonlyRole, lockReadonlyRole, SENSITIVE_TABLES } = require('../db.js');

// answers by the shape of the query
const stub = ({ superuser = false, create = false, writable = [], readable = [] } = {}) => {
  const sent = [];
  return { sent, async query(sql) {
    sent.push(sql);
    if (sql.includes('rolsuper')) return { rows: [{ who: 'ro', rolsuper: superuser, can_create: create }] };
    if (sql.includes("'INSERT, UPDATE, DELETE, TRUNCATE'")) return { rows: writable.map((name) => ({ name })) };
    if (sql.includes('ANY($1)')) return { rows: readable.map((name) => ({ name })) };
    if (sql.includes('to_regclass')) return { rows: [{ ok: true }] };
    return { rows: [{}] };
  } };
};

test('a role that only reads passes; each kind of excess is reported', async () => {
  assert.deepStrictEqual(await checkReadonlyRole(stub()), []);
  for (const [bad, msg] of [[{ superuser: true }, /superuser/], [{ create: true }, /create objects/], [{ writable: ['t'] }, /write to: t/], [{ readable: ['users'] }, /read: users/]]) {
    assert.match((await checkReadonlyRole(stub(bad))).join(), msg);
  }
});

test('start-up fails when required, warns when not', async () => {
  const pools = (required) => ({ pool: stub(), readonly: stub({ create: true }), isolated: true, required });
  await assert.rejects(verifyReadonly(pools(true)), /not safe/);
  const warnings = [];
  await verifyReadonly(pools(false), { warn: (m) => warnings.push(m) });
  assert.strictEqual(warnings.length, 1);
});

test('the lock revokes every sensitive table and refuses an odd role name', async () => {
  const db = stub();
  await lockReadonlyRole(db);
  for (const t of SENSITIVE_TABLES) assert.ok(db.sent.includes(`REVOKE ALL ON public.${t} FROM pa_readonly`), t);
  await assert.rejects(lockReadonlyRole(db, 'x; DROP TABLE users'), /bad role/);
});

test('db-readonly.sql grants SELECT only and names the same sensitive tables', () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'db-readonly.sql'), 'utf8').replace(/--.*$/gm, '');
  assert.ok(!/GRANT\s+(ALL|INSERT|UPDATE|DELETE|TRUNCATE|CREATE)\b/i.test(sql));
  for (const t of SENSITIVE_TABLES) assert.ok(sql.includes(`'${t}'`), t);
  assert.match(sql, /default_transaction_read_only = on/);
});
