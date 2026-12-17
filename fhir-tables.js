// VibeRounds Pattern Analytics: the fhir_*_<batch> table shape (row B1b, PD-3).
// Taken from the Case app server.js (52a724f) so one imported batch reads the same in every VibeRounds app.
'use strict';

// PostgreSQL cuts identifiers at 63 bytes without a warning; the longest name built from a suffix is 33 + suffix.
const MAX_SUFFIX = 30;
// Lower-cased because PostgreSQL stores unquoted table names in lower case (same rule as the other VibeRounds apps).
const sanitizeBatchId = (v) => String(v == null ? '' : v).replace(/[^a-zA-Z0-9]/g, '_').replace(/^_+|_+$/g, '').toLowerCase();
const validSuffix = (s) => typeof s === 'string' && s.length > 0 && s.length <= MAX_SUFFIX && /^[a-z0-9_]+$/.test(s);
// `emr` and `emr_<n>` belong to the EMR feed: this app never imports into them.
const isReservedSuffix = (s) => /^emr(_\d+)?$/.test(String(s));

const FHIR_TABLES = [
  { type: 'patient',      tbl: 'fhir_patient',      res: 'Patient',            extra: 'gender VARCHAR(50), birth_date DATE, address JSONB', idx: [] },
  { type: 'encounter',    tbl: 'fhir_encounter',    res: 'Encounter',          extra: 'encounter_type VARCHAR(50), start_date TIMESTAMP, end_date TIMESTAMP', idx: [] },
  { type: 'observation',  tbl: 'fhir_observation',  res: 'Observation',        extra: 'code VARCHAR(50), code_system VARCHAR(255), value NUMERIC, unit VARCHAR(50), effective_date TIMESTAMP', idx: ['code'] },
  { type: 'diagnosis',    tbl: 'fhir_diagnosis',    res: 'Condition',          extra: 'code VARCHAR(50), code_system VARCHAR(255), onset_date DATE', idx: ['code'] },
  { type: 'procedure',    tbl: 'fhir_procedure',    res: 'Procedure',          extra: 'code VARCHAR(50), performed_date TIMESTAMP', idx: [] },
  { type: 'immunization', tbl: 'fhir_immunization', res: 'Immunization',       extra: 'vaccine_code VARCHAR(50), occurrence_date TIMESTAMP', idx: [] },
  { type: 'medication',   tbl: 'fhir_medication',   res: 'MedicationStatement', extra: 'medication_code VARCHAR(50), prescribed_date TIMESTAMP', idx: [] },
  { type: 'allergy',      tbl: 'fhir_allergy',      res: 'AllergyIntolerance', extra: 'substance VARCHAR(255), reaction VARCHAR(255), severity VARCHAR(50)', idx: [] }
];
const ORG_TABLE = 'fhir_organization';
const BATCH_TABLE_TYPES = [...FHIR_TABLES.map(t => t.type), 'organization'];

const tableDdl = (t, sfx) => `CREATE TABLE IF NOT EXISTS ${t.tbl}${sfx ? '_' + sfx : ''} (
  id SERIAL PRIMARY KEY,
  fhir_resource_id VARCHAR(255) UNIQUE NOT NULL,
  fhir_resource_type VARCHAR(50) NOT NULL DEFAULT '${t.res}',
  patient_id VARCHAR(255) NOT NULL,
  ${t.extra},
  json_content JSONB,
  imported_at TIMESTAMP DEFAULT NOW(),
  ingestion_batch_id VARCHAR(255)
);`;
const orgDdl = (sfx) => `CREATE TABLE IF NOT EXISTS ${ORG_TABLE}_${sfx} (
  id SERIAL PRIMARY KEY, fhir_resource_id VARCHAR(255) UNIQUE NOT NULL, name TEXT, city VARCHAR(255),
  state VARCHAR(50), zip VARCHAR(20), phone VARCHAR(50), json_content JSONB, ingestion_batch_id VARCHAR(255));`;
// One index name per table (the cohort app reused one name for every table, so most tables silently got no patient_id index).
const indexDdl = (t, sfx) => {
  const tbl = `${t.tbl}${sfx ? '_' + sfx : ''}`;
  const nm = (col) => `idx_fhir_${sfx ? sfx + '_' : ''}${t.type}_${col}`;
  return [`CREATE INDEX IF NOT EXISTS ${nm('patient_id')} ON ${tbl}(patient_id);`,
    `CREATE INDEX IF NOT EXISTS ${nm('batch')} ON ${tbl}(ingestion_batch_id);`,
    ...t.idx.map(c => `CREATE INDEX IF NOT EXISTS ${nm(c)} ON ${tbl}(${c});`)].join('\n');
};
const batchDdl = (sfx) => [...FHIR_TABLES.map(t => tableDdl(t, sfx) + '\n' + indexDdl(t, sfx)), orgDdl(sfx)];

// The suffix goes into SQL text, so it is checked here again whatever the caller did.
function ddlFor(suffix) {
  if (!validSuffix(suffix)) throw new Error('Invalid batch id');
  return batchDdl(suffix);
}

module.exports = { MAX_SUFFIX, FHIR_TABLES, ORG_TABLE, sanitizeBatchId, validSuffix, isReservedSuffix, ddlFor };
