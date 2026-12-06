/**
 * Builds HL7 FHIR R4 Bundles describing a patient and their emergency or booking, for the
 * hospital's own system (HIS / CRM / EMR). Only standard resources and code systems are used
 * so any FHIR-capable system can import them.
 */

const crypto = require('node:crypto');

const urn = (id) => `urn:uuid:${id}`;

/** Stable UUID for a derived resource, e.g. the 2nd condition of a patient. */
function idFor(seed) {
  const h = crypto.createHash('sha1').update(seed).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
const V3_ACT = 'http://terminology.hl7.org/CodeSystem/v3-ActCode';
const V3_PRIORITY = 'http://terminology.hl7.org/CodeSystem/v3-ActPriority';
const MEDSHIFT = 'https://medshift360.in/fhir';

// Our priority 1-4 -> HL7 ActPriority
const PRIORITY = {
  1: { code: 'EM', display: 'emergency' },
  2: { code: 'UR', display: 'urgent' },
  3: { code: 'UR', display: 'urgent' },
  4: { code: 'R', display: 'routine' },
};

const DOC_TYPE = {
  lab_report: { code: '11502-2', display: 'Laboratory report' },
  prescription: { code: '57833-6', display: 'Prescription for medication' },
  discharge_summary: { code: '18842-5', display: 'Discharge summary' },
  scan: { code: '18748-4', display: 'Diagnostic imaging study' },
  vaccination: { code: '11369-6', display: 'History of Immunization' },
  other: { code: '34133-9', display: 'Summary of episode note' },
};

const GENDER = { male: 'male', female: 'female', other: 'other', prefer_not_to_say: 'unknown' };

function patientResource(record) {
  const p = record.patient;
  const identifier = [{ system: `${MEDSHIFT}/patient-id`, value: p.id }];
  if (p.abhaNumber) identifier.push({ system: 'https://healthid.abdm.gov.in', value: p.abhaNumber });
  const [given, ...rest] = p.fullName.split(' ');
  return {
    resourceType: 'Patient',
    id: p.id,
    identifier,
    name: [{ text: p.fullName, given: [given], family: rest.join(' ') || undefined }],
    telecom: [p.phone && { system: 'phone', value: p.phone, use: 'mobile' }, p.email && { system: 'email', value: p.email }].filter(Boolean),
    gender: GENDER[p.gender] ?? 'unknown',
    birthDate: p.dateOfBirth ?? undefined,
    address: p.address ? [{ text: p.address, city: p.city ?? undefined, state: p.state ?? undefined, postalCode: p.pincode ?? undefined, country: 'IN' }] : undefined,
    communication: p.preferredLanguage ? [{ language: { text: p.preferredLanguage } }] : undefined,
    contact: record.emergencyContacts.map((c) => ({
      relationship: [{ text: c.relationship }],
      name: { text: c.name },
      telecom: [{ system: 'phone', value: c.phone }],
    })),
    extension: p.bloodGroup ? [{ url: `${MEDSHIFT}/StructureDefinition/blood-group`, valueString: p.bloodGroup }] : undefined,
  };
}

/**
 * @param {object} args
 * @param {'emergency'|'booking'} args.kind
 * @param {object} args.record          records.healthRecord(patientId)
 * @param {object} args.request         emergency or booking view (toEmergency / toBooking)
 * @param {(docId: string) => string} args.documentUrl  signed download link for each document
 * @param {string} args.event           e.g. "emergency.assigned"
 */
function buildBundle({ kind, record, request, documentUrl, event }) {
  const patientId = record.patient.id;
  const patientRef = { reference: urn(patientId), display: record.patient.fullName };
  const encounterId = request.id;
  const entries = [];
  const add = (resource) => entries.push({ fullUrl: urn(resource.id), resource });

  add(patientResource(record));

  const encounter = {
    resourceType: 'Encounter',
    id: encounterId,
    identifier: [{ system: `${MEDSHIFT}/${kind}-reference`, value: request.reference }],
    status: kind === 'emergency' ? (request.status === 'admitted' ? 'in-progress' : request.status === 'cancelled' ? 'cancelled' : 'planned') : request.status === 'confirmed' ? 'planned' : request.status === 'cancelled' ? 'cancelled' : 'in-progress',
    class: kind === 'emergency' ? { system: V3_ACT, code: 'EMER', display: 'emergency' } : { system: V3_ACT, code: 'IMP', display: 'inpatient encounter' },
    priority: kind === 'emergency' ? { coding: [{ system: V3_PRIORITY, ...PRIORITY[request.priority] }], text: request.priorityLabel } : { coding: [{ system: V3_PRIORITY, code: 'EL', display: 'elective' }] },
    subject: patientRef,
    reasonCode: [{ text: kind === 'emergency' ? request.conditionLabel : request.reason }],
    serviceProvider: request.hospital ? { display: request.hospital.name } : undefined,
    period: { start: kind === 'emergency' ? request.createdAt : `${request.admissionDate}T09:00:00+05:30` },
    location: request.bedCategoryLabel ? [{ location: { display: `${request.bedCategoryLabel} bed (held)` } }] : undefined,
  };
  if (kind === 'emergency') {
    encounter.extension = [
      { url: `${MEDSHIFT}/StructureDefinition/pickup-location`, valueString: `${request.location.lat},${request.location.lng}${request.locationNote ? ` (${request.locationNote})` : ''}` },
      request.etaMinutes !== null && { url: `${MEDSHIFT}/StructureDefinition/eta-minutes`, valueInteger: request.etaMinutes },
    ].filter(Boolean);
  }
  add(encounter);

  // Triage findings reported with the emergency
  if (kind === 'emergency') {
    const findings = [
      ['Conscious and responding', request.isConscious],
      ['Difficulty breathing', request.breathingDifficulty],
      ['Severe bleeding', request.severeBleeding],
    ];
    findings.forEach(([text, value], i) =>
      add({
        resourceType: 'Observation',
        id: idFor(`${encounterId}:finding:${i}`),
        status: 'preliminary',
        category: [{ coding: [{ system: 'http://terminology.hl7.org/CodeSystem/observation-category', code: 'survey' }] }],
        code: { text },
        subject: patientRef,
        encounter: { reference: urn(encounterId) },
        valueBoolean: value,
      }),
    );
  }

  record.patient.chronicConditions.forEach((text, i) =>
    add({
      resourceType: 'Condition',
      id: idFor(`${patientId}:condition:${i}`),
      clinicalStatus: { coding: [{ system: 'http://terminology.hl7.org/CodeSystem/condition-clinical', code: 'active' }] },
      category: [{ coding: [{ system: 'http://terminology.hl7.org/CodeSystem/condition-category', code: 'problem-list-item' }] }],
      code: { text },
      subject: patientRef,
    }),
  );

  record.patient.allergies.forEach((text, i) =>
    add({
      resourceType: 'AllergyIntolerance',
      id: idFor(`${patientId}:allergy:${i}`),
      clinicalStatus: { coding: [{ system: 'http://terminology.hl7.org/CodeSystem/allergyintolerance-clinical', code: 'active' }] },
      code: { text },
      patient: patientRef,
    }),
  );

  record.patient.currentMedications.forEach((m, i) =>
    add({
      resourceType: 'MedicationStatement',
      id: idFor(`${patientId}:medication:${i}`),
      status: 'active',
      medicationCodeableConcept: { text: m.name },
      subject: patientRef,
      dosage: [{ text: [m.dosage, m.frequency, m.timing].filter(Boolean).join(', ') || undefined }],
    }),
  );

  record.documents.forEach((d) =>
    add({
      resourceType: 'DocumentReference',
      id: d.id,
      status: 'current',
      type: { coding: [{ system: 'http://loinc.org', ...DOC_TYPE[d.kind] }], text: d.kindLabel },
      subject: patientRef,
      date: d.createdAt,
      description: d.title,
      content: [{ attachment: { contentType: d.mimeType, url: documentUrl(d.id), size: d.sizeBytes, title: d.title, creation: d.documentDate ?? undefined } }],
      context: { encounter: [{ reference: urn(encounterId) }] },
    }),
  );

  return {
    resourceType: 'Bundle',
    id: `${encounterId}`,
    meta: { lastUpdated: new Date().toISOString(), tag: [{ system: `${MEDSHIFT}/event`, code: event }] },
    type: 'collection',
    timestamp: new Date().toISOString(),
    entry: entries.map((e) => ({ ...e, resource: JSON.parse(JSON.stringify(e.resource)) })), // drops undefined fields
  };
}

module.exports = { buildBundle, idFor, PRIORITY, DOC_TYPE };
