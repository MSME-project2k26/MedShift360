const env = require('../../config/env');
const logger = require('../../utils/logger');

// Live government health facilities from the National Hospital Directory of India
// (National Health Portal data, published as a public ArcGIS feature service; free, no key).
// Like the Overpass client: results are cached, and the last good result for an area is reused
// for up to a day when the service is down. A failure here never fails a search - the
// OpenStreetMap results are still returned.
const REQUEST_TIMEOUT_MS = 12_000;
const STALE_FALLBACK_MS = 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 100;
const MAX_INDEXED_FEATURES = 20_000;

// Facility types that admit patients. Sub-centres, dispensaries and health posts are left out.
const HOSPITAL_TYPES = [
  'District Hospital',
  'Sub-District Hospital',
  'Community Health Center',
  'Medical Colleges Hospital',
  'Civil Hospital/General Hospital',
  'Referral Hospital',
  'Women Hospital',
  'Maternity Home',
  '<100 Bedded Hospital',
  '100-500 Bedded Hospital',
  '>500 Bedded Hospital',
];

const OUT_FIELDS = [
  'objectid', 'health_facility_name', 'address', 'street', 'landmark', 'locality', 'posatalcode',
  'landline_number', 'facility_type', 'state_name', 'district_name', 'lat', 'lon',
].join(',');

const cache = new Map(); // url -> { fetchedAt, features }
const inFlight = new Map();
const featureIndex = new Map(); // objectid -> attributes

const typeFilter = `facility_type IN (${HOSPITAL_TYPES.map((t) => `'${t}'`).join(',')})`;

function remember(key, features) {
  cache.delete(key);
  if (cache.size >= MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value);
  cache.set(key, { fetchedAt: Date.now(), features });
  for (const f of features) {
    featureIndex.delete(f.objectid);
    featureIndex.set(f.objectid, f);
  }
  while (featureIndex.size > MAX_INDEXED_FEATURES) featureIndex.delete(featureIndex.keys().next().value);
}

async function query(params) {
  const url = `${env.HOSPITAL_DIRECTORY_URL}/query?${new URLSearchParams({
    outFields: OUT_FIELDS,
    returnGeometry: 'false',
    f: 'json',
    ...params,
  })}`;

  const hit = cache.get(url);
  if (hit && Date.now() - hit.fetchedAt < env.PLACES_CACHE_TTL_SECONDS * 1000) return hit.features;
  if (inFlight.has(url)) return inFlight.get(url);

  const promise = (async () => {
    const res = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS), headers: { Accept: 'application/json' } });
    const json = await res.json();
    if (!res.ok || json.error) throw new Error(json.error?.message || `status ${res.status}`);
    const features = (json.features || []).map((f) => f.attributes);
    remember(url, features);
    return features;
  })()
    .catch((err) => {
      if (hit && Date.now() - hit.fetchedAt < STALE_FALLBACK_MS) return hit.features;
      logger.warn('Hospital directory unavailable', { error: err.message });
      return [];
    })
    .finally(() => inFlight.delete(url));
  inFlight.set(url, promise);
  return promise;
}

/** Government hospitals within radiusM of centre (attributes only; lat/lon are WGS84). */
function findNearby(centre, radiusM) {
  if (!env.HOSPITAL_DIRECTORY_URL) return Promise.resolve([]);
  return query({
    where: typeFilter,
    geometry: `${centre.lng},${centre.lat}`,
    geometryType: 'esriGeometryPoint',
    inSR: '4326',
    distance: String(radiusM),
    units: 'esriSRUnit_Meter',
    spatialRel: 'esriSpatialRelIntersects',
    resultRecordCount: '500',
  });
}

/** One facility by its object id, or null. */
async function findById(objectId) {
  if (!env.HOSPITAL_DIRECTORY_URL) return null;
  if (featureIndex.has(objectId)) return featureIndex.get(objectId);
  const [feature] = await query({ where: `objectid = ${Number(objectId)}` });
  return feature || null;
}

module.exports = { findNearby, findById, HOSPITAL_TYPES };
