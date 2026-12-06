const supabase = require('../config/supabase');
const ApiError = require('../utils/ApiError');
const { unwrap } = require('../utils/db');

/**
 * Medicine search over the imported Indian medicine price list (scripts/import-medicines.js).
 * "Alternatives" are medicines with the same active ingredients, cheapest first - useful for
 * patients asking their doctor or pharmacist about a lower-cost brand.
 */

const SOURCE = {
  name: 'Indian Medicine Dataset',
  attribution: 'Indian Medicine Dataset (MIT licence), MRP as listed by the manufacturer',
  url: 'https://github.com/junioralive/Indian-Medicine-Dataset',
};

/** "Amoxycillin  (500mg) " + "Clavulanic Acid (125mg)" -> "amoxycillin+clavulanic acid" */
function compositionKey(composition) {
  if (!composition) return null;
  const parts = composition
    .split(/\s*\+\s*/)
    .map((p) => p.replace(/\(.*?\)/g, '').replace(/\s+/g, ' ').trim().toLowerCase())
    .filter(Boolean);
  return parts.length ? [...new Set(parts)].sort().join('+') : null;
}

function toMedicine(row) {
  return {
    id: row.id,
    name: row.name,
    manufacturer: row.manufacturer,
    priceInr: row.price_inr === null ? null : Number(row.price_inr),
    packSize: row.pack_size,
    composition: row.composition,
    type: row.medicine_type,
  };
}

async function search(query, limit) {
  const rows = unwrap(await supabase.rpc('search_medicines', { p_query: query, p_limit: limit }));
  return { query, medicines: rows.map(toMedicine), source: SOURCE };
}

async function getWithAlternatives(id) {
  const row = unwrap(await supabase.from('medicines').select('*').eq('id', id).maybeSingle());
  if (!row) throw ApiError.notFound('MEDICINE_NOT_FOUND', 'Medicine not found.');

  let alternatives = [];
  if (row.composition_key) {
    alternatives = unwrap(
      await supabase
        .from('medicines')
        .select('*')
        .eq('composition_key', row.composition_key)
        .eq('is_discontinued', false)
        .neq('id', row.id)
        .not('price_inr', 'is', null)
        .order('price_inr')
        .limit(10),
    ).map(toMedicine);
  }
  return {
    medicine: toMedicine(row),
    alternatives,
    note: 'Alternatives have the same active ingredients but may differ in strength, form or pack size. Always check with your doctor or pharmacist before switching.',
    source: SOURCE,
  };
}

module.exports = { search, getWithAlternatives, compositionKey, SOURCE };
