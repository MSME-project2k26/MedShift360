const supabase = require('../config/supabase');
const env = require('../config/env');
const ApiError = require('../utils/ApiError');
const { unwrap } = require('../utils/db');
const registry = require('./hospitalRegistry.service');
const inbox = require('./inbox.service');
const realtime = require('./realtime.service');
const records = require('./records.service');
const integration = require('./integration.service');

/**
 * Non-emergency bed bookings. A booking is confirmed on the spot when a bed is free: the
 * database function book_bed locks the inventory row, so the last bed can never be given
 * to two people. The bed is held until the patient is admitted, cancels, or the hold expires.
 */

const HOSPITAL_FIELDS =
  'id, external_id, name, address, district, phone, emergency_phone, ownership, latitude, longitude, accepts_bookings, is_demo';
const PATIENT_FIELDS =
  'id, full_name, phone, patient_profiles(date_of_birth, gender, blood_group, chronic_conditions, allergies, current_medications, mobility_aid)';
const BOOKING_SELECT = `*, hospital:hospitals(${HOSPITAL_FIELDS}), patient:users!bookings_patient_id_fkey(${PATIENT_FIELDS})`;

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const MAX_DAYS_AHEAD = 3;

/** Today's date in India, "YYYY-MM-DD". */
function todayInIndia(now = new Date()) {
  return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * When the held bed is released if the patient has not arrived: BOOKING_HOLD_HOURS after
 * booking for today, or after 9 am IST on a later admission date.
 */
function holdExpiry(admissionDate, now = new Date()) {
  const holdMs = env.BOOKING_HOLD_HOURS * 60 * 60 * 1000;
  const nineAmIst = new Date(`${admissionDate}T09:00:00+05:30`);
  const start = nineAmIst > now ? nineAmIst : now;
  return new Date(start.getTime() + holdMs);
}

function validateAdmissionDate(admissionDate, now = new Date()) {
  const today = todayInIndia(now);
  const latest = new Date(`${today}T00:00:00Z`);
  latest.setUTCDate(latest.getUTCDate() + MAX_DAYS_AHEAD);
  if (admissionDate < today || admissionDate > latest.toISOString().slice(0, 10)) {
    throw ApiError.badRequest(
      'INVALID_ADMISSION_DATE',
      `Admission date must be between today and ${MAX_DAYS_AHEAD} days from now.`,
    );
  }
}

/** Patient details the hospital needs at admission (staff view only). */
function toPatientSummary(patient) {
  if (!patient) return null;
  const p = patient.patient_profiles || {};
  return {
    id: patient.id,
    fullName: patient.full_name,
    phone: patient.phone,
    dateOfBirth: p.date_of_birth ?? null,
    gender: p.gender ?? null,
    bloodGroup: p.blood_group ?? null,
    chronicConditions: p.chronic_conditions ?? [],
    allergies: p.allergies ?? [],
    currentMedications: p.current_medications ?? [],
    mobilityAid: p.mobility_aid ?? null,
  };
}

function toBooking(row, { forStaff = false } = {}) {
  return {
    id: row.id,
    reference: row.reference,
    status: row.status,
    bedCategory: row.bed_category,
    bedCategoryLabel: registry.BED_CATEGORIES[row.bed_category] ?? row.bed_category,
    reason: row.reason,
    admissionDate: row.admission_date,
    notes: row.notes,
    staffNote: row.staff_note,
    shareRecords: row.share_records,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    hospital: registry.toHospitalSummary(row.hospital),
    ...(forStaff ? { patient: toPatientSummary(row.patient) } : {}),
  };
}

async function loadRow(id) {
  return unwrap(await supabase.from('bookings').select(BOOKING_SELECT).eq('id', id).maybeSingle());
}

async function history(entityType, entityId) {
  const rows = unwrap(
    await supabase
      .from('status_history')
      .select('from_status, to_status, note, created_at')
      .eq('entity_type', entityType)
      .eq('entity_id', entityId)
      .order('created_at'),
  );
  return rows.map((r) => ({ from: r.from_status, to: r.to_status, note: r.note, at: r.created_at }));
}

/** Pushes the booking to the patient, whoever booked it, and the hospital's dashboard. */
async function broadcast(row) {
  const patientView = toBooking(row);
  realtime.toUser(row.patient_id, 'booking.updated', patientView);
  if (row.booked_by !== row.patient_id) realtime.toUser(row.booked_by, 'booking.updated', patientView);
  realtime.toHospital(row.hospital_id, 'booking.updated', toBooking(row, { forStaff: true }));
  await registry.publishBeds(row.hospital_id);
}

const STATUS_MESSAGES = {
  confirmed: (b) => ['Bed booked', `Your ${b.bedCategoryLabel.toLowerCase()} bed at ${b.hospital.name} is confirmed. Reference ${b.reference}.`],
  admitted: (b) => ['Admitted', `You have been admitted to ${b.hospital.name}.`],
  cancelled: (b) => ['Booking cancelled', `Booking ${b.reference} at ${b.hospital.name} was cancelled.`],
  rejected: (b) => ['Booking declined', `${b.hospital.name} could not keep booking ${b.reference}.${b.staffNote ? ` ${b.staffNote}` : ''}`],
  expired: (b) => ['Booking expired', `The bed held for booking ${b.reference} at ${b.hospital.name} was released.`],
};

async function notifyPatient(row) {
  const booking = toBooking(row);
  const message = STATUS_MESSAGES[booking.status];
  if (!message) return;
  const [title, body] = message(booking);
  const notification = { type: `booking.${booking.status}`, title, body, data: { bookingId: booking.id } };
  await inbox.notify(row.patient_id, notification);
  if (row.booked_by !== row.patient_id) await inbox.notify(row.booked_by, notification);
}

/** Books a bed for subjectId (by actorId: the patient or their caregiver). */
async function create(subjectId, actorId, { hospitalId, bedCategory, reason, admissionDate, notes, shareRecords = true }) {
  validateAdmissionDate(admissionDate);
  const hospital = await registry.getBookable(hospitalId);

  const booked = unwrap(
    await supabase.rpc('book_bed', {
      p_patient: subjectId,
      p_booked_by: actorId,
      p_hospital: hospital.id,
      p_category: bedCategory,
      p_reason: reason,
      p_admission_date: admissionDate,
      p_notes: notes ?? null,
      p_expires_at: holdExpiry(admissionDate).toISOString(),
    }),
  );
  if (!shareRecords) unwrap(await supabase.from('bookings').update({ share_records: false }).eq('id', booked.id));
  const row = await loadRow(booked.id);
  if (row.share_records) await records.share({ patientId: subjectId, hospitalId: row.hospital_id, reason: 'booking', sourceId: row.id });
  integration
    .sendRequest({ kind: 'booking', request: toBooking(row), hospitalId: row.hospital_id, patientId: subjectId, event: 'booking.confirmed' })
    .catch(() => undefined);
  await Promise.all([broadcast(row), notifyPatient(row)]);
  await inbox.notifyHospitalStaff(row.hospital_id, {
    type: 'booking.new',
    title: 'New bed booking',
    body: `${row.patient.full_name} booked a ${registry.BED_CATEGORIES[row.bed_category].toLowerCase()} bed for ${row.admission_date}.`,
    data: { bookingId: row.id },
  });
  return toBooking(row);
}

async function listForPatient(subjectId, { limit = 20 } = {}) {
  const rows = unwrap(
    await supabase.from('bookings').select(BOOKING_SELECT).eq('patient_id', subjectId).order('created_at', { ascending: false }).limit(limit),
  );
  return rows.map((r) => toBooking(r));
}

async function getForPatient(subjectId, bookingId) {
  const row = await loadRow(bookingId);
  if (!row || row.patient_id !== subjectId) throw ApiError.notFound('BOOKING_NOT_FOUND', 'Booking not found.');
  return { ...toBooking(row), history: await history('booking', row.id) };
}

/** Ends a confirmed booking: 'cancelled' (patient), 'rejected' (hospital) or 'expired'. */
async function release(bookingId, status, actorId, note) {
  unwrap(await supabase.rpc('release_booking', { p_booking: bookingId, p_status: status, p_by: actorId, p_note: note ?? null }));
  const row = await loadRow(bookingId);
  await records.revoke({ reason: 'booking', sourceId: bookingId });
  integration
    .sendRequest({ kind: 'booking', request: toBooking(row), hospitalId: row.hospital_id, patientId: row.patient_id, event: 'booking.cancelled' })
    .catch(() => undefined);
  await Promise.all([broadcast(row), notifyPatient(row)]);
  return row;
}

async function cancel(subjectId, actorId, bookingId) {
  const row = await loadRow(bookingId);
  if (!row || row.patient_id !== subjectId) throw ApiError.notFound('BOOKING_NOT_FOUND', 'Booking not found.');
  return toBooking(await release(bookingId, 'cancelled', actorId));
}

/** Releases beds whose hold ran out (run every minute). */
async function expireStale() {
  const expired = unwrap(await supabase.rpc('expire_bookings'));
  for (const b of expired) {
    const row = await loadRow(b.id);
    await Promise.all([broadcast(row), notifyPatient(row)]);
  }
  return expired.length;
}

module.exports = {
  BOOKING_SELECT,
  toBooking,
  toPatientSummary,
  loadRow,
  history,
  broadcast,
  notifyPatient,
  create,
  listForPatient,
  getForPatient,
  release,
  cancel,
  expireStale,
  holdExpiry,
  todayInIndia,
  validateAdmissionDate,
};
