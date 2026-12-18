// VibeRounds Pattern Analytics: pattern registry tables (row D1, plan §6, PD-4, PD-7). Registered as one schema step; every statement is safe to repeat.
// - pa_pattern: permanent identity, id PAT-000001 from a sequence. Only current_version may change, and only upward; DELETE and TRUNCATE are refused.
// - pa_pattern_version: one row per definition version. Append-only: UPDATE, DELETE and TRUNCATE are refused. Unique (pattern_id, version) and (pattern_id, definition_hash).
// - pa_evidence: one result of a pattern version in one run. Append-only. run_id has no foreign key yet: pa_run arrives with row C11 and Test Your Cascade has no run.
// A database superuser can still drop the triggers (the same limit as the audit log).
// Self-test: node registry-schema.js --selftest
'use strict';

const STATEMENTS = Object.freeze([
  'CREATE SEQUENCE IF NOT EXISTS pa_pattern_seq',
  `CREATE TABLE IF NOT EXISTS pa_pattern (
     id text PRIMARY KEY DEFAULT ('PAT-' || lpad(nextval('pa_pattern_seq')::text, 6, '0')),
     created_at timestamptz NOT NULL DEFAULT now(),
     created_by text NOT NULL,
     kind text NOT NULL CHECK (kind <> ''),
     current_version integer NOT NULL DEFAULT 1 CHECK (current_version >= 1))`,
  `CREATE TABLE IF NOT EXISTS pa_pattern_version (
     pattern_id text NOT NULL REFERENCES pa_pattern (id),
     version integer NOT NULL CHECK (version >= 1),
     definition jsonb NOT NULL,
     definition_hash text NOT NULL CHECK (definition_hash ~ '^[0-9a-f]{64}$'),
     title text NOT NULL,
     created_at timestamptz NOT NULL DEFAULT now(),
     created_by text NOT NULL,
     PRIMARY KEY (pattern_id, version),
     UNIQUE (pattern_id, definition_hash))`,
  `CREATE TABLE IF NOT EXISTS pa_evidence (
     id bigserial PRIMARY KEY,
     run_id bigint,
     pattern_id text NOT NULL,
     version integer NOT NULL,
     stats jsonb NOT NULL,
     stat_status text NOT NULL,
     missingness jsonb,
     time_summary jsonb,
     sample_refs jsonb,
     created_at timestamptz NOT NULL DEFAULT now(),
     FOREIGN KEY (pattern_id, version) REFERENCES pa_pattern_version (pattern_id, version))`,
  'CREATE INDEX IF NOT EXISTS pa_evidence_pattern_idx ON pa_evidence (pattern_id, version)',
  `CREATE OR REPLACE FUNCTION pa_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
     BEGIN RAISE EXCEPTION '% is append-only (PD-4, PD-7)', TG_TABLE_NAME; END $$`,
  `CREATE OR REPLACE FUNCTION pa_pattern_guard() RETURNS trigger LANGUAGE plpgsql AS $$
     BEGIN
       IF TG_OP = 'UPDATE' AND NEW.id = OLD.id AND NEW.created_at = OLD.created_at AND NEW.created_by = OLD.created_by
          AND NEW.kind = OLD.kind AND NEW.current_version > OLD.current_version THEN RETURN NEW; END IF;
       RAISE EXCEPTION 'pa_pattern keeps its history: only current_version may rise (PD-4)';
     END $$`,
  'DROP TRIGGER IF EXISTS pa_pattern_guard_row ON pa_pattern',
  'CREATE TRIGGER pa_pattern_guard_row BEFORE UPDATE OR DELETE ON pa_pattern FOR EACH ROW EXECUTE FUNCTION pa_pattern_guard()',
  'DROP TRIGGER IF EXISTS pa_pattern_guard_truncate ON pa_pattern',
  'CREATE TRIGGER pa_pattern_guard_truncate BEFORE TRUNCATE ON pa_pattern FOR EACH STATEMENT EXECUTE FUNCTION pa_pattern_guard()',
  ...['pa_pattern_version', 'pa_evidence'].flatMap((t) => [
    `DROP TRIGGER IF EXISTS ${t}_row ON ${t}`,
    `CREATE TRIGGER ${t}_row BEFORE UPDATE OR DELETE ON ${t} FOR EACH ROW EXECUTE FUNCTION pa_append_only()`,
    `DROP TRIGGER IF EXISTS ${t}_truncate ON ${t}`,
    `CREATE TRIGGER ${t}_truncate BEFORE TRUNCATE ON ${t} FOR EACH STATEMENT EXECUTE FUNCTION pa_append_only()`
  ])
]);

function register(schema) { schema.register('pattern-registry', [...STATEMENTS]); return schema; }

module.exports = { STATEMENTS, register };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  const { createSchema } = require('./schema');
  const s = register(createSchema());                         // passes the schema safety check (IF NOT EXISTS, nothing removes data)
  assert.throws(() => register(s), /twice/);
  const sql = STATEMENTS.join('\n');
  for (const t of ['pa_pattern', 'pa_pattern_version', 'pa_evidence']) assert.ok(new RegExp(`CREATE TABLE IF NOT EXISTS ${t} \\(`).test(sql), t);
  assert.ok(/'PAT-' \|\| lpad\(nextval\('pa_pattern_seq'\)::text, 6, '0'\)/.test(sql));
  for (const t of ['pa_pattern_version', 'pa_evidence']) assert.ok(sql.includes(`${t}_row BEFORE UPDATE OR DELETE`) && sql.includes(`${t}_truncate BEFORE TRUNCATE`), t);
  console.log('registry-schema.js selftest: ok');
}
