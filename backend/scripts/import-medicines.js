/* eslint-disable no-console */
// Imports the Indian medicine price list into the `medicines` table.
//
// Usage:
//   npm run import:medicines                      # downloads the dataset from GitHub
//   npm run import:medicines -- path/to/file.csv  # or a local copy
//   npm run import:medicines -- --dry-run         # parse and show a sample, write nothing
//
// Source: Indian Medicine Dataset (MIT licence), https://github.com/junioralive/Indian-Medicine-Dataset
// Columns: id, name, price(₹), Is_discontinued, manufacturer_name, type, pack_size_label,
//          short_composition1, short_composition2
// Safe to re-run: rows are upserted by (source, source_id).
const fs = require('node:fs');
const supabase = require('../src/config/supabase');
const { compositionKey } = require('../src/services/medicine.service');

const DEFAULT_URL = 'https://raw.githubusercontent.com/junioralive/Indian-Medicine-Dataset/main/DATA/indian_medicine_data.csv';
const SOURCE = 'indian-medicine-dataset';
const BATCH = 1000;

/** Minimal RFC 4180 CSV parser (quoted fields, embedded commas and newlines). */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.length > 1);
}

const clean = (v) => (v || '').replace(/\s+/g, ' ').trim() || null;

async function loadText(arg) {
  if (arg) return fs.readFileSync(arg, 'utf8');
  console.log(`Downloading ${DEFAULT_URL}`);
  const res = await fetch(DEFAULT_URL);
  if (!res.ok) throw new Error(`Download failed: ${res.status}`);
  return res.text();
}

(async () => {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const [header, ...rows] = parseCsv(await loadText(args.find((a) => !a.startsWith('--'))));
  const col = (name) => header.findIndex((h) => h.trim().toLowerCase().startsWith(name));
  const idx = {
    id: col('id'),
    name: col('name'),
    price: col('price'),
    discontinued: col('is_discontinued'),
    manufacturer: col('manufacturer'),
    type: col('type'),
    pack: col('pack_size'),
    comp1: col('short_composition1'),
    comp2: col('short_composition2'),
  };
  if (Object.values(idx).some((i) => i < 0)) throw new Error(`Unexpected columns: ${header.join(', ')}`);

  const records = rows
    .map((r) => {
      const composition = [clean(r[idx.comp1]), clean(r[idx.comp2])].filter(Boolean).join(' + ') || null;
      const price = Number.parseFloat(r[idx.price]);
      return {
        source: SOURCE,
        source_id: clean(r[idx.id]),
        name: clean(r[idx.name]),
        manufacturer: clean(r[idx.manufacturer]),
        price_inr: Number.isFinite(price) ? price : null,
        pack_size: clean(r[idx.pack]),
        composition,
        composition_key: compositionKey(composition),
        medicine_type: clean(r[idx.type]),
        is_discontinued: /^true$/i.test(clean(r[idx.discontinued]) || ''),
      };
    })
    .filter((r) => r.source_id && r.name);

  if (dryRun) {
    console.log(`Parsed ${records.length} medicines. Sample:`, records.slice(0, 2));
    return;
  }
  console.log(`Importing ${records.length} medicines...`);
  for (let i = 0; i < records.length; i += BATCH) {
    const { error } = await supabase.from('medicines').upsert(records.slice(i, i + BATCH), { onConflict: 'source,source_id' });
    if (error) throw new Error(`Batch at row ${i}: ${error.message}`);
    process.stdout.write(`\r  ${Math.min(i + BATCH, records.length)} / ${records.length}`);
  }
  console.log('\nDone.');
})().catch((err) => {
  console.error(`\nImport failed: ${err.message}`);
  process.exit(1);
});
