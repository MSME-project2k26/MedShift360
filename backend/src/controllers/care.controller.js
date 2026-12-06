const { sendSuccess } = require('../utils/response');
const bookingService = require('../services/booking.service');
const emergencyService = require('../services/emergency.service');
const { audit } = require('../services/audit.service');

// Bookings and emergencies for one patient (req.subjectId): the logged-in user for
// /users/me/*, or an elderly dependent for /dependents/:patientId/*.

const auditAction = (req, action, metadata) =>
  audit({ actorId: req.user.id, subjectId: req.subjectId, action, metadata, ip: req.ip });

// ---------------- Bookings ----------------

/** POST .../bookings */
async function createBooking(req, res) {
  const data = await bookingService.create(req.subjectId, req.user.id, req.body);
  auditAction(req, 'booking.created', { bookingId: data.id, hospitalId: data.hospital.id, bedCategory: data.bedCategory });
  return sendSuccess(res, { status: 201, message: 'Bed booked.', data: { booking: data } });
}

/** GET .../bookings */
async function listBookings(req, res) {
  const bookings = await bookingService.listForPatient(req.subjectId);
  return sendSuccess(res, { data: { bookings } });
}

/** GET .../bookings/:bookingId */
async function getBooking(req, res) {
  const booking = await bookingService.getForPatient(req.subjectId, req.params.bookingId);
  return sendSuccess(res, { data: { booking } });
}

/** POST .../bookings/:bookingId/cancel */
async function cancelBooking(req, res) {
  const booking = await bookingService.cancel(req.subjectId, req.user.id, req.params.bookingId);
  auditAction(req, 'booking.cancelled', { bookingId: booking.id });
  return sendSuccess(res, { message: 'Booking cancelled.', data: { booking } });
}

// ---------------- Emergencies ----------------

/** POST .../emergencies */
async function createEmergency(req, res) {
  const emergency = await emergencyService.create(req.subjectId, req.user.id, req.body);
  auditAction(req, 'emergency.created', { emergencyId: emergency.id, priority: emergency.priority, status: emergency.status });
  return sendSuccess(res, { status: 201, message: emergency.statusText, data: { emergency } });
}

/** GET .../emergencies */
async function listEmergencies(req, res) {
  const emergencies = await emergencyService.listForPatient(req.subjectId);
  return sendSuccess(res, { data: { emergencies } });
}

/** GET .../emergencies/:emergencyId */
async function getEmergency(req, res) {
  const emergency = await emergencyService.getForPatient(req.subjectId, req.params.emergencyId);
  return sendSuccess(res, { data: { emergency } });
}

/** POST .../emergencies/:emergencyId/cancel */
async function cancelEmergency(req, res) {
  const emergency = await emergencyService.cancel(req.subjectId, req.user.id, req.params.emergencyId);
  auditAction(req, 'emergency.cancelled', { emergencyId: emergency.id });
  return sendSuccess(res, { message: 'Emergency request cancelled.', data: { emergency } });
}

/** POST .../emergencies/:emergencyId/retry */
async function retryEmergency(req, res) {
  const emergency = await emergencyService.retry(req.subjectId, req.user.id, req.params.emergencyId);
  return sendSuccess(res, { message: emergency.statusText, data: { emergency } });
}

// ---------------- Activity ----------------

/** GET .../activity - bookings and emergencies, newest first, with what is still in progress. */
async function activity(req, res) {
  const [bookings, emergencies] = await Promise.all([
    bookingService.listForPatient(req.subjectId, { limit: 10 }),
    emergencyService.listForPatient(req.subjectId, { limit: 10 }),
  ]);
  const items = [
    ...bookings.map((b) => ({ kind: 'booking', id: b.id, at: b.createdAt, status: b.status, booking: b })),
    ...emergencies.map((e) => ({ kind: 'emergency', id: e.id, at: e.createdAt, status: e.status, emergency: e })),
  ].sort((a, b) => (a.at < b.at ? 1 : -1));
  return sendSuccess(res, {
    data: {
      activeEmergency: emergencies.find((e) => emergencyService.OPEN_STATUSES.includes(e.status) || e.status === 'no_hospital') ?? null,
      activeBooking: bookings.find((b) => b.status === 'confirmed') ?? null,
      items: items.slice(0, 15),
    },
  });
}

module.exports = {
  createBooking,
  listBookings,
  getBooking,
  cancelBooking,
  createEmergency,
  listEmergencies,
  getEmergency,
  cancelEmergency,
  retryEmergency,
  activity,
};
