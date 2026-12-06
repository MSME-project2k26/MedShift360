/* eslint-disable no-console */
// Seeds DEMO bed data so bookings, emergencies and the staff dashboard can be tried before real
// hospitals join. It takes the nearest real hospitals from the live sources (OpenStreetMap and the
// National Hospital Directory), marks them as demo hospitals, gives them a realistic bed inventory,
// and creates one staff login for the nearest one.
//
// The bed numbers are generated, not real. Demo hospitals show a "Demo" label in the app.
// Run with BED_SIMULATOR=true on the API to make their counts change over time.
//
// Usage:
//   npm run seed:demo -- --lat 13.0827 --lng 80.2707 [--count 8] [--radius 10]
//                        [--staff-email staff@demo.medshift360.in] [--staff-password Demo@12345]
//   npm run seed:demo -- --remove        # removes all demo hospitals and their data
const supabase = require('../src/config/supabase');
const { unwrap } = require('../src/utils/db');
const hospitalService = require('../src/services/hospital.service');
const registry = require('../src/services/hospitalRegistry.service');
const { TYPICAL_BEDS } = require('../src/services/places/directoryPlace');
const { setBeds, createStaffUser } = require('./create-staff');

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (!argv[i].startsWith('--')) continue;
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) args[argv[i].slice(2)] = true;
    else {
      args[argv[i].slice(2)] = next;
      i += 1;
    }
  }
  return args;
}

// Share of a hospital's beds in each category
const MIX = { general: 0.55, icu: 0.1, oxygen: 0.1, emergency: 0.08, ventilator: 0.04, pediatric: 0.06, maternity: 0.07 };

const randomBetween = (min, max) => min + Math.random() * (max - min);

function inventoryFor(place) {
  const total = place.beds ?? TYPICAL_BEDS[place.facilityType] ?? Math.round(randomBetween(40, 200));
  return Object.entries(MIX).map(([category, share]) => {
    const beds = Math.max(category === 'general' ? 5 : 2, Math.round(total * share));
    // Busy but not full: 65-92% occupied
    const occupied = Math.min(beds - 1, Math.round(beds * randomBetween(0.65, 0.92)));
    return { category, total: beds, occupied };
  });
}

async function removeDemo() {
  const hospitals = unwrap(await supabase.from('hospitals').select('id, name').eq('is_demo', true));
  for (const h of hospitals) {
    const ids = [h.id];
    const staff = unwrap(await supabase.from('hospital_staff').select('user_id').in('hospital_id', ids));
    // Bookings / admissions reference the hospital; remove them first
    unwrap(await supabase.from('admissions').delete().in('hospital_id', ids));
    unwrap(await supabase.from('bookings').delete().in('hospital_id', ids));
    unwrap(await supabase.from('emergency_requests').update({ assigned_hospital_id: null }).in('assigned_hospital_id', ids));
    unwrap(await supabase.from('hospitals').delete().in('id', ids));
    if (staff.length) unwrap(await supabase.from('users').delete().in('id', staff.map((s) => s.user_id)));
    console.log(`Removed ${h.name}`);
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.remove) return removeDemo();

  const lat = Number(args.lat);
  const lng = Number(args.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw new Error('--lat and --lng are required (your city centre).');
  const count = Number(args.count ?? 8);
  const radiusKm = Number(args.radius ?? 10);

  const { hospitals } = await hospitalService.nearbyHospitals({
    lat, lng, radiusKm, type: 'all', emergencyOnly: false, limit: 100,
  });
  // Prefer hospitals that list an emergency department
  const picked = [...hospitals]
    .filter((h) => h.kind === 'hospital')
    .sort((a, b) => Number(b.emergency === true) - Number(a.emergency === true) || a.distanceKm - b.distanceKm)
    .slice(0, count)
    .sort((a, b) => a.distanceKm - b.distanceKm);
  if (!picked.length) throw new Error('No hospitals found there. Try a larger --radius.');

  const rows = [];
  for (const place of picked) {
    const row = await registry.upsertFromPlace(place, { acceptsBookings: true, isDemo: true });
    const beds = inventoryFor(place);
    await setBeds(row.id, beds);
    rows.push(row);
    const total = beds.reduce((n, b) => n + b.total, 0);
    const free = beds.reduce((n, b) => n + b.total - b.occupied, 0);
    console.log(`  ${place.name} (${place.id}, ${place.distanceKm} km): ${free} of ${total} beds free`);
  }

  const email = args['staff-email'] ?? 'staff@demo.medshift360.in';
  const password = args['staff-password'] ?? 'Demo@12345';
  await createStaffUser({ hospitalId: rows[0].id, email, password, name: 'Demo Staff', role: 'admin' });

  console.log(`\nSeeded ${rows.length} demo hospitals.`);
  console.log(`Staff dashboard login for ${rows[0].name}: ${email} / ${password}`);
  console.log('Remove all demo data with: npm run seed:demo -- --remove');
}

main().catch((err) => {
  console.error(`Failed: ${err.message}`);
  process.exit(1);
});
