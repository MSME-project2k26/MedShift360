const supabase = require('../config/supabase');
const ApiError = require('../utils/ApiError');
const logger = require('../utils/logger');
const { unwrap } = require('../utils/db');
const { directionsUrl } = require('../utils/geo');
const realtime = require('./realtime.service');

/**
 * Hospitals stored in our database (the ones whose beds are managed in MedShift360),
 * and their live bed inventory. Live search results from OpenStreetMap / the National
 * Hospital Directory are joined to these rows by `external_id`.
 */

const BED_CATEGORIES = {
  general: 'General ward',
  icu: 'ICU',
  oxygen: 'Oxygen bed',
  ventilator: 'Ventilator',
  pediatric: 'Children (pediatric)',
  maternity: 'Maternity',
  emergency: 'Emergency / casualty',
};

const HOSPITAL_COLUMNS =
  'id, external_id, source, name, address, district, state, pincode, latitude, longitude, phone, emergency_phone, ' +
  'ownership, facility_type, has_emergency, accepts_bookings, is_demo, updated_at';
const WITH_BEDS = `${HOSPITAL_COLUMNS}, bed_inventory(category, total, occupied, reserved, updated_at)`;

/** Inventory rows -> { categories, totals, updatedAt } with available counts. */
function toAvailability(rows = []) {
  const categories = Object.keys(BED_CATEGORIES)
    .map((category) => rows.find((r) => r.category === category))
    .filter(Boolean)
    .map((r) => ({
      category: r.category,
      label: BED_CATEGORIES[r.category],
      total: r.total,
      occupied: r.occupied,
      reserved: r.reserved,
      available: Math.max(0, r.total - r.occupied - r.reserved),
    }));
  const sum = (key) => categories.reduce((n, c) => n + c[key], 0);
  const updatedAt = rows.reduce((latest, r) => (!latest || r.updated_at > latest ? r.updated_at : latest), null);
  return {
    categories,
    totals: { total: sum('total'), occupied: sum('occupied'), reserved: sum('reserved'), available: sum('available') },
    updatedAt,
  };
}

/** The live-availability block attached to a place in search results. */
function toLiveBeds(row) {
  return {
    hospitalId: row.id,
    acceptsBookings: row.accepts_bookings,
    isDemo: row.is_demo,
    ...toAvailability(row.bed_inventory),
  };
}

/** Short hospital summary used inside bookings, emergencies and the staff dashboard. */
function toHospitalSummary(row) {
  if (!row) return null;
  const location = { lat: row.latitude, lng: row.longitude };
  return {
    id: row.id,
    externalId: row.external_id,
    name: row.name,
    address: row.address,
    district: row.district,
    phone: row.phone,
    emergencyPhone: row.emergency_phone,
    ownership: row.ownership,
    location,
    directionsUrl: directionsUrl(location),
    acceptsBookings: row.accepts_bookings,
    isDemo: row.is_demo,
  };
}

/**
 * Live bed availability for search results, keyed by external id.
 * Never throws: when the database is unreachable, results simply have no live beds.
 */
async function liveBedsByExternalId(externalIds) {
  const map = new Map();
  if (!externalIds.length) return map;
  const { data, error } = await supabase
    .from('hospitals')
    .select(WITH_BEDS)
    .in('external_id', externalIds)
    .eq('accepts_bookings', true);
  if (error) {
    logger.warn('Could not load live bed availability', { error: error.message });
    return map;
  }
  for (const row of data) map.set(row.external_id, toLiveBeds(row));
  return map;
}

async function findByExternalId(externalId) {
  return unwrap(await supabase.from('hospitals').select(WITH_BEDS).eq('external_id', externalId).maybeSingle());
}

async function findById(id) {
  return unwrap(await supabase.from('hospitals').select(WITH_BEDS).eq('id', id).maybeSingle());
}

/** A hospital that takes bookings, by our id or its external id, or a 404. */
async function getBookable(idOrExternalId) {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrExternalId);
  const row = isUuid ? await findById(idOrExternalId) : await findByExternalId(idOrExternalId);
  if (!row) throw ApiError.notFound('HOSPITAL_NOT_FOUND', 'This hospital was not found.');
  if (!row.accepts_bookings) {
    throw ApiError.badRequest(
      'HOSPITAL_NOT_BOOKABLE',
      'This hospital does not take bed bookings through MedShift360 yet. Please call the hospital directly.',
    );
  }
  return row;
}

/** Stores (or refreshes) a hospital from a live place (OpenStreetMap or directory). */
async function upsertFromPlace(place, { acceptsBookings, isDemo } = {}) {
  const fields = {
    external_id: place.id,
    source: place.source,
    name: place.name,
    address: place.address,
    district: place.district,
    state: place.state,
    pincode: place.pincode,
    latitude: place.location.lat,
    longitude: place.location.lng,
    phone: place.phone,
    emergency_phone: place.emergencyPhone,
    ownership: place.ownership,
    facility_type: place.facilityType ?? null,
    has_emergency: place.emergency === true,
  };
  if (acceptsBookings !== undefined) fields.accepts_bookings = acceptsBookings;
  if (isDemo !== undefined) fields.is_demo = isDemo;
  return unwrap(await supabase.from('hospitals').upsert(fields, { onConflict: 'external_id' }).select(WITH_BEDS).single());
}

/** Sends the hospital's current availability to every connected app. */
async function publishBeds(hospitalId) {
  const row = await findById(hospitalId);
  if (!row) return;
  realtime.toEveryone('beds.updated', { externalId: row.external_id, beds: toLiveBeds(row) });
  realtime.toHospital(hospitalId, 'beds.updated', { externalId: row.external_id, beds: toLiveBeds(row) });
}

module.exports = {
  BED_CATEGORIES,
  toAvailability,
  toLiveBeds,
  toHospitalSummary,
  liveBedsByExternalId,
  findByExternalId,
  findById,
  getBookable,
  upsertFromPlace,
  publishBeds,
};
