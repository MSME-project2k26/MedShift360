const { distanceKm, directionsUrl } = require('../../utils/geo');

// National Hospital Directory ids look like "nhd-19204" (the feature's object id).
const ID_RE = /^nhd-(\d{1,10})$/;

function parseDirectoryId(id) {
  const match = ID_RE.exec(id);
  return match ? Number(match[1]) : null;
}

const SMALL_WORDS = new Set(['of', 'and', 'the', 'for', 'at', 'in']);
const KEEP_UPPER = new Set(['PHC', 'CHC', 'UPHC', 'ESI', 'ESIC', 'MCH', 'AIIMS', 'ENT', 'TB', 'GH', 'CGHS', 'JIPMER', 'PGIMER']);

/** "RAJIVGANDHI GOVT.GENERAL HOSPITAL  MCH" -> "Rajivgandhi Govt. General Hospital MCH" */
function tidyName(raw) {
  const text = String(raw || '')
    .replace(/\.(?=\S)/g, '. ')
    .replace(/\s+/g, ' ')
    .trim();
  return text
    .split(' ')
    .map((word, i) => {
      const bare = word.replace(/[^A-Za-z]/g, '').toUpperCase();
      if (KEEP_UPPER.has(bare)) return word.toUpperCase();
      const lower = word.toLowerCase();
      if (i > 0 && SMALL_WORDS.has(lower)) return lower;
      return lower.replace(/(^|[-/(])([a-z])/g, (m, pre, ch) => pre + ch.toUpperCase());
    })
    .join(' ');
}

const blank = (v) => {
  const s = typeof v === 'string' ? v.trim() : '';
  return s && s !== '\\N' && s.toLowerCase() !== 'na' && s !== '0' ? s : null;
};

// Rough bed-count hints by facility type (used only to seed inventories, never shown as live counts)
const TYPICAL_BEDS = {
  'Community Health Center': 30,
  'Sub-District Hospital': 75,
  'District Hospital': 200,
  'Medical Colleges Hospital': 800,
  'Civil Hospital/General Hospital': 150,
  'Referral Hospital': 50,
  'Women Hospital': 100,
  'Maternity Home': 20,
  '<100 Bedded Hospital': 50,
  '100-500 Bedded Hospital': 250,
  '>500 Bedded Hospital': 600,
};

// Facilities of these types run a 24x7 casualty in the public system
const EMERGENCY_TYPES = new Set([
  'District Hospital',
  'Sub-District Hospital',
  'Medical Colleges Hospital',
  'Civil Hospital/General Hospital',
  '100-500 Bedded Hospital',
  '>500 Bedded Hospital',
]);

/** Directory feature attributes -> the API's place shape (same fields as OpenStreetMap places). */
function toDirectoryPlace(attrs, origin) {
  const name = tidyName(attrs.health_facility_name);
  if (!name || typeof attrs.lat !== 'number' || typeof attrs.lon !== 'number' || attrs.lat === 0) return null;
  const location = { lat: attrs.lat, lng: attrs.lon };
  const parts = [attrs.address, attrs.street, attrs.locality, attrs.district_name, attrs.posatalcode].map(blank).filter(Boolean);
  const address = [...new Set(parts)].join(', ') || null;
  const district = blank(attrs.district_name);

  return {
    id: `nhd-${attrs.objectid}`,
    name,
    localName: null,
    kind: 'hospital',
    // The directory lists the public health system
    ownership: 'government',
    ownershipSource: 'tagged',
    operator: null,
    location,
    distanceKm: origin ? Math.round(distanceKm(origin, location) * 10) / 10 : null,
    address,
    district: district ? tidyName(district) : null,
    state: blank(attrs.state_name),
    pincode: blank(attrs.posatalcode),
    phone: blank(attrs.landline_number),
    emergencyPhone: null,
    website: null,
    email: null,
    openingHours: EMERGENCY_TYPES.has(attrs.facility_type) ? '24/7' : null,
    emergency: EMERGENCY_TYPES.has(attrs.facility_type) ? true : null,
    beds: null,
    specialities: [],
    wheelchair: null,
    description: blank(attrs.facility_type),
    facilityType: blank(attrs.facility_type),
    directionsUrl: directionsUrl(location),
    source: 'nhd',
    sourceUrl: 'https://data.gov.in/catalog/hospital-directory-national-health-portal',
    osmUrl: null,
  };
}

// ---------------------------------------------------------------------
// Merging with OpenStreetMap results
// ---------------------------------------------------------------------
const GENERIC_WORDS = new Set([
  'hospital', 'hospitals', 'govt', 'government', 'general', 'district', 'medical', 'college', 'centre', 'center',
  'health', 'community', 'chc', 'phc', 'gh', 'mch', 'and', 'the', 'of', 'sub', 'taluk', 'headquarters', 'hq',
]);

function nameTokens(name) {
  return new Set(
    String(name)
      .toLowerCase()
      .replace(/[^a-z0-9 ]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 1 && !GENERIC_WORDS.has(w)),
  );
}

function similarNames(a, b) {
  const ta = nameTokens(a);
  const tb = nameTokens(b);
  if (!ta.size || !tb.size) return false;
  // "Rajiv Gandhi" vs "Rajivgandhi": compare with the spaces removed too
  const ja = [...ta].join('');
  const jb = [...tb].join('');
  if (Math.min(ja.length, jb.length) >= 4 && (ja.includes(jb) || jb.includes(ja))) return true;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared += 1;
  return shared / Math.min(ta.size, tb.size) >= 0.5;
}

/**
 * OpenStreetMap places plus directory hospitals that OSM does not already have.
 * A directory entry is a duplicate when an OSM hospital is within 80 m, or within 400 m with a similar name.
 */
function mergeWithDirectory(osmPlaces, directoryPlaces) {
  const osmHospitals = osmPlaces.filter((p) => p.kind === 'hospital');
  const extra = directoryPlaces.filter(
    (d) =>
      !osmHospitals.some((o) => {
        const metres = distanceKm(o.location, d.location) * 1000;
        return metres <= 80 || (metres <= 400 && similarNames(o.name, d.name));
      }),
  );
  return [...osmPlaces, ...extra];
}

module.exports = { parseDirectoryId, toDirectoryPlace, mergeWithDirectory, tidyName, similarNames, TYPICAL_BEDS };
