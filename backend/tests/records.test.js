require('./setupEnv');
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { sniffMime } = require('../src/services/records.service');
const { buildBundle, idFor } = require('../src/services/fhir');
const { sign, documentUrl } = require('../src/services/integration.service');
const schemas = require('../src/validators/care.schemas');

// Medical records, the FHIR bundle sent to hospital systems, and signing. No network or database.

test('uploads are identified by their content, not their name', () => {
  assert.equal(sniffMime(Buffer.from('%PDF-1.7\n%âãÏÓ\n1 0 obj')), 'application/pdf');
  assert.equal(sniffMime(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])), 'image/png');
  assert.equal(sniffMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])), 'image/jpeg');
  assert.equal(sniffMime(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')])), 'image/webp');
  assert.equal(sniffMime(Buffer.from('<html><script>alert(1)</script>')), null);
  assert.equal(sniffMime(Buffer.from('MZ')), null);
});

const record = {
  patient: {
    id: '11111111-1111-4111-8111-111111111111',
    fullName: 'Lakshmi Devi',
    phone: '+919876500011',
    email: null,
    dateOfBirth: '1952-04-10',
    gender: 'female',
    bloodGroup: 'B+',
    address: 'Chennai, Tamil Nadu, 600003',
    city: 'Chennai',
    state: 'Tamil Nadu',
    pincode: '600003',
    chronicConditions: ['Diabetes', 'Hypertension'],
    allergies: ['Penicillin'],
    currentMedications: [{ name: 'Metformin', dosage: '500 mg', frequency: 'twice daily' }],
    abhaNumber: '12345678901234',
    preferredLanguage: 'ta',
  },
  emergencyContacts: [{ name: 'Arun Kumar', relationship: 'Son', phone: '+919876500012', isPrimary: true }],
  documents: [
    { id: '22222222-2222-4222-8222-222222222222', kind: 'lab_report', kindLabel: 'Lab report', title: 'HbA1c', documentDate: '2026-11-28', mimeType: 'application/pdf', sizeBytes: 5000, createdAt: '2026-12-01T00:00:00Z' },
  ],
};

const emergency = {
  id: '33333333-3333-4333-8333-333333333333',
  reference: 'EM-ABC123',
  status: 'assigned',
  priority: 1,
  priorityLabel: 'Critical',
  conditionLabel: 'Chest pain / heart attack',
  isConscious: true,
  breathingDifficulty: true,
  severeBleeding: false,
  location: { lat: 13.08, lng: 80.27 },
  locationNote: 'Gate 2',
  etaMinutes: 7,
  bedCategoryLabel: 'ICU',
  createdAt: '2026-12-06T10:00:00Z',
  hospital: { name: 'Meta Hospital' },
};

test('FHIR bundle carries the patient, emergency and reports with standard codes', () => {
  const bundle = buildBundle({ kind: 'emergency', record, request: emergency, event: 'emergency.assigned', documentUrl: (id) => `https://api.example/doc/${id}` });
  assert.equal(bundle.resourceType, 'Bundle');
  assert.equal(bundle.type, 'collection');
  const byType = (t) => bundle.entry.map((e) => e.resource).filter((r) => r.resourceType === t);

  const [patient] = byType('Patient');
  assert.equal(patient.gender, 'female');
  assert.equal(patient.birthDate, '1952-04-10');
  assert.ok(patient.identifier.some((i) => i.system === 'https://healthid.abdm.gov.in' && i.value === '12345678901234'));
  assert.equal(patient.contact[0].name.text, 'Arun Kumar');

  const [encounter] = byType('Encounter');
  assert.equal(encounter.class.code, 'EMER');
  assert.equal(encounter.priority.coding[0].code, 'EM');
  assert.equal(encounter.identifier[0].value, 'EM-ABC123');

  assert.equal(byType('Observation').length, 3);
  assert.deepEqual(byType('Condition').map((c) => c.code.text), ['Diabetes', 'Hypertension']);
  assert.equal(byType('AllergyIntolerance')[0].code.text, 'Penicillin');
  assert.equal(byType('MedicationStatement')[0].medicationCodeableConcept.text, 'Metformin');

  const [doc] = byType('DocumentReference');
  assert.equal(doc.type.coding[0].system, 'http://loinc.org');
  assert.equal(doc.content[0].attachment.url, 'https://api.example/doc/22222222-2222-4222-8222-222222222222');

  // Every fullUrl is a valid urn:uuid, and no field is left undefined
  for (const e of bundle.entry) assert.match(e.fullUrl, /^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  assert.ok(!JSON.stringify(bundle).includes('undefined'));
  // Aadhaar is never sent
  assert.ok(!/aadhaar/i.test(JSON.stringify(bundle)));
});

test('derived resource ids are stable UUIDs', () => {
  assert.equal(idFor('a'), idFor('a'));
  assert.notEqual(idFor('a'), idFor('b'));
  assert.match(idFor('x'), /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('deliveries are signed so the hospital can verify them', () => {
  const body = '{"resourceType":"Bundle"}';
  const expected = crypto.createHmac('sha256', 'whsec_test').update(`1700000000.${body}`).digest('hex');
  assert.equal(sign('whsec_test', `1700000000.${body}`), expected);
});

test('document links are signed and expire', () => {
  const url = new URL(documentUrl('22222222-2222-4222-8222-222222222222', '44444444-4444-4444-8444-444444444444'));
  assert.match(url.pathname, /\/integrations\/documents\/22222222-2222-4222-8222-222222222222$/);
  assert.match(url.searchParams.get('sig'), /^[0-9a-f]{64}$/);
  assert.ok(Number(url.searchParams.get('exp')) > Date.now() / 1000);
  assert.equal(schemas.signedLink.safeParse(Object.fromEntries(url.searchParams)).success, true);
});

test('record sharing consent defaults to yes and can be turned off', () => {
  assert.equal(schemas.createEmergency.parse({ lat: 13, lng: 80, condition: 'stroke' }).shareRecords, true);
  assert.equal(schemas.createEmergency.parse({ lat: 13, lng: 80, condition: 'stroke', shareRecords: false }).shareRecords, false);
  assert.equal(schemas.documentUpload.safeParse({ kind: 'lab_report', title: 'HbA1c' }).success, true);
  assert.equal(schemas.documentUpload.safeParse({ kind: 'selfie', title: 'x' }).success, false);
  assert.equal(schemas.integrationConfig.safeParse({ endpointUrl: 'not a url' }).success, false);
});
