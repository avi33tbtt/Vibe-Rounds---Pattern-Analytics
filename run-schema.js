// VibeRounds Pattern Analytics: run record table (row C11a, plan §6, PD-11). Registered as one schema step after the registry; every statement is safe to repeat.
// - pa_run: one discovery or revalidation run. Columns as in plan §6: batches, dataset_version (hash and counts), algorithm, algo_version, params, n_tests, started_at, finished_at, run_by, kind.
// - A run is inserted when it starts (n_tests and finished_at empty). One update is allowed, once: it sets n_tests and finished_at and changes nothing else. DELETE and TRUNCATE are refused, so a run record is never lost or rewritten.
// - pa_evidence.run_id (made by the registry without a foreign key, row D1) now points at pa_run. Evidence with no run (Test Your Cascade) keeps run_id empty.
// A database superuser can still drop the triggers (the same limit as the audit log).
// Self-test: node run-schema.js --selftest
'use strict';

const STATEMENTS = Object.freeze([
  `CREATE TABLE IF NOT EXISTS pa_run (
     id bigserial PRIMARY KEY,
     kind text NOT NULL CHECK (kind IN ('discovery', 'revalidation')),
     batches jsonb NOT NULL CHECK (jsonb_typeof(batches) = 'array' AND jsonb_array_length(batches) >= 1),
     dataset_version jsonb NOT NULL,
     algorithm text NOT NULL CHECK (algorithm <> ''),
     algo_version text NOT NULL CHECK (algo_version <> ''),
     params jsonb NOT NULL,
     n_tests integer CHECK (n_tests >= 0),
     started_at timestamptz NOT NULL DEFAULT now(),
     finished_at timestamptz,
     run_by text NOT NULL CHECK (run_by <> ''),
     CHECK ((finished_at IS NULL) = (n_tests IS NULL)),
     CHECK (finished_at IS NULL OR finished_at >= started_at))`,
  'CREATE INDEX IF NOT EXISTS pa_run_started_idx ON pa_run (started_at DESC)',
  `CREATE OR REPLACE FUNCTION pa_run_guard() RETURNS trigger LANGUAGE plpgsql AS $$
     BEGIN
       IF TG_OP = 'UPDATE' THEN
         IF OLD.finished_at IS NULL AND NEW.finished_at IS NOT NULL AND NEW.n_tests IS NOT NULL
            AND NEW.id = OLD.id AND NEW.kind = OLD.kind AND NEW.batches = OLD.batches AND NEW.dataset_version = OLD.dataset_version
            AND NEW.algorithm = OLD.algorithm AND NEW.algo_version = OLD.algo_version AND NEW.params = OLD.params
            AND NEW.started_at = OLD.started_at AND NEW.run_by = OLD.run_by THEN RETURN NEW; END IF;
       END IF;
       RAISE EXCEPTION 'pa_run keeps its record: one update may set n_tests and finished_at, nothing else (PD-11)';
     END $$`,
  'DROP TRIGGER IF EXISTS pa_run_guard_row ON pa_run',
  'CREATE TRIGGER pa_run_guard_row BEFORE UPDATE OR DELETE ON pa_run FOR EACH ROW EXECUTE FUNCTION pa_run_guard()',
  'DROP TRIGGER IF EXISTS pa_run_guard_truncate ON pa_run',
  'CREATE TRIGGER pa_run_guard_truncate BEFORE TRUNCATE ON pa_run FOR EACH STATEMENT EXECUTE FUNCTION pa_run_guard()',
  `DO $$ BEGIN
     IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pa_evidence_run_fk') THEN
       ALTER TABLE pa_evidence ADD CONSTRAINT pa_evidence_run_fk FOREIGN KEY (run_id) REFERENCES pa_run (id);
     END IF;
   END $$`
]);

function register(schema) { schema.register('run-record', [...STATEMENTS]); return schema; }   // after registry-schema: it needs pa_evidence

module.exports = { STATEMENTS, register };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  const { createSchema } = require('./schema');
  const { register: registerRegistry } = require('./registry-schema');
  const s = register(registerRegistry(createSchema()));        // passes the schema safety check (IF NOT EXISTS, nothing removes data)
  assert.throws(() => register(s), /twice/);
  const sql = STATEMENTS.join('\n');
  assert.ok(/CREATE TABLE IF NOT EXISTS pa_run \(/.test(sql));
  for (const col of ['kind', 'batches', 'dataset_version', 'algorithm', 'algo_version', 'params', 'n_tests', 'started_at', 'finished_at', 'run_by']) assert.ok(new RegExp(`\\n\\s+${col} `).test(sql), col);
  assert.ok(sql.includes('pa_run_guard_row BEFORE UPDATE OR DELETE') && sql.includes('pa_run_guard_truncate BEFORE TRUNCATE'));
  assert.ok(sql.includes('FOREIGN KEY (run_id) REFERENCES pa_run (id)') && sql.includes("(finished_at IS NULL) = (n_tests IS NULL)"));
  console.log('run-schema.js selftest: ok');
}
