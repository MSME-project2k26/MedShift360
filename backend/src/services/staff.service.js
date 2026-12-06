const supabase = require('../config/supabase');
const ApiError = require('../utils/ApiError');
const { unwrap } = require('../utils/db');
const registry = require('./hospitalRegistry.service');
const bookingService = require('./booking.service');
const emergencyService = require('./emergency.service');
const inbox = require('./inbox.service');
const realtime = require('./realtime.service');
const integration = require('./integration.service');

/** Adds the latest hospital-system delivery (or null) to each request. */
async function withSync(kind, items) {
  const sync = await integration.statusFor(kind, items.map((i) => i.id)).catch(() => new Map());
  return items.map((i) => ({ ...i, hisSync: sync.get(i.id) ?? null }));
}

/** Everything a hospital staff member does from the dashboard. All functions are scoped to their hospital. */

/** The hospital a staff user works at, or 403. */
async function getStaffHospital(userId) {
  const link = unwrap(
    await supabase.from('hospital_staff').select('staff_role, designation, hospital_id').eq('user_id', userId).maybeSingle(),
  );
  if (!link) throw ApiError.forbidden('NOT_HOSPITAL_STAFF', 'This account is not linked to a hospital.');
  const hospital = await registry.findById(link.hospital_id);
  return { staffRole: link.staff_role, designation: link.designation, hospital };
}

// ---------------------------------------------------------------------
// Beds
// ---------------------------------------------------------------------

/** Sets total and occupied counts for one or more categories, then pushes the new availability. */
async function setBeds(hospitalId, userId, updates) {
  for (const u of updates) {
    unwrap(
      await supabase.rpc('set_bed_inventory', {
        p_hospital: hospitalId,
        p_category: u.category,
        p_total: u.total,
        p_occupied: u.occupied,
        p_by: userId,
      }),
    );
  }
  // Publishing beds also turns on bookings the first time a hospital reports its counts
  unwrap(await supabase.from('hospitals').update({ accepts_bookings: true }).eq('id', hospitalId).eq('accepts_bookings', false));
  await registry.publishBeds(hospitalId);
  return registry.toAvailability((await registry.findById(hospitalId)).bed_inventory);
}

// ---------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------

async function listEmergencies(hospitalId, { scope = 'active' } = {}) {
  let query = supabase.from('emergency_requests').select(emergencyService.SELECT).eq('assigned_hospital_id', hospitalId);
  query =
    scope === 'active'
      ? query.in('status', ['assigned', 'accepted', 'en_route', 'arrived']).order('priority').order('created_at')
      : query.order('created_at', { ascending: false }).limit(100);
  return withSync('emergency', unwrap(await query).map((r) => emergencyService.toEmergency(r, { forStaff: true })));
}

async function listBookings(hospitalId, { scope = 'active' } = {}) {
  let query = supabase.from('bookings').select(bookingService.BOOKING_SELECT).eq('hospital_id', hospitalId);
  query =
    scope === 'active'
      ? query.eq('status', 'confirmed').order('admission_date').order('created_at')
      : query.order('created_at', { ascending: false }).limit(100);
  return withSync('booking', unwrap(await query).map((r) => bookingService.toBooking(r, { forStaff: true })));
}

async function loadEmergencyAt(hospitalId, id) {
  const row = await emergencyService.loadRow(id);
  if (!row || row.assigned_hospital_id !== hospitalId) throw ApiError.notFound('EMERGENCY_NOT_FOUND', 'Emergency request not found.');
  return row;
}

async function loadBookingAt(hospitalId, id) {
  const row = await bookingService.loadRow(id);
  if (!row || row.hospital_id !== hospitalId) throw ApiError.notFound('BOOKING_NOT_FOUND', 'Booking not found.');
  return row;
}

const EMERGENCY_UPDATES = {
  accepted: (h) => ['Hospital accepted', `${h} accepted your emergency and is preparing a bed.`],
  en_route: (h) => ['Ambulance on the way', `${h} has sent an ambulance to your location.`],
  arrived: (h) => ['Arrived', `You have arrived at ${h}.`],
};

/** accept | en_route | arrived | admit | decline */
async function actOnEmergency(hospitalId, userId, id, action, note) {
  const row = await loadEmergencyAt(hospitalId, id);

  if (action === 'decline') {
    await emergencyService.redirect(id, userId, note || 'Declined by hospital');
    return { id, status: 'redirected' };
  }

  if (action === 'admit') {
    unwrap(await supabase.rpc('admit_emergency', { p_emergency: id, p_hospital: hospitalId, p_by: userId }));
  } else {
    const status = action === 'accept' ? 'accepted' : action;
    unwrap(await supabase.rpc('advance_emergency', { p_emergency: id, p_hospital: hospitalId, p_status: status, p_by: userId, p_note: note ?? null }));
  }

  const updated = await emergencyService.loadRow(id);
  await emergencyService.broadcast(updated);
  if (action === 'admit') {
    await registry.publishBeds(hospitalId);
    await emergencyService.notifyRequester(updated, 'Admitted', `You have been admitted to ${row.hospital.name}.`);
  } else {
    const [title, body] = EMERGENCY_UPDATES[updated.status](row.hospital.name);
    await emergencyService.notifyRequester(updated, title, body);
  }
  return emergencyService.toEmergency(updated, { forStaff: true });
}

/** admit | reject */
async function actOnBooking(hospitalId, userId, id, action, note) {
  await loadBookingAt(hospitalId, id);
  if (action === 'admit') {
    unwrap(await supabase.rpc('admit_booking', { p_booking: id, p_by: userId }));
    const row = await bookingService.loadRow(id);
    await Promise.all([bookingService.broadcast(row), bookingService.notifyPatient(row)]);
    return bookingService.toBooking(row, { forStaff: true });
  }
  const row = await bookingService.release(id, 'rejected', userId, note);
  return bookingService.toBooking(row, { forStaff: true });
}

// ---------------------------------------------------------------------
// Admissions
// ---------------------------------------------------------------------

const ADMISSION_SELECT =
  'id, bed_category, status, booking_id, emergency_id, admitted_at, discharged_at, discharge_note, ' +
  'patient:users!admissions_patient_id_fkey(id, full_name, phone, patient_profiles(date_of_birth, gender, blood_group, chronic_conditions, allergies, current_medications, mobility_aid))';

function toAdmission(row) {
  return {
    id: row.id,
    status: row.status,
    bedCategory: row.bed_category,
    bedCategoryLabel: registry.BED_CATEGORIES[row.bed_category] ?? row.bed_category,
    from: row.emergency_id ? 'emergency' : row.booking_id ? 'booking' : 'walk_in',
    admittedAt: row.admitted_at,
    dischargedAt: row.discharged_at,
    dischargeNote: row.discharge_note,
    patient: bookingService.toPatientSummary(row.patient),
  };
}

async function listAdmissions(hospitalId, { scope = 'active' } = {}) {
  let query = supabase.from('admissions').select(ADMISSION_SELECT).eq('hospital_id', hospitalId);
  query = scope === 'active' ? query.eq('status', 'admitted') : query.limit(100);
  return unwrap(await query.order('admitted_at', { ascending: false })).map(toAdmission);
}

async function discharge(hospitalId, userId, admissionId, note) {
  const row = unwrap(
    await supabase.rpc('discharge_admission', { p_admission: admissionId, p_hospital: hospitalId, p_by: userId, p_note: note ?? null }),
  );
  await registry.publishBeds(hospitalId);
  realtime.toHospital(hospitalId, 'admission.updated', { id: admissionId, status: 'discharged' });
  await inbox.notify(row.patient_id, {
    type: 'admission.discharged',
    title: 'Discharged',
    body: 'You have been discharged. Take care and follow your doctor\'s advice.',
    data: { admissionId },
  });
  return { id: admissionId, status: 'discharged' };
}

// ---------------------------------------------------------------------
// Analytics
// ---------------------------------------------------------------------

const dayKey = (iso) => new Date(new Date(iso).getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

function countBy(rows, key) {
  return rows.reduce((acc, r) => ({ ...acc, [r[key]]: (acc[r[key]] ?? 0) + 1 }), {});
}

/** Occupancy trend and request counts for the last `days` days (dates in IST). */
async function analytics(hospitalId, days = 7) {
  const since = new Date(Date.now() - days * 24 * 3600 * 1000).toISOString();
  const [historyRows, bookings, emergencies, admissions, current] = await Promise.all([
    supabase.from('bed_inventory_history').select('category, total, occupied, reserved, recorded_at').eq('hospital_id', hospitalId).gte('recorded_at', since).order('recorded_at'),
    supabase.from('bookings').select('status, created_at').eq('hospital_id', hospitalId).gte('created_at', since),
    supabase.from('emergency_requests').select('status, priority, created_at').contains('attempted_hospital_ids', [hospitalId]).gte('created_at', since),
    supabase.from('admissions').select('admitted_at, discharged_at').eq('hospital_id', hospitalId).or(`admitted_at.gte.${since},discharged_at.gte.${since}`),
    registry.findById(hospitalId),
  ]);

  // Occupancy per day = the last known state of every category that day, carried forward
  const latest = {};
  const byDay = {};
  for (const r of unwrap(historyRows)) {
    latest[r.category] = r;
    const totals = Object.values(latest).reduce(
      (acc, c) => ({ total: acc.total + c.total, occupied: acc.occupied + c.occupied + c.reserved }),
      { total: 0, occupied: 0 },
    );
    byDay[dayKey(r.recorded_at)] = totals;
  }
  const occupancyTrend = [];
  let carry = null;
  for (let i = days - 1; i >= 0; i -= 1) {
    const day = dayKey(new Date(Date.now() - i * 24 * 3600 * 1000).toISOString());
    carry = byDay[day] ?? carry;
    occupancyTrend.push({
      date: day,
      occupancyPercent: carry && carry.total ? Math.round((carry.occupied / carry.total) * 100) : null,
    });
  }

  const admissionRows = unwrap(admissions);
  const availability = registry.toAvailability(current.bed_inventory);
  return {
    days,
    availability,
    occupancyPercent: availability.totals.total
      ? Math.round(((availability.totals.occupied + availability.totals.reserved) / availability.totals.total) * 100)
      : null,
    occupancyTrend,
    bookings: { total: unwrap(bookings).length, byStatus: countBy(unwrap(bookings), 'status') },
    emergencies: {
      total: unwrap(emergencies).length,
      byStatus: countBy(unwrap(emergencies), 'status'),
      byPriority: countBy(unwrap(emergencies), 'priority'),
    },
    admissions: admissionRows.filter((a) => a.admitted_at >= since).length,
    discharges: admissionRows.filter((a) => a.discharged_at && a.discharged_at >= since).length,
  };
}

/** Everything the dashboard needs on first load. */
async function dashboard(userId) {
  const { staffRole, designation, hospital } = await getStaffHospital(userId);
  const [emergencies, bookings, admissions, stats, integrationConfig, integrationEvents] = await Promise.all([
    listEmergencies(hospital.id),
    listBookings(hospital.id),
    listAdmissions(hospital.id),
    analytics(hospital.id, 7),
    integration.getConfig(hospital.id),
    integration.recentEvents(hospital.id, 10),
  ]);
  return {
    staff: { role: staffRole, designation },
    hospital: registry.toHospitalSummary(hospital),
    beds: registry.toAvailability(hospital.bed_inventory),
    emergencies,
    bookings,
    admissions,
    analytics: stats,
    integration: { config: integration.toConfig(integrationConfig), events: integrationEvents },
  };
}

module.exports = {
  getStaffHospital,
  setBeds,
  listEmergencies,
  listBookings,
  actOnEmergency,
  actOnBooking,
  listAdmissions,
  discharge,
  analytics,
  dashboard,
};
