const { sendSuccess } = require('../utils/response');
const medicineService = require('../services/medicine.service');
const assistantService = require('../services/assistant.service');
const inbox = require('../services/inbox.service');
const realtime = require('../services/realtime.service');
const staffService = require('../services/staff.service');

// ---------------- Medicines ----------------

/** GET /medicines/search?q= */
async function searchMedicines(req, res) {
  const { q, limit } = req.validatedQuery;
  const data = await medicineService.search(q, limit);
  return sendSuccess(res, { data });
}

/** GET /medicines/:medicineId */
async function getMedicine(req, res) {
  const data = await medicineService.getWithAlternatives(Number(req.params.medicineId));
  return sendSuccess(res, { data });
}

// ---------------- AI assistant ----------------

/** POST .../assistant/chat (acts on req.subjectId) */
async function assistantChat(req, res) {
  const data = await assistantService.chat(req.subjectId, req.body.messages);
  return sendSuccess(res, { data });
}

// ---------------- Notifications ----------------

/** GET /notifications */
async function listNotifications(req, res) {
  const data = await inbox.list(req.user.id);
  return sendSuccess(res, { data });
}

/** POST /notifications/read  { ids?: number[] } (empty = all) */
async function markNotificationsRead(req, res) {
  const data = await inbox.markRead(req.user.id, req.body.ids);
  return sendSuccess(res, { data });
}

// ---------------- Live events ----------------

/** GET /events - Server-Sent Events stream for the logged-in user (and their hospital, for staff). */
async function events(req, res) {
  const channels = [`user:${req.user.id}`, 'beds'];
  if (req.user.role === 'hospital_staff') {
    const { hospital } = await staffService.getStaffHospital(req.user.id).catch(() => ({}));
    if (hospital) channels.push(`hospital:${hospital.id}`);
  }
  realtime.stream(req, res, channels);
}

module.exports = { searchMedicines, getMedicine, assistantChat, listNotifications, markNotificationsRead, events };
