const env = require('../config/env');
const logger = require('../utils/logger');
const { distanceKm } = require('../utils/geo');

// Road distance, travel time and route line between two points, from OSRM
// (OpenStreetMap road data). When OSRM cannot be reached, a straight-line estimate is returned.
const REQUEST_TIMEOUT_MS = 8_000;
// Straight-line fallback: roads are ~1.4x longer, ambulances average ~30 km/h in Indian cities
const ROAD_FACTOR = 1.4;
const FALLBACK_SPEED_KMH = 30;

const cache = new Map();
const MAX_CACHE_ENTRIES = 300;

const round = (n, places = 1) => Math.round(n * 10 ** places) / 10 ** places;

function estimate(from, to) {
  const km = distanceKm(from, to) * ROAD_FACTOR;
  return {
    distanceKm: round(km),
    durationMinutes: Math.max(1, Math.round((km / FALLBACK_SPEED_KMH) * 60)),
    geometry: [
      [from.lat, from.lng],
      [to.lat, to.lng],
    ],
    estimated: true,
  };
}

/**
 * Driving route from `from` to `to`.
 * @returns {{ distanceKm, durationMinutes, geometry: [lat, lng][], estimated: boolean }}
 */
async function route(from, to) {
  const key = [from.lat, from.lng, to.lat, to.lng].map((n) => n.toFixed(4)).join(',');
  if (cache.has(key)) return cache.get(key);

  let result;
  try {
    const coords = `${from.lng},${from.lat};${to.lng},${to.lat}`;
    const res = await fetch(`${env.OSRM_URL}/route/v1/driving/${coords}?overview=simplified&geometries=geojson`, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: { 'User-Agent': 'MedShift360/1.0' },
    });
    const json = await res.json();
    const best = json.routes?.[0];
    if (!res.ok || json.code !== 'Ok' || !best) throw new Error(json.message || `status ${res.status}`);
    result = {
      distanceKm: round(best.distance / 1000),
      durationMinutes: Math.max(1, Math.round(best.duration / 60)),
      geometry: best.geometry.coordinates.map(([lng, lat]) => [round(lat, 5), round(lng, 5)]),
      estimated: false,
    };
  } catch (err) {
    logger.warn('Routing unavailable, using straight-line estimate', { error: err.message });
    return estimate(from, to);
  }

  if (cache.size >= MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value);
  cache.set(key, result);
  return result;
}

module.exports = { route, estimate };
