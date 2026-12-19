// VibeRounds Pattern Analytics: revalidation comparison table (row G2, plan §6 and §5.4, PD-7). Registered as one schema step after the pattern registry; every statement is safe to repeat.
// - pa_revalidation: one row per revalidated pattern version: the earlier evidence run (from_evidence), the new one (to_evidence), the classification and the from/to delta (masked numbers as saved).
//   Both evidence ids must belong to the SAME pattern and version (foreign keys on id, pattern, version), and they must differ.
// - Append-only like the reviews: UPDATE, DELETE and TRUNCATE are refused (pa_append_only from the registry). A row never touches pa_review_human: the earlier verification stays as it was (G3 decides the label).
// A database superuser can still drop the triggers (the same limit as the audit log).
// Self-test: node revalidation-schema.js --selftest
'use strict';

const CLASSES = Object.freeze(['remains_supported', 'weaker', 'unsupported', 'stronger_or_new_evidence', 'insufficient_data']);

const STATEMENTS = Object.freeze([
  // lets the table point at (evidence, pattern, version) together (the same index the reviews create)
  'CREATE UNIQUE INDEX IF NOT EXISTS pa_evidence_pin_idx ON pa_evidence (id, pattern_id, version)',
  `CREATE TABLE IF NOT EXISTS pa_revalidation (
     id bigserial PRIMARY KEY,
     pattern_id text NOT NULL,
     version integer NOT NULL,
     from_evidence bigint NOT NULL,
     to_evidence bigint NOT NULL,
     classification text NOT NULL CHECK (classification IN (${CLASSES.map((c) => `'${c}'`).join(', ')})),
     delta jsonb NOT NULL,
     created_at timestamptz NOT NULL DEFAULT now(),
     created_by text NOT NULL CHECK (created_by <> ''),
     CHECK (from_evidence <> to_evidence),
     FOREIGN KEY (from_evidence, pattern_id, version) REFERENCES pa_evidence (id, pattern_id, version),
     FOREIGN KEY (to_evidence, pattern_id, version) REFERENCES pa_evidence (id, pattern_id, version))`,
  'CREATE INDEX IF NOT EXISTS pa_revalidation_pattern_idx ON pa_revalidation (pattern_id, version, id)',
  'DROP TRIGGER IF EXISTS pa_revalidation_row ON pa_revalidation',
  'CREATE TRIGGER pa_revalidation_row BEFORE UPDATE OR DELETE ON pa_revalidation FOR EACH ROW EXECUTE FUNCTION pa_append_only()',
  'DROP TRIGGER IF EXISTS pa_revalidation_truncate ON pa_revalidation',
  'CREATE TRIGGER pa_revalidation_truncate BEFORE TRUNCATE ON pa_revalidation FOR EACH STATEMENT EXECUTE FUNCTION pa_append_only()'
]);

function register(schema) { schema.register('revalidation', [...STATEMENTS]); return schema; }   // after registry-schema: it needs pa_evidence and pa_append_only()

module.exports = { CLASSES, STATEMENTS, register };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  const { createSchema } = require('./schema');
  const { register: registerRegistry } = require('./registry-schema');
  const s = register(registerRegistry(createSchema()));        // passes the schema safety check (IF NOT EXISTS, nothing removes data)
  assert.throws(() => register(s), /twice/);
  const sql = STATEMENTS.join('\n');
  assert.ok(/CREATE TABLE IF NOT EXISTS pa_revalidation \(/.test(sql));
  for (const col of ['pattern_id', 'version', 'from_evidence', 'to_evidence', 'classification', 'delta', 'created_by']) assert.ok(new RegExp(`\\n\\s+${col} `).test(sql), col);
  assert.ok(sql.includes('pa_revalidation_row BEFORE UPDATE OR DELETE') && sql.includes('pa_revalidation_truncate BEFORE TRUNCATE'));
  assert.ok(sql.includes('CHECK (from_evidence <> to_evidence)') && (sql.match(/REFERENCES pa_evidence \(id, pattern_id, version\)/g) || []).length === 2);
  assert.deepStrictEqual([...CLASSES], [...require('./revalidate').CLASSES]);   // the table and the classifier agree
  console.log('revalidation-schema.js selftest: ok');
}
