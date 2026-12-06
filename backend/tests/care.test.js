require('./setupEnv');
const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../src/app');
const { triage } = require('../src/services/triage');
const { tidyName, toDirectoryPlace, mergeWithDirectory, similarNames, parseDirectoryId } = require('../src/services/places/directoryPlace');
const { compositionKey } = require('../src/services/medicine.service');
const { holdExpiry, todayInIndia, validateAdmissionDate } = require('../src/services/booking.service');
const { toAvailability } = require('../src/services/hospitalRegistry.service');
const { estimate } = require('../src/services/routing.service');
const schemas = require('../src/validators/care.schemas');

// Rules for bookings, emergencies, directory hospitals and medicines. Nothing here calls the
// network or the database.

// ---------------- Triage ----------------

test('triage: life-threatening signs are always critical', () => {
  assert.equal(triage({ condition: 'chest_pain' }).priority, 1);
  assert.equal(triage({ condition: 'other', isConscious: false }).priority, 1);
  assert.equal(triage({ condition: 'high_fever', breathingDifficulty: true }).priority, 1);
  assert.equal(triage({ condition: 'fall', severeBleeding: true }).priority, 1);
});

test('triage: seniors and young children move up one level', () => {
  assert.equal(triage({ condition: 'high_fever' }).priority, 3);
  assert.equal(triage({ condition: 'high_fever', age: 72 }).priority, 2);
  assert.equal(triage({ condition: 'high_fever', age: 3 }).priority, 2);
  assert.equal(triage({ condition: 'high_fever', age: 3 }).bedCategories[0], 'pediatric');
  assert.equal(triage({ condition: 'chest_pain', age: 80 }).priority, 1);
});

test('triage: bed types follow the condition', () => {
  assert.equal(triage({ condition: 'pregnancy' }).bedCategories[0], 'maternity');
  assert.equal(triage({ condition: 'breathing' }).bedCategories[0], 'oxygen');
  assert.ok(triage({ condition: 'accident' }).bedCategories.includes('general'));
  // unknown conditions fall back to "other"
  assert.equal(triage({ condition: 'nonsense' }).priority, 4);
  // no duplicates
  const beds = triage({ condition: 'breathing', breathingDifficulty: true }).bedCategories;
  assert.equal(beds.length, new Set(beds).size);
});

// ---------------- National Hospital Directory ----------------

const directoryFeature = {
  objectid: 19204,
  health_facility_name: 'RAJIVGANDHI GOVT.GENERAL HOSPITAL  MCH',
  address: 'General Hospital Rd',
  street: 'Park Town',
  locality: 'Central',
  posatalcode: '600003',
  landline_number: '',
  facility_type: 'Medical Colleges Hospital',
  state_name: 'Tamil Nadu',
  district_name: 'Chennai',
  lat: 13.081089,
  lon: 80.277719,
};

test('directory names are tidied', () => {
  assert.equal(tidyName('RAJIVGANDHI GOVT.GENERAL HOSPITAL  MCH'), 'Rajivgandhi Govt. General Hospital MCH');
  assert.equal(tidyName('GOVT. HOSPITAL OF THORACIC MEDICINE'), 'Govt. Hospital of Thoracic Medicine');
  assert.equal(tidyName('PHC KOLATHUR'), 'PHC Kolathur');
});

test('directory features become government places with the API shape', () => {
  const place = toDirectoryPlace(directoryFeature, { lat: 13.0827, lng: 80.2757 });
  assert.equal(place.id, 'nhd-19204');
  assert.equal(place.ownership, 'government');
  assert.equal(place.source, 'nhd');
  assert.equal(place.emergency, true);
  assert.equal(place.phone, null);
  assert.equal(place.pincode, '600003');
  assert.ok(place.distanceKm < 1);
  assert.equal(parseDirectoryId('nhd-19204'), 19204);
  assert.equal(parseDirectoryId('node-19204'), null);
  assert.equal(toDirectoryPlace({ ...directoryFeature, lat: 0 }, null), null);
});

test('directory hospitals already on OpenStreetMap are not listed twice', () => {
  const gov = toDirectoryPlace(directoryFeature, null);
  const osmSame = { ...gov, id: 'way-1', source: 'osm', name: 'Rajiv Gandhi Government General Hospital', location: { lat: 13.0822, lng: 80.2779 } };
  const osmOther = { ...gov, id: 'way-2', source: 'osm', name: 'Apollo Hospital', location: { lat: 13.0822, lng: 80.2779 } };
  assert.ok(similarNames(osmSame.name, gov.name));
  assert.equal(mergeWithDirectory([osmSame], [gov]).length, 1);
  // A different hospital ~120 m away with a different name is kept
  assert.equal(mergeWithDirectory([osmOther], [gov]).length, 2);
});

// ---------------- Beds and bookings ----------------

test('availability sums categories and never goes negative', () => {
  const a = toAvailability([
    { category: 'icu', total: 10, occupied: 8, reserved: 1, updated_at: '2026-01-01T00:00:00Z' },
    { category: 'general', total: 50, occupied: 50, reserved: 0, updated_at: '2026-01-02T00:00:00Z' },
  ]);
  assert.deepEqual(a.totals, { total: 60, occupied: 58, reserved: 1, available: 1 });
  assert.equal(a.categories[0].category, 'general'); // fixed display order
  assert.equal(a.updatedAt, '2026-01-02T00:00:00Z');
});

test('booking hold: today starts now, later dates start at 9 am IST', () => {
  const now = new Date('2026-03-10T06:00:00Z'); // 11:30 IST
  const today = holdExpiry('2026-03-10', now);
  assert.equal(today.getTime() - now.getTime(), 6 * 3600 * 1000);
  const later = holdExpiry('2026-03-12', now);
  assert.equal(later.toISOString(), '2026-03-12T09:30:00.000Z'); // 09:00 IST + 6 h = 15:00 IST
});

test('admission date must be within the next 3 days (IST)', () => {
  const now = new Date('2026-03-10T20:00:00Z'); // already 11 March in India
  assert.equal(todayInIndia(now), '2026-03-11');
  assert.throws(() => validateAdmissionDate('2026-03-10', now), /between today/);
  assert.doesNotThrow(() => validateAdmissionDate('2026-03-11', now));
  assert.doesNotThrow(() => validateAdmissionDate('2026-03-14', now));
  assert.throws(() => validateAdmissionDate('2026-03-15', now), /between today/);
});

test('booking and emergency inputs are validated', () => {
  assert.equal(
    schemas.createBooking.safeParse({ hospitalId: 'node-1', bedCategory: 'icu', reason: 'Surgery', admissionDate: '2026-01-01' }).success,
    true,
  );
  assert.equal(schemas.createBooking.safeParse({ hospitalId: 'node-1', bedCategory: 'luxury', reason: 'x', admissionDate: '1' }).success, false);
  const em = schemas.createEmergency.parse({ lat: 13, lng: 80, condition: 'stroke' });
  assert.equal(em.isConscious, true);
  assert.equal(schemas.createEmergency.safeParse({ lat: 13, lng: 80, condition: 'bored' }).success, false);
  assert.equal(schemas.setBeds.safeParse({ beds: [{ category: 'icu', total: 5, occupied: 6 }] }).success, false);
  assert.equal(schemas.assistantChat.safeParse({ messages: [{ role: 'assistant', content: 'hi' }] }).success, false);
});

// ---------------- Medicines and routing ----------------

test('composition key ignores strengths and order', () => {
  assert.equal(compositionKey('Amoxycillin  (500mg)  + Clavulanic Acid (125mg)'), 'amoxycillin+clavulanic acid');
  assert.equal(compositionKey('Clavulanic Acid (62.5mg) + Amoxycillin (250mg)'), 'amoxycillin+clavulanic acid');
  assert.equal(compositionKey(''), null);
});

test('route estimate is used when the routing service is down', () => {
  const r = estimate({ lat: 13.0827, lng: 80.2757 }, { lat: 12.9941, lng: 80.1709 });
  assert.equal(r.estimated, true);
  assert.ok(r.distanceKm > 19 && r.distanceKm < 22, String(r.distanceKm));
  assert.ok(r.durationMinutes >= 38 && r.durationMinutes <= 44, String(r.durationMinutes));
});

// ---------------- Auth guards on the new routes ----------------

let server;
let baseUrl;
test.before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;
});
test.after(() => server.close());

test('new endpoints require login', async () => {
  for (const [method, path] of [
    ['GET', '/users/me/bookings'],
    ['POST', '/users/me/emergencies'],
    ['GET', '/staff/dashboard'],
    ['GET', '/medicines/search?q=para'],
    ['GET', '/notifications'],
    ['GET', '/events'],
    ['POST', '/users/me/assistant/chat'],
  ]) {
    const res = await fetch(`${baseUrl}${path}`, { method });
    assert.equal(res.status, 401, `${method} ${path}`);
  }
});
