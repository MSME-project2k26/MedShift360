const crypto = require('node:crypto');
const supabase = require('../config/supabase');
const env = require('../config/env');
const ApiError = require('../utils/ApiError');
const logger = require('../utils/logger');
const { unwrap } = require('../utils/db');
const realtime = require('./realtime.service');
const records = require('./records.service');
const { buildBundle } = require('./fhir');

/**
 * Connection to each hospital's own system (HIS / CRM / EMR).
 *
 * When an emergency or booking reaches a hospital that has an integration, an HL7 FHIR R4
 * Bundle is POSTed to its endpoint with these headers:
 *   Content-Type: application/fhir+json
 *   X-MedShift-Event: emergency.assigned | emergency.cancelled | booking.confirmed | booking.cancelled | test
 *   X-MedShift-Delivery: <uuid>
 *   X-MedShift-Timestamp: <unix seconds>
 *   X-MedShift-Signature: sha256=<hex HMAC-SHA256 of "<timestamp>.<body>" with the integration secret>
 * Documents are linked (not embedded) with signed download URLs valid for DOC_LINK_HOURS,
 * and only while the patient's record share with that hospital is active.
 */

const TIMEOUT_MS = 8000;
const RETRY_DELAYS_MS = [0, 1500, 5000];
const DOC_LINK_HOURS = 24;

const sign = (secret, payload) => crypto.createHmac('sha256', secret).update(payload).digest('hex');

// ---------------------------------------------------------------------
// Signed document links
// ---------------------------------------------------------------------
const linkKey = () => crypto.createHash('sha256').update(`doc-links:${env.JWT_ACCESS_SECRET}`).digest();

function documentUrl(documentId, hospitalId) {
  const exp = Math.floor(Date.now() / 1000) + DOC_LINK_HOURS * 3600;
  const sig = crypto.createHmac('sha256', linkKey()).update(`${documentId}.${hospitalId}.${exp}`).digest('hex');
  return `${env.PUBLIC_API_URL}/integrations/documents/${documentId}?h=${hospitalId}&exp=${exp}&sig=${sig}`;
}

/** Serves a document to a hospital system from a signed link. */
async function documentFromLink(documentId, { h, exp, sig }) {
  const expected = crypto.createHmac('sha256', linkKey()).update(`${documentId}.${h}.${exp}`).digest('hex');
  const valid =
    typeof sig === 'string' &&
    sig.length === expected.length &&
    crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected)) &&
    Number(exp) > Date.now() / 1000;
  if (!valid) throw ApiError.forbidden('LINK_EXPIRED', 'This document link is invalid or has expired.');
  const file = await records.readFile(documentId);
  await records.requireAccess(h, file.patientId);
  return file;
}

// ---------------------------------------------------------------------
// Configuration (staff)
// ---------------------------------------------------------------------

function toConfig(row) {
  if (!row) return null;
  return {
    endpointUrl: row.endpoint_url,
    enabled: row.enabled,
    // Shown once in full when created; afterwards only the last 4 characters
    secretHint: `••••${row.secret.slice(-4)}`,
    updatedAt: row.updated_at,
  };
}

function validateEndpoint(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw ApiError.badRequest('INVALID_ENDPOINT', 'Enter a valid URL, e.g. https://his.hospital.in/fhir/medshift.');
  }
  if (env.isProduction) {
    const privateHost = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[?::1\]?$)/i.test(parsed.hostname);
    if (parsed.protocol !== 'https:' || privateHost) {
      throw ApiError.badRequest('INVALID_ENDPOINT', 'The hospital system endpoint must be a public https:// address.');
    }
  }
  return parsed.toString();
}

async function getConfig(hospitalId) {
  return unwrap(await supabase.from('hospital_integrations').select('*').eq('hospital_id', hospitalId).maybeSingle());
}

async function setConfig(hospitalId, { endpointUrl, enabled, rotateSecret }) {
  const existing = await getConfig(hospitalId);
  const secret = !existing || rotateSecret ? `whsec_${crypto.randomBytes(24).toString('hex')}` : existing.secret;
  const row = unwrap(
    await supabase
      .from('hospital_integrations')
      .upsert({ hospital_id: hospitalId, endpoint_url: validateEndpoint(endpointUrl), enabled, secret }, { onConflict: 'hospital_id' })
      .select('*')
      .single(),
  );
  // The full secret is returned only when it is new, so the hospital can configure verification
  return { ...toConfig(row), ...(!existing || rotateSecret ? { secret } : {}) };
}

async function recentEvents(hospitalId, limit = 20) {
  const rows = unwrap(
    await supabase.from('integration_events').select('*').eq('hospital_id', hospitalId).order('created_at', { ascending: false }).limit(limit),
  );
  return rows.map(toEvent);
}

function toEvent(row) {
  return {
    id: row.id,
    event: row.event,
    entityType: row.entity_type,
    entityId: row.entity_id,
    status: row.status,
    httpStatus: row.http_status,
    error: row.error,
    attempts: row.attempts,
    durationMs: row.duration_ms,
    resourceCount: row.resource_count,
    createdAt: row.created_at,
  };
}

/** Latest delivery status per request, for the dashboard cards. */
async function statusFor(entityType, entityIds) {
  if (!entityIds.length) return new Map();
  const rows = unwrap(
    await supabase.from('integration_events').select('*').eq('entity_type', entityType).in('entity_id', entityIds).order('created_at', { ascending: false }),
  );
  const map = new Map();
  for (const r of rows) if (!map.has(r.entity_id)) map.set(r.entity_id, toEvent(r));
  return map;
}

// ---------------------------------------------------------------------
// Delivery
// ---------------------------------------------------------------------

async function post(config, event, bundle) {
  const body = JSON.stringify(bundle);
  const timestamp = Math.floor(Date.now() / 1000);
  const res = await fetch(config.endpoint_url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/fhir+json',
      'User-Agent': 'MedShift360-Integration/1.0',
      'X-MedShift-Event': event,
      'X-MedShift-Delivery': crypto.randomUUID(),
      'X-MedShift-Timestamp': String(timestamp),
      'X-MedShift-Signature': `sha256=${sign(config.secret, `${timestamp}.${body}`)}`,
    },
    body,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { httpStatus: res.status });
  return res.status;
}

/** Sends a bundle with retries and records the outcome. Never throws. */
async function deliver(hospitalId, { event, entityType, entityId, bundle }) {
  const config = await getConfig(hospitalId).catch(() => null);
  if (!config || !config.enabled) return null;

  const started = Date.now();
  let attempts = 0;
  let httpStatus = null;
  let error = null;
  for (const delay of RETRY_DELAYS_MS) {
    if (delay) await new Promise((r) => setTimeout(r, delay));
    attempts += 1;
    try {
      httpStatus = await post(config, event, bundle);
      error = null;
      break;
    } catch (err) {
      httpStatus = err.httpStatus ?? null;
      error = err.name === 'TimeoutError' ? 'Timed out' : err.message;
      // 4xx other than 408/429 will not succeed on retry
      if (httpStatus && httpStatus < 500 && ![408, 429].includes(httpStatus)) break;
    }
  }

  const { data: row, error: logError } = await supabase
    .from('integration_events')
    .insert({
      hospital_id: hospitalId,
      event,
      entity_type: entityType,
      entity_id: entityId,
      status: error ? 'failed' : 'delivered',
      http_status: httpStatus,
      error,
      attempts,
      duration_ms: Date.now() - started,
      resource_count: bundle.entry?.length ?? 0,
    })
    .select('*')
    .single();
  if (logError) logger.error('Integration event log failed', { error: logError.message });
  if (error) logger.warn('Hospital system delivery failed', { hospitalId, event, error });
  if (row) realtime.toHospital(hospitalId, 'integration.event', toEvent(row));
  return row ? toEvent(row) : null;
}

/** Builds and sends the FHIR bundle for an emergency or booking at a hospital. */
async function sendRequest({ kind, request, hospitalId, patientId, event }) {
  try {
    const record = await records.healthRecord(patientId);
    // Without the patient's consent only the request itself is sent, not their record
    if (!request.shareRecords) {
      record.documents = [];
      record.patient.chronicConditions = [];
      record.patient.allergies = [];
      record.patient.currentMedications = [];
    }
    const bundle = buildBundle({ kind, record, request, event, documentUrl: (docId) => documentUrl(docId, hospitalId) });
    return await deliver(hospitalId, { event, entityType: kind, entityId: request.id, bundle });
  } catch (err) {
    logger.error('Building hospital system message failed', { event, error: err.message });
    return null;
  }
}

/** Sends a sample bundle so staff can check their endpoint. */
async function sendTest(hospitalId) {
  const config = await getConfig(hospitalId);
  if (!config) throw ApiError.badRequest('NO_INTEGRATION', 'Add your hospital system endpoint first.');
  const bundle = {
    resourceType: 'Bundle',
    type: 'collection',
    timestamp: new Date().toISOString(),
    meta: { tag: [{ system: 'https://medshift360.in/fhir/event', code: 'test' }] },
    entry: [{ fullUrl: 'urn:uuid:00000000-0000-4000-8000-000000000000', resource: { resourceType: 'Patient', id: '00000000-0000-4000-8000-000000000000', name: [{ text: 'MedShift360 Test Patient' }] } }],
  };
  return deliver(hospitalId, { event: 'test', entityType: 'test', entityId: null, bundle });
}

module.exports = {
  documentUrl,
  documentFromLink,
  getConfig,
  setConfig,
  toConfig,
  recentEvents,
  statusFor,
  deliver,
  sendRequest,
  sendTest,
  sign,
};
