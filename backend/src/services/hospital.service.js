const ApiError = require('../utils/ApiError');
const { findNearby, findById, RADIUS_BUCKETS_KM } = require('./places/nearby');
const { parseId, toPlace } = require('./places/osmPlace');
const directory = require('./places/directory.client');
const { parseDirectoryId, toDirectoryPlace, mergeWithDirectory } = require('./places/directoryPlace');
const registry = require('./hospitalRegistry.service');

const SOURCE = {
  name: 'OpenStreetMap',
  attribution: '© OpenStreetMap contributors',
  license: 'ODbL',
  url: 'https://www.openstreetmap.org/copyright',
};

const DIRECTORY_SOURCE = {
  name: 'National Hospital Directory',
  attribution: 'National Health Portal, Government of India (data.gov.in)',
  license: 'GODL-India',
  url: 'https://data.gov.in/catalog/hospital-directory-national-health-portal',
};

const HEALTH_AMENITIES = new Set(['hospital', 'clinic', 'doctors', 'dentist']);

/** Government hospitals from the directory within radiusKm, as places. Empty when the service is down. */
async function directoryHospitals(origin, radiusKm) {
  const bucket = RADIUS_BUCKETS_KM.find((r) => r >= radiusKm) ?? RADIUS_BUCKETS_KM.at(-1);
  const centre = { lat: Number(origin.lat.toFixed(2)), lng: Number(origin.lng.toFixed(2)) };
  const features = await directory.findNearby(centre, (bucket + 1) * 1000);
  return features
    .map((f) => toDirectoryPlace(f, origin))
    .filter((p) => p && p.distanceKm <= radiusKm);
}

/** Adds `liveBeds` (null when the hospital does not report beds in MedShift360). */
async function withLiveBeds(places) {
  const live = await registry.liveBedsByExternalId(places.map((p) => p.id));
  return places.map((p) => ({ ...p, liveBeds: live.get(p.id) ?? null }));
}

/**
 * Nearby government and private hospitals, nearest first: live OpenStreetMap data, plus
 * government hospitals from the National Hospital Directory that OpenStreetMap is missing,
 * with live bed availability for hospitals that manage their beds in MedShift360.
 */
async function nearbyHospitals({ lat, lng, radiusKm, type, emergencyOnly, bedsOnly = false, limit }) {
  const origin = { lat, lng };
  const [osmResult, gov] = await Promise.all([
    findNearby('hospitals', origin, radiusKm).then(
      (places) => ({ places }),
      (error) => ({ places: [], error }),
    ),
    directoryHospitals(origin, radiusKm),
  ]);
  // OpenStreetMap down: still answer with the government directory, unless that is empty too
  if (osmResult.error && !gov.length) throw osmResult.error;
  const merged = mergeWithDirectory(osmResult.places, gov).sort((a, b) => a.distanceKm - b.distanceKm);
  const all = await withLiveBeds(merged);

  let inScope = emergencyOnly ? all.filter((h) => h.emergency === true) : all;
  if (bedsOnly) inScope = inScope.filter((h) => h.liveBeds && h.liveBeds.totals.available > 0);
  const matching = type === 'all' ? inScope : inScope.filter((h) => h.ownership === type);

  return {
    origin,
    radiusKm,
    counts: {
      all: inScope.length,
      government: inScope.filter((h) => h.ownership === 'government').length,
      private: inScope.filter((h) => h.ownership === 'private').length,
      withLiveBeds: inScope.filter((h) => h.liveBeds).length,
    },
    hospitals: matching.slice(0, limit),
    // true when OpenStreetMap could not be reached and only government hospitals are listed
    partial: Boolean(osmResult.error),
    source: osmResult.error ? DIRECTORY_SOURCE : SOURCE,
    sources: osmResult.error ? [DIRECTORY_SOURCE] : [SOURCE, DIRECTORY_SOURCE],
  };
}

/** A live place by its API id: "node-123" (OpenStreetMap) or "nhd-19204" (directory). */
async function findPlace(id, origin) {
  const directoryId = parseDirectoryId(id);
  if (directoryId !== null) {
    const feature = await directory.findById(directoryId);
    return feature ? toDirectoryPlace(feature, origin) : null;
  }
  const parsed = parseId(id);
  const element = parsed ? await findById(parsed) : null;
  const tags = element?.tags || {};
  const isHealthFacility = HEALTH_AMENITIES.has(tags.amenity) || Boolean(tags.healthcare);
  return isHealthFacility ? toPlace(element, origin) : null;
}

/** One hospital (or clinic) by its API id, with live beds when it reports them. */
async function hospitalDetail(id, origin) {
  const place = await findPlace(id, origin);
  if (!place) throw ApiError.notFound('HOSPITAL_NOT_FOUND', 'This hospital was not found.');
  const [hospital] = await withLiveBeds([place]);
  return { hospital, source: place.source === 'nhd' ? DIRECTORY_SOURCE : SOURCE };
}

module.exports = { nearbyHospitals, hospitalDetail, findPlace, SOURCE, DIRECTORY_SOURCE };
