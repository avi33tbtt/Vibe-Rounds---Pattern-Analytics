// VibeRounds Pattern Analytics: one FHIR resource -> column values for fhir_*_<batch> (row B1c, PD-3).
// Taken from the Case app server.js (52a724f). Tolerant on purpose: one odd value becomes null instead of failing a file.
'use strict';

const { ORG_TABLE } = require('./fhir-tables');

const stripRef = (r) => (typeof r === 'string' && r) ? r.replace(/^urn:uuid:/, '').replace(/^Patient\//, '') : null;
const cleanStr = (v) => (v === undefined || v === null) ? null : String(v).replace(/\u0000/g, '');
const safeDate = (v) => {
  if (!v) return null;
  const m = String(v).match(/^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/);
  if (!m) return null;
  const mm = m[2] || '01', dd = m[3] || '01';
  return (+mm >= 1 && +mm <= 12 && +dd >= 1 && +dd <= 31) ? `${m[1]}-${mm}-${dd}` : null;
};
const safeTs = (v) => {
  if (!v) return null;
  const d = safeDate(v); if (!d) return null;
  const t = String(v).match(/T(\d{2}:\d{2}(?::\d{2})?)/);
  return t ? `${d} ${t[1]}` : d;
};
const safeNum = (v) => { if (v === null || v === undefined || v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
const safeJson = (o) => JSON.stringify(o).replace(/\\u0000/g, '');

// Column order is the order of the values below; `upd` = columns refreshed when a resource id is imported again.
const DEFS = {
  organization: { tbl: ORG_TABLE,          ts: false, cols: ['fhir_resource_id','name','city','state','zip','phone','json_content','ingestion_batch_id'], upd: ['name','city','state','zip','phone','json_content'] },
  patient:      { tbl: 'fhir_patient',      ts: true,  cols: ['fhir_resource_id','fhir_resource_type','patient_id','gender','birth_date','address','json_content','ingestion_batch_id'], upd: ['gender','birth_date','address','json_content','ingestion_batch_id'] },
  diagnosis:    { tbl: 'fhir_diagnosis',    ts: true,  cols: ['fhir_resource_id','fhir_resource_type','patient_id','code','code_system','onset_date','json_content','ingestion_batch_id'], upd: ['patient_id','code','code_system','onset_date','json_content','ingestion_batch_id'] },
  observation:  { tbl: 'fhir_observation',  ts: true,  cols: ['fhir_resource_id','fhir_resource_type','patient_id','code','code_system','value','unit','effective_date','json_content','ingestion_batch_id'], upd: ['patient_id','code','code_system','value','unit','effective_date','json_content','ingestion_batch_id'] },
  medication:   { tbl: 'fhir_medication',   ts: true,  cols: ['fhir_resource_id','fhir_resource_type','patient_id','medication_code','prescribed_date','json_content','ingestion_batch_id'], upd: ['patient_id','medication_code','prescribed_date','json_content','ingestion_batch_id'] },
  encounter:    { tbl: 'fhir_encounter',    ts: true,  cols: ['fhir_resource_id','fhir_resource_type','patient_id','encounter_type','start_date','end_date','json_content','ingestion_batch_id'], upd: ['patient_id','encounter_type','start_date','end_date','json_content','ingestion_batch_id'] },
  procedure:    { tbl: 'fhir_procedure',    ts: true,  cols: ['fhir_resource_id','fhir_resource_type','patient_id','code','performed_date','json_content','ingestion_batch_id'], upd: ['patient_id','code','performed_date','json_content','ingestion_batch_id'] },
  immunization: { tbl: 'fhir_immunization', ts: true,  cols: ['fhir_resource_id','fhir_resource_type','patient_id','vaccine_code','occurrence_date','json_content','ingestion_batch_id'], upd: ['patient_id','vaccine_code','occurrence_date','json_content','ingestion_batch_id'] },
  allergy:      { tbl: 'fhir_allergy',      ts: true,  cols: ['fhir_resource_id','fhir_resource_type','patient_id','substance','reaction','severity','json_content','ingestion_batch_id'], upd: ['patient_id','substance','reaction','severity','json_content','ingestion_batch_id'] }
};

// One FHIR resource -> [defKey, values, counterName], or null for resource types the app does not store.
function mapResource(resource, resourceId, jsonContent, batchId) {
  const subj = () => stripRef(resource.subject?.reference) || stripRef(resource.patient?.reference) || 'unknown';
  switch (resource.resourceType) {
    case 'Organization': {
      const a = resource.address?.[0] || {};
      return ['organization', [resourceId, cleanStr(resource.name), cleanStr(a.city), cleanStr(a.state), cleanStr(a.postalCode), cleanStr(resource.telecom?.[0]?.value), jsonContent, batchId], 'organizations'];
    }
    case 'Patient':
      return ['patient', [resourceId, 'Patient', resourceId, resource.gender || 'unknown', safeDate(resource.birthDate), resource.address ? JSON.stringify(resource.address[0]) : null, jsonContent, batchId], 'patients'];
    case 'Condition':
      return ['diagnosis', [resourceId, 'Condition', subj(), resource.code?.coding?.[0]?.code || null, resource.code?.coding?.[0]?.system || null, safeTs(resource.onsetDateTime || resource.recordedDate), jsonContent, batchId], 'conditions'];
    case 'Observation':
      return ['observation', [resourceId, 'Observation', subj(), resource.code?.coding?.[0]?.code || null, resource.code?.coding?.[0]?.system || null,
        safeNum(resource.valueQuantity?.value ?? resource.valueInteger ?? resource.valueString), resource.valueQuantity?.unit || null, safeTs(resource.effectiveDateTime || resource.issued), jsonContent, batchId], 'observations'];
    case 'MedicationStatement':
    case 'MedicationRequest':
      return ['medication', [resourceId, resource.resourceType, subj(), cleanStr(resource.medicationCodeableConcept?.coding?.[0]?.code) || null, safeTs(resource.effectiveDateTime || resource.authoredOn), jsonContent, batchId], 'medications'];
    case 'Encounter':
      return ['encounter', [resourceId, 'Encounter', subj(), resource.class?.code || null, safeTs(resource.period?.start), safeTs(resource.period?.end), jsonContent, batchId], 'encounters'];
    case 'Procedure':
      return ['procedure', [resourceId, 'Procedure', subj(), resource.code?.coding?.[0]?.code || null, safeTs(resource.performedDateTime || resource.performedPeriod?.start), jsonContent, batchId], 'procedures'];
    case 'Immunization':
      return ['immunization', [resourceId, 'Immunization', stripRef(resource.patient?.reference) || stripRef(resource.subject?.reference) || 'unknown', resource.vaccineCode?.coding?.[0]?.code || null, safeTs(resource.occurrenceDateTime || resource.occurrenceString), jsonContent, batchId], 'immunizations'];
    case 'AllergyIntolerance':
      return ['allergy', [resourceId, 'AllergyIntolerance', resource.patient?.reference?.replace('Patient/', '') || null, resource.code?.coding?.[0]?.display || resource.code?.text || null,
        resource.reaction?.[0]?.manifestation?.[0]?.coding?.[0]?.display || null, resource.reaction?.[0]?.severity || null, jsonContent, batchId], 'allergies'];
    default: return null;
  }
}

module.exports = { DEFS, mapResource, safeDate, safeTs, safeNum, safeJson, cleanStr };
