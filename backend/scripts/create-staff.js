/* eslint-disable no-console */
// Links a hospital to MedShift360 and creates a staff login for it.
//
// Usage:
//   npm run staff:create -- --hospital <id> --email <email> --password <password> --name "<full name>"
//                           [--phone <10-digit mobile>] [--role staff|admin] [--beds general=40/31,icu=10/9]
//
// <id> is the hospital id shown in the app's URL (/hospital/<id>), e.g. node-123456 (OpenStreetMap)
// or nhd-19204 (National Hospital Directory). The hospital's details are fetched live.
// --beds sets the starting counts as category=total/occupied; staff can change them later in the dashboard.
const bcrypt = require('bcryptjs');
const supabase = require('../src/config/supabase');
const { unwrap } = require('../src/utils/db');
const { normalizeIndianMobile } = require('../src/utils/phone');
const hospitalService = require('../src/services/hospital.service');
const registry = require('../src/services/hospitalRegistry.service');

const BCRYPT_ROUNDS = 12;

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i].startsWith('--')) {
      args[argv[i].slice(2)] = argv[i + 1];
      i += 1;
    }
  }
  return args;
}

/** "general=40/31,icu=10/9" -> [{ category, total, occupied }] */
function parseBeds(spec) {
  if (!spec) return [];
  return spec.split(',').map((part) => {
    const match = /^(\w+)=(\d+)\/(\d+)$/.exec(part.trim());
    if (!match || !registry.BED_CATEGORIES[match[1]]) throw new Error(`Bad --beds entry "${part}". Use e.g. general=40/31,icu=10/9`);
    return { category: match[1], total: Number(match[2]), occupied: Number(match[3]) };
  });
}

/** Stores the hospital (from live data) and returns its row. */
async function linkHospital(externalId, { isDemo = false } = {}) {
  const place = await hospitalService.findPlace(externalId, null);
  if (!place) throw new Error(`Hospital ${externalId} was not found in the live data.`);
  // Only ever set the demo flag, so linking staff to a seeded demo hospital keeps its "Demo data" label
  return registry.upsertFromPlace(place, { acceptsBookings: true, ...(isDemo ? { isDemo: true } : {}) });
}

async function setBeds(hospitalId, beds) {
  for (const b of beds) {
    unwrap(
      await supabase.rpc('set_bed_inventory', {
        p_hospital: hospitalId,
        p_category: b.category,
        p_total: b.total,
        p_occupied: b.occupied,
        p_by: null,
      }),
    );
  }
}

/** Creates (or re-links) a hospital_staff user. */
async function createStaffUser({ hospitalId, email, password, name, phone, role = 'staff' }) {
  const normalizedPhone = phone ? normalizeIndianMobile(phone) : null;
  if (phone && !normalizedPhone) throw new Error('Phone must be a valid 10-digit Indian mobile number.');

  const existing = unwrap(await supabase.from('users').select('id, role').eq('email', email.toLowerCase()).maybeSingle());
  let userId = existing?.id;
  if (existing && existing.role !== 'hospital_staff') {
    throw new Error(`${email} is already registered as a ${existing.role}. Use a different email for the staff login.`);
  }
  if (!existing) {
    const user = unwrap(
      await supabase
        .from('users')
        .insert({
          full_name: name,
          email: email.toLowerCase(),
          phone: normalizedPhone,
          password_hash: await bcrypt.hash(password, BCRYPT_ROUNDS),
          role: 'hospital_staff',
          email_verified: true,
          phone_verified: Boolean(normalizedPhone),
        })
        .select('id')
        .single(),
    );
    userId = user.id;
  }
  unwrap(
    await supabase
      .from('hospital_staff')
      .upsert({ user_id: userId, hospital_id: hospitalId, staff_role: role }, { onConflict: 'user_id' }),
  );
  return userId;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  for (const required of ['hospital', 'email', 'password', 'name']) {
    if (!args[required]) throw new Error(`--${required} is required. See the usage at the top of scripts/create-staff.js`);
  }
  if (args.password.length < 8) throw new Error('Password must be at least 8 characters.');

  const hospital = await linkHospital(args.hospital);
  await setBeds(hospital.id, parseBeds(args.beds));
  await createStaffUser({
    hospitalId: hospital.id,
    email: args.email,
    password: args.password,
    name: args.name,
    phone: args.phone,
    role: args.role,
  });

  console.log(`\nHospital: ${hospital.name} (${hospital.external_id})`);
  console.log(`Staff login: ${args.email}  (log in with email + password in the app; it opens the staff dashboard)`);
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`Failed: ${err.message}`);
    process.exit(1);
  });
}

module.exports = { linkHospital, setBeds, createStaffUser, parseBeds };
