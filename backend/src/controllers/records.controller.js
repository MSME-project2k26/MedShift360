const { sendSuccess } = require('../utils/response');
const records = require('../services/records.service');
const integration = require('../services/integration.service');
const { audit } = require('../services/audit.service');

// Medical records for one patient (req.subjectId), the hospital view of a shared record,
// and the hospital system (HIS / CRM) connection.

/** Sends file bytes inline (opened in the browser), never cached by shared proxies. */
function sendFile(res, file) {
  res.set({
    'Content-Type': file.mimeType,
    'Content-Length': String(file.buffer.length),
    'Content-Disposition': `inline; filename="${file.title.replace(/[^\w .-]/g, '_')}"`,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(file.buffer);
}

// ---------------- Patient ----------------

/** GET .../documents */
async function listDocuments(req, res) {
  const documents = await records.listDocuments(req.subjectId);
  return sendSuccess(res, { data: { documents } });
}

/** POST .../documents?kind=&title=&documentDate=  (body: the raw PDF / image) */
async function uploadDocument(req, res) {
  const document = await records.upload(req.subjectId, req.user.id, {
    ...req.validatedQuery,
    mimeType: (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase(),
    buffer: req.body,
  });
  audit({ actorId: req.user.id, subjectId: req.subjectId, action: 'document.uploaded', metadata: { documentId: document.id, kind: document.kind }, ip: req.ip });
  return sendSuccess(res, { status: 201, message: 'Document saved.', data: { document } });
}

/** GET .../documents/:documentId/file */
async function documentFile(req, res) {
  sendFile(res, await records.readOwnFile(req.subjectId, req.params.documentId));
}

/** DELETE .../documents/:documentId */
async function deleteDocument(req, res) {
  await records.remove(req.subjectId, req.params.documentId);
  audit({ actorId: req.user.id, subjectId: req.subjectId, action: 'document.deleted', metadata: { documentId: req.params.documentId }, ip: req.ip });
  return sendSuccess(res, { message: 'Document deleted.' });
}

// ---------------- Hospital staff ----------------

/** GET /staff/patients/:patientId/record - only while the patient's share is active */
async function staffPatientRecord(req, res) {
  await records.requireAccess(req.staffHospital.id, req.params.patientId);
  const record = await records.healthRecord(req.params.patientId);
  audit({ actorId: req.user.id, subjectId: req.params.patientId, action: 'staff.record_viewed', metadata: { hospitalId: req.staffHospital.id }, ip: req.ip });
  return sendSuccess(res, { data: record });
}

/** GET /staff/documents/:documentId/file */
async function staffDocumentFile(req, res) {
  const file = await records.readFile(req.params.documentId);
  await records.requireAccess(req.staffHospital.id, file.patientId);
  audit({ actorId: req.user.id, subjectId: file.patientId, action: 'staff.document_opened', metadata: { documentId: req.params.documentId, hospitalId: req.staffHospital.id }, ip: req.ip });
  sendFile(res, file);
}

/** GET /staff/integration */
async function getIntegration(req, res) {
  const [config, events] = await Promise.all([integration.getConfig(req.staffHospital.id), integration.recentEvents(req.staffHospital.id)]);
  return sendSuccess(res, { data: { config: integration.toConfig(config), events } });
}

/** PUT /staff/integration */
async function setIntegration(req, res) {
  const config = await integration.setConfig(req.staffHospital.id, req.body);
  audit({ actorId: req.user.id, action: 'staff.integration_updated', metadata: { hospitalId: req.staffHospital.id, endpointUrl: config.endpointUrl, enabled: config.enabled }, ip: req.ip });
  return sendSuccess(res, { message: 'Hospital system connection saved.', data: { config } });
}

/** POST /staff/integration/test */
async function testIntegration(req, res) {
  const event = await integration.sendTest(req.staffHospital.id);
  return sendSuccess(res, { message: event?.status === 'delivered' ? 'Test message delivered.' : 'Test message failed.', data: { event } });
}

// ---------------- Hospital system (signed link, no login) ----------------

/** GET /integrations/documents/:documentId?h=&exp=&sig= */
async function signedDocument(req, res) {
  sendFile(res, await integration.documentFromLink(req.params.documentId, req.validatedQuery));
}

module.exports = {
  listDocuments,
  uploadDocument,
  documentFile,
  deleteDocument,
  staffPatientRecord,
  staffDocumentFile,
  getIntegration,
  setIntegration,
  testIntegration,
  signedDocument,
};
