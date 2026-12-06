const { sendSuccess } = require('../utils/response');
const staffService = require('../services/staff.service');
const { audit } = require('../services/audit.service');

// Hospital staff dashboard. requireStaff (routes/staff.routes.js) sets req.staffHospital.

const hospitalId = (req) => req.staffHospital.id;
const auditAction = (req, action, metadata) =>
  audit({ actorId: req.user.id, action, metadata: { hospitalId: hospitalId(req), ...metadata }, ip: req.ip });

/** GET /staff/dashboard */
async function dashboard(req, res) {
  const data = await staffService.dashboard(req.user.id);
  return sendSuccess(res, { data });
}

/** PATCH /staff/beds */
async function setBeds(req, res) {
  const beds = await staffService.setBeds(hospitalId(req), req.user.id, req.body.beds);
  auditAction(req, 'staff.beds_updated', { beds: req.body.beds });
  return sendSuccess(res, { message: 'Bed counts updated.', data: { beds } });
}

/** GET /staff/emergencies?scope=active|all */
async function listEmergencies(req, res) {
  const emergencies = await staffService.listEmergencies(hospitalId(req), req.validatedQuery);
  return sendSuccess(res, { data: { emergencies } });
}

/** POST /staff/emergencies/:emergencyId/:action  (accept | en_route | arrived | admit | decline) */
function emergencyAction(action) {
  return async (req, res) => {
    const emergency = await staffService.actOnEmergency(hospitalId(req), req.user.id, req.params.emergencyId, action, req.body.note);
    auditAction(req, `staff.emergency_${action}`, { emergencyId: req.params.emergencyId });
    return sendSuccess(res, { message: 'Updated.', data: { emergency } });
  };
}

/** GET /staff/bookings?scope=active|all */
async function listBookings(req, res) {
  const bookings = await staffService.listBookings(hospitalId(req), req.validatedQuery);
  return sendSuccess(res, { data: { bookings } });
}

/** POST /staff/bookings/:bookingId/:action  (admit | reject) */
function bookingAction(action) {
  return async (req, res) => {
    const booking = await staffService.actOnBooking(hospitalId(req), req.user.id, req.params.bookingId, action, req.body.note);
    auditAction(req, `staff.booking_${action}`, { bookingId: req.params.bookingId });
    return sendSuccess(res, { message: 'Updated.', data: { booking } });
  };
}

/** GET /staff/admissions?scope=active|all */
async function listAdmissions(req, res) {
  const admissions = await staffService.listAdmissions(hospitalId(req), req.validatedQuery);
  return sendSuccess(res, { data: { admissions } });
}

/** POST /staff/admissions/:admissionId/discharge */
async function discharge(req, res) {
  const admission = await staffService.discharge(hospitalId(req), req.user.id, req.params.admissionId, req.body.note);
  auditAction(req, 'staff.discharged', { admissionId: req.params.admissionId });
  return sendSuccess(res, { message: 'Patient discharged.', data: { admission } });
}

/** GET /staff/analytics?days=7 */
async function analytics(req, res) {
  const data = await staffService.analytics(hospitalId(req), req.validatedQuery.days);
  return sendSuccess(res, { data });
}

module.exports = {
  dashboard,
  setBeds,
  listEmergencies,
  emergencyAction,
  listBookings,
  bookingAction,
  listAdmissions,
  discharge,
  analytics,
};
