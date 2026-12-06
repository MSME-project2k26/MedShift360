const crypto = require('node:crypto');
const supabase = require('../config/supabase');
const env = require('../config/env');
const ApiError = require('../utils/ApiError');
const logger = require('../utils/logger');
const { unwrap } = require('../utils/db');
const { calculateAge } = require('../utils/age');
const registry = require('./hospitalRegistry.service');
const hospitalService = require('./hospital.service');
const inbox = require('./inbox.service');
const realtime = require('./realtime.service');
const routing = require('./routing.service');
const { sendSms } = require('./notification.service');
const { toPatientSummary, history } = require('./booking.service');
const { triage, CONDITIONS, PRIORITY_LABELS } = require('./triage');
const records = require('./records.service');
const integration = require('./integration.service');

/** Gives the hospital the patient's record (with consent) and pushes the request to its own system. */
function handOver(row, event) {
  const view = toEmergency(row);
  const hospitalId = row.assigned_hospital_id;
  if (!hospitalId) return;
  if (row.share_records && event === 'emergency.assigned') {
    records.share({ patientId: row.patient_id, hospitalId, reason: 'emergency', sourceId: row.id }).catch(() => undefined);
  }
  integration.sendRequest({ kind: 'emergency', request: view, hospitalId, patientId: row.patient_id, event }).catch(() => undefined);
}

/**
 * Emergency requests: triage -> find the nearest hospital with a free bed of a suitable type
 * -> hold that bed and alert the hospital -> the hospital accepts (or declines / does not
 * respond in time, and the next hospital is tried) -> ambulance on the way -> arrived -> admitted.
 * Only hospitals that manage live beds in MedShift360 can receive requests; the patient is always
 * shown 108 and the nearest emergency hospitals from live map data as well.
 */

const HOSPITAL_FIELDS =
  'id, external_id, name, address, district, phone, emergency_phone, ownership, latitude, longitude, accepts_bookings, is_demo';
const PATIENT_FIELDS =
  'id, full_name, phone, patient_profiles(date_of_birth, gender, blood_group, chronic_conditions, allergies, current_medications, mobility_aid)';
const SELECT =
  `*, hospital:hospitals!emergency_requests_assigned_hospital_id_fkey(${HOSPITAL_FIELDS}), ` +
  `patient:users!emergency_requests_patient_id_fkey(${PATIENT_FIELDS})`;

const OPEN_STATUSES = ['searching', 'assigned', 'accepted', 'en_route', 'arrived'];

const STATUS_TEXT = {
  searching: 'Finding the nearest hospital with a free bed',
  assigned: 'Hospital alerted, waiting for them to accept',
  accepted: 'Hospital accepted and is preparing for you',
  en_route: 'Ambulance on the way',
  arrived: 'Arrived at the hospital',
  admitted: 'Admitted',
  no_hospital: 'No hospital with a free bed found nearby. Call 108 now.',
  cancelled: 'Cancelled',
  closed: 'Closed',
};

const reference = () => `EM-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

function toEmergency(row, { forStaff = false } = {}) {
  return {
    id: row.id,
    reference: row.reference,
    status: row.status,
    statusText: STATUS_TEXT[row.status],
    priority: row.priority,
    priorityLabel: PRIORITY_LABELS[row.priority],
    condition: row.condition,
    conditionLabel: CONDITIONS[row.condition]?.label ?? row.condition,
    symptoms: row.symptoms,
    description: row.description,
    isConscious: row.is_conscious,
    breathingDifficulty: row.breathing_difficulty,
    severeBleeding: row.severe_bleeding,
    location: { lat: row.latitude, lng: row.longitude },
    locationNote: row.location_note,
    bedCategory: row.bed_category,
    bedCategoryLabel: row.bed_category ? registry.BED_CATEGORIES[row.bed_category] : null,
    distanceKm: row.distance_km === null ? null : Number(row.distance_km),
    etaMinutes: row.eta_minutes,
    assignedAt: row.assigned_at,
    staffNote: row.staff_note,
    hospitalsTried: row.attempted_hospital_ids.length,
    shareRecords: row.share_records,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    hospital: registry.toHospitalSummary(row.hospital),
    ...(forStaff ? { patient: toPatientSummary(row.patient) } : {}),
  };
}

async function loadRow(id) {
  return unwrap(await supabase.from('emergency_requests').select(SELECT).eq('id', id).maybeSingle());
}

async function broadcast(row) {
  const view = toEmergency(row);
  realtime.toUser(row.patient_id, 'emergency.updated', view);
  if (row.requested_by !== row.patient_id) realtime.toUser(row.requested_by, 'emergency.updated', view);
  if (row.assigned_hospital_id) realtime.toHospital(row.assigned_hospital_id, 'emergency.updated', toEmergency(row, { forStaff: true }));
}

async function notifyRequester(row, title, body) {
  const notification = { type: `emergency.${row.status}`, title, body, data: { emergencyId: row.id } };
  await inbox.notify(row.patient_id, notification);
  if (row.requested_by !== row.patient_id) await inbox.notify(row.requested_by, notification);
}

/** SMS to the patient's emergency contacts. Skipped (with a log) when SMS is not configured for it. */
async function alertEmergencyContacts(row) {
  if (env.SMS_PROVIDER === 'msg91' && !env.msg91Templates.emergency_alert) {
    logger.warn('MSG91_EMERGENCY_TEMPLATE_ID not set; emergency contacts not sent an SMS');
    return;
  }
  const { data: contacts, error } = await supabase
    .from('emergency_contacts')
    .select('name, phone')
    .eq('user_id', row.patient_id)
    .eq('notify_on_emergency', true);
  if (error || !contacts?.length) return;

  const name = row.patient.full_name;
  const map = `https://maps.google.com/?q=${row.latitude},${row.longitude}`;
  const message = `MedShift360 EMERGENCY: ${name} requested emergency help (${CONDITIONS[row.condition]?.label ?? row.condition}). Location: ${map}`;
  await Promise.all(
    contacts.map((c) =>
      sendSms(c.phone, message, { name: 'emergency_alert', vars: { name, location: map } }).catch((err) =>
        logger.error('Emergency contact SMS failed', { error: err.message }),
      ),
    ),
  );
}

/**
 * Finds and holds a bed at the nearest suitable hospital not tried before.
 * Leaves the request 'assigned', or 'no_hospital' when none has a free bed.
 */
async function dispatch(emergencyId) {
  const row = await loadRow(emergencyId);
  if (!row || row.status !== 'searching') return row;

  const categories = triage({
    condition: row.condition,
    isConscious: row.is_conscious,
    breathingDifficulty: row.breathing_difficulty,
    severeBleeding: row.severe_bleeding,
  }).bedCategories;
  const origin = { lat: row.latitude, lng: row.longitude };

  const candidates = unwrap(
    await supabase.rpc('hospitals_with_free_beds', {
      p_lat: origin.lat,
      p_lng: origin.lng,
      p_radius_km: env.EMERGENCY_SEARCH_RADIUS_KM,
      p_categories: categories,
      p_exclude: row.attempted_hospital_ids,
    }),
  );

  for (const candidate of candidates) {
    const hospital = await registry.findById(candidate.hospital_id);
    const trip = await routing.route({ lat: hospital.latitude, lng: hospital.longitude }, origin);
    const held = unwrap(
      await supabase.rpc('assign_emergency', {
        p_emergency: emergencyId,
        p_hospital: candidate.hospital_id,
        p_categories: categories,
        p_distance_km: trip.distanceKm,
        p_eta: trip.durationMinutes,
      }),
    );
    if (held) {
      const assigned = await loadRow(emergencyId);
      handOver(assigned, 'emergency.assigned');
      await Promise.all([broadcast(assigned), registry.publishBeds(candidate.hospital_id)]);
      await inbox.notifyHospitalStaff(candidate.hospital_id, {
        type: 'emergency.new',
        title: `${PRIORITY_LABELS[assigned.priority]} emergency`,
        body: `${CONDITIONS[assigned.condition]?.label ?? assigned.condition} - ${trip.distanceKm} km away. Accept within ${Math.round(env.EMERGENCY_ACCEPT_TIMEOUT_SECONDS / 60)} min.`,
        data: { emergencyId },
      });
      await notifyRequester(assigned, 'Hospital found', `${assigned.hospital.name} has been alerted and a bed is held for you.`);
      return assigned;
    }
  }

  unwrap(await supabase.rpc('release_emergency', { p_emergency: emergencyId, p_status: 'no_hospital', p_by: null, p_note: null }));
  const none = await loadRow(emergencyId);
  await broadcast(none);
  await notifyRequester(none, 'No free bed found nearby', 'Call 108 now. We will keep the request open so you can try again.');
  return none;
}

/** Nearest hospitals listed with 24/7 emergency from live map data (always shown with 108). */
async function nearbyEmergencyHospitals(origin) {
  try {
    const { hospitals } = await hospitalService.nearbyHospitals({
      ...origin,
      radiusKm: 25,
      type: 'all',
      emergencyOnly: true,
      limit: 5,
    });
    return hospitals;
  } catch {
    return [];
  }
}

async function create(subjectId, actorId, input) {
  const { data: profile } = await supabase.from('patient_profiles').select('date_of_birth').eq('user_id', subjectId).maybeSingle();
  const age = profile?.date_of_birth ? calculateAge(profile.date_of_birth) : null;
  const result = triage({ ...input, age });

  const inserted = unwrap(
    await supabase
      .from('emergency_requests')
      .insert({
        reference: reference(),
        patient_id: subjectId,
        requested_by: actorId,
        latitude: input.lat,
        longitude: input.lng,
        location_note: input.locationNote ?? null,
        condition: input.condition,
        symptoms: input.symptoms ?? [],
        description: input.description ?? null,
        is_conscious: input.isConscious,
        breathing_difficulty: input.breathingDifficulty,
        severe_bleeding: input.severeBleeding,
        share_records: input.shareRecords,
        priority: result.priority,
      })
      .select('id')
      .single(),
  );
  await supabase.rpc('log_status', {
    p_entity_type: 'emergency', p_entity_id: inserted.id, p_from: null, p_to: 'searching', p_by: actorId, p_note: null,
  });

  const created = await loadRow(inserted.id);
  // Family is told straight away, whatever happens with the hospital search
  alertEmergencyContacts(created).catch((err) => logger.error('Emergency contact alert failed', { error: err.message }));

  const row = await dispatch(inserted.id);
  return { ...(await getView(row)), triage: result };
}

/** Full patient-side view: request, route from the hospital, status history and nearby emergency hospitals. */
async function getView(row) {
  const emergency = toEmergency(row);
  const origin = emergency.location;
  const [steps, route, alternatives] = await Promise.all([
    history('emergency', row.id),
    emergency.hospital ? routing.route(emergency.hospital.location, origin) : null,
    OPEN_STATUSES.includes(row.status) || row.status === 'no_hospital' ? nearbyEmergencyHospitals(origin) : [],
  ]);
  return { ...emergency, route, history: steps, nearbyEmergencyHospitals: alternatives };
}

async function getForPatient(subjectId, id) {
  const row = await loadRow(id);
  if (!row || row.patient_id !== subjectId) throw ApiError.notFound('EMERGENCY_NOT_FOUND', 'Emergency request not found.');
  return getView(row);
}

async function listForPatient(subjectId, { limit = 20 } = {}) {
  const rows = unwrap(
    await supabase.from('emergency_requests').select(SELECT).eq('patient_id', subjectId).order('created_at', { ascending: false }).limit(limit),
  );
  return rows.map((r) => toEmergency(r));
}

async function cancel(subjectId, actorId, id) {
  const row = await loadRow(id);
  if (!row || row.patient_id !== subjectId) throw ApiError.notFound('EMERGENCY_NOT_FOUND', 'Emergency request not found.');
  unwrap(await supabase.rpc('release_emergency', { p_emergency: id, p_status: 'cancelled', p_by: actorId, p_note: null }));
  const updated = await loadRow(id);
  await records.revoke({ reason: 'emergency', sourceId: id });
  if (row.assigned_hospital_id) handOver(updated, 'emergency.cancelled');
  await broadcast(updated);
  if (row.assigned_hospital_id) {
    realtime.toHospital(row.assigned_hospital_id, 'emergency.updated', toEmergency(updated, { forStaff: true }));
    await registry.publishBeds(row.assigned_hospital_id);
  }
  return getView(updated);
}

/** Searches again after "no hospital found" (beds may have freed up). */
async function retry(subjectId, actorId, id) {
  const row = await loadRow(id);
  if (!row || row.patient_id !== subjectId) throw ApiError.notFound('EMERGENCY_NOT_FOUND', 'Emergency request not found.');
  if (row.status !== 'no_hospital') throw ApiError.conflict('INVALID_STATE', 'This request is not waiting for a hospital.');
  unwrap(await supabase.rpc('release_emergency', { p_emergency: id, p_status: 'searching', p_by: actorId, p_note: null }));
  return getView(await dispatch(id));
}

/** The hospital declined (or did not answer): free the bed and try the next hospital. */
async function redirect(id, actorId, note) {
  const before = await loadRow(id);
  if (!before?.assigned_hospital_id || !['assigned', 'accepted', 'en_route'].includes(before.status)) {
    throw ApiError.conflict('INVALID_STATE', 'This emergency can no longer be passed to another hospital.');
  }
  unwrap(await supabase.rpc('release_emergency', { p_emergency: id, p_status: 'searching', p_by: actorId, p_note: note }));
  const after = await loadRow(id);
  // The hospital that passed on the patient loses access to their record
  await records.revoke({ reason: 'emergency', sourceId: id, hospitalId: before.assigned_hospital_id });
  integration
    .sendRequest({ kind: 'emergency', request: { ...toEmergency(before), status: 'cancelled' }, hospitalId: before.assigned_hospital_id, patientId: before.patient_id, event: 'emergency.redirected' })
    .catch(() => undefined);
  realtime.toHospital(before.assigned_hospital_id, 'emergency.updated', { ...toEmergency(after, { forStaff: true }), status: 'redirected' });
  await registry.publishBeds(before.assigned_hospital_id);
  await notifyRequester(after, 'Finding another hospital', `${before.hospital.name} could not take you. Finding the next nearest hospital.`);
  return dispatch(id);
}

/** Requests assigned for too long without acceptance move on to the next hospital (run every 30 s). */
async function redirectUnanswered() {
  const cutoff = new Date(Date.now() - env.EMERGENCY_ACCEPT_TIMEOUT_SECONDS * 1000).toISOString();
  const rows = unwrap(await supabase.from('emergency_requests').select('id').eq('status', 'assigned').lt('assigned_at', cutoff).limit(50));
  for (const { id } of rows) {
    await redirect(id, null, 'Hospital did not respond in time').catch((err) =>
      logger.error('Emergency redirect failed', { emergencyId: id, error: err.message }),
    );
  }
  // Requests left 'searching' (e.g. the server restarted mid-search)
  const stuck = unwrap(
    await supabase.from('emergency_requests').select('id').eq('status', 'searching').lt('updated_at', new Date(Date.now() - 30_000).toISOString()).limit(50),
  );
  for (const { id } of stuck) await dispatch(id).catch(() => undefined);
  return rows.length + stuck.length;
}

module.exports = {
  SELECT,
  OPEN_STATUSES,
  STATUS_TEXT,
  toEmergency,
  loadRow,
  broadcast,
  notifyRequester,
  dispatch,
  create,
  getView,
  getForPatient,
  listForPatient,
  cancel,
  retry,
  redirect,
  redirectUnanswered,
};
