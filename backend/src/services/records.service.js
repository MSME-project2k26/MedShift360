const crypto = require('node:crypto');
const supabase = require('../config/supabase');
const ApiError = require('../utils/ApiError');
const logger = require('../utils/logger');
const { unwrap } = require('../utils/db');
const { calculateAge } = require('../utils/age');
const emergencyContactService = require('./emergencyContact.service');
const realtime = require('./realtime.service');

/**
 * Patient medical records (uploaded reports) and consent-based sharing with hospitals.
 *
 * A hospital can read a patient's health record only while a record share exists for it:
 * created when the patient consents during an emergency or a bed booking, revoked when the
 * request is cancelled or passed to another hospital, and expiring after SHARE_DAYS.
 */

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_DOCUMENTS = 30;
const SHARE_DAYS = 7;

const DOCUMENT_KINDS = {
  lab_report: 'Lab report',
  prescription: 'Prescription',
  discharge_summary: 'Discharge summary',
  scan: 'Scan / X-ray',
  vaccination: 'Vaccination record',
  other: 'Other',
};

const META_COLUMNS = 'id, patient_id, kind, title, document_date, mime_type, size_bytes, sha256, created_at';

/** Checks the file really is what its type says (first bytes), so renamed files are refused. */
function sniffMime(buffer) {
  if (buffer.length < 12) return null;
  if (buffer.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buffer.subarray(0, 4).toString('latin1') === 'RIFF' && buffer.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

function toDocument(row) {
  return {
    id: row.id,
    kind: row.kind,
    kindLabel: DOCUMENT_KINDS[row.kind] ?? row.kind,
    title: row.title,
    documentDate: row.document_date,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    sha256: row.sha256,
    createdAt: row.created_at,
  };
}

// ---------------------------------------------------------------------
// Documents (patient side)
// ---------------------------------------------------------------------

async function listDocuments(patientId) {
  const rows = unwrap(
    await supabase.from('medical_documents').select(META_COLUMNS).eq('patient_id', patientId).order('created_at', { ascending: false }),
  );
  return rows.map(toDocument);
}

async function upload(patientId, actorId, { kind, title, documentDate, mimeType, buffer }) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw ApiError.badRequest('FILE_REQUIRED', 'Please choose a PDF or photo of the report.');
  }
  if (buffer.length > MAX_BYTES) throw ApiError.badRequest('FILE_TOO_LARGE', 'Files must be 5 MB or smaller.');
  const actual = sniffMime(buffer);
  if (!actual || actual !== mimeType) {
    throw ApiError.badRequest('UNSUPPORTED_FILE', 'Only PDF, JPG, PNG or WEBP files can be uploaded.');
  }
  const { count, error } = await supabase.from('medical_documents').select('id', { count: 'exact', head: true }).eq('patient_id', patientId);
  if (error) unwrap({ error });
  if (count >= MAX_DOCUMENTS) {
    throw ApiError.badRequest('DOCUMENT_LIMIT', `You can keep up to ${MAX_DOCUMENTS} documents. Delete an old one first.`);
  }

  const row = unwrap(
    await supabase
      .from('medical_documents')
      .insert({
        patient_id: patientId,
        uploaded_by: actorId,
        kind,
        title,
        document_date: documentDate ?? null,
        mime_type: actual,
        size_bytes: buffer.length,
        sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
        content: `\\x${buffer.toString('hex')}`,
      })
      .select(META_COLUMNS)
      .single(),
  );
  return toDocument(row);
}

async function remove(patientId, documentId) {
  const rows = unwrap(await supabase.from('medical_documents').delete().eq('id', documentId).eq('patient_id', patientId).select('id'));
  if (!rows.length) throw ApiError.notFound('DOCUMENT_NOT_FOUND', 'Document not found.');
}

/** The file bytes of one document, or 404. */
async function readFile(documentId) {
  const row = unwrap(
    await supabase.from('medical_documents').select('patient_id, title, mime_type, content').eq('id', documentId).maybeSingle(),
  );
  if (!row) throw ApiError.notFound('DOCUMENT_NOT_FOUND', 'Document not found.');
  const hex = typeof row.content === 'string' && row.content.startsWith('\\x') ? row.content.slice(2) : '';
  return { patientId: row.patient_id, title: row.title, mimeType: row.mime_type, buffer: Buffer.from(hex, 'hex') };
}

async function readOwnFile(patientId, documentId) {
  const file = await readFile(documentId);
  if (file.patientId !== patientId) throw ApiError.notFound('DOCUMENT_NOT_FOUND', 'Document not found.');
  return file;
}

// ---------------------------------------------------------------------
// Shares
// ---------------------------------------------------------------------

/** Gives the hospital access to the patient's record (idempotent per request). */
async function share({ patientId, hospitalId, reason, sourceId }) {
  const expiresAt = new Date(Date.now() + SHARE_DAYS * 24 * 3600 * 1000).toISOString();
  const { error } = await supabase
    .from('record_shares')
    .upsert(
      { patient_id: patientId, hospital_id: hospitalId, reason, source_id: sourceId, expires_at: expiresAt, revoked_at: null },
      { onConflict: 'hospital_id,reason,source_id' },
    );
  if (error) {
    logger.error('Record share failed', { error: error.message });
    return;
  }
  realtime.toHospital(hospitalId, 'record.shared', { patientId, reason, sourceId });
}

/** Ends access for one request (all hospitals, or one). */
async function revoke({ reason, sourceId, hospitalId = null }) {
  let query = supabase.from('record_shares').update({ revoked_at: new Date().toISOString() }).eq('reason', reason).eq('source_id', sourceId).is('revoked_at', null);
  if (hospitalId) query = query.eq('hospital_id', hospitalId);
  const { error } = await query;
  if (error) logger.error('Record share revoke failed', { error: error.message });
}

async function hasAccess(hospitalId, patientId) {
  const { data, error } = await supabase
    .from('record_shares')
    .select('id')
    .eq('hospital_id', hospitalId)
    .eq('patient_id', patientId)
    .is('revoked_at', null)
    .gt('expires_at', new Date().toISOString())
    .limit(1);
  if (error) unwrap({ error });
  return data.length > 0;
}

async function requireAccess(hospitalId, patientId) {
  if (!(await hasAccess(hospitalId, patientId))) {
    throw ApiError.forbidden('RECORD_NOT_SHARED', 'This patient has not shared their health record with your hospital.');
  }
}

/** Everything the hospital needs about a patient: profile, contacts and documents. */
async function healthRecord(patientId) {
  const [user, profile, contacts, documents] = await Promise.all([
    supabase.from('users').select('id, full_name, phone, email').eq('id', patientId).maybeSingle().then(unwrap),
    supabase.from('patient_profiles').select('*').eq('user_id', patientId).maybeSingle().then(unwrap),
    emergencyContactService.list(patientId),
    listDocuments(patientId),
  ]);
  if (!user) throw ApiError.notFound('PATIENT_NOT_FOUND', 'Patient not found.');
  const p = profile ?? {};
  return {
    patient: {
      id: user.id,
      fullName: user.full_name,
      phone: user.phone,
      email: user.email,
      dateOfBirth: p.date_of_birth ?? null,
      age: calculateAge(p.date_of_birth),
      gender: p.gender ?? null,
      bloodGroup: p.blood_group ?? null,
      heightCm: p.height_cm === undefined || p.height_cm === null ? null : Number(p.height_cm),
      weightKg: p.weight_kg === undefined || p.weight_kg === null ? null : Number(p.weight_kg),
      address: [p.address_line1, p.address_line2, p.city, p.state, p.pincode].filter(Boolean).join(', ') || null,
      city: p.city ?? null,
      state: p.state ?? null,
      pincode: p.pincode ?? null,
      chronicConditions: p.chronic_conditions ?? [],
      allergies: p.allergies ?? [],
      currentMedications: p.current_medications ?? [],
      disabilities: p.disabilities ?? [],
      mobilityAid: p.mobility_aid ?? null,
      hearingImpaired: p.hearing_impaired ?? false,
      visionImpaired: p.vision_impaired ?? false,
      livesAlone: p.lives_alone ?? false,
      abhaNumber: p.abha_number ?? null,
      pmjayId: p.pmjay_id ?? null,
      insuranceProvider: p.insurance_provider ?? null,
      preferredLanguage: p.preferred_language ?? null,
    },
    emergencyContacts: contacts.map((c) => ({ name: c.name, relationship: c.relationship, phone: c.phone, isPrimary: c.isPrimary })),
    documents,
  };
}

module.exports = {
  DOCUMENT_KINDS,
  MAX_BYTES,
  sniffMime,
  listDocuments,
  upload,
  remove,
  readFile,
  readOwnFile,
  share,
  revoke,
  hasAccess,
  requireAccess,
  healthRecord,
};
