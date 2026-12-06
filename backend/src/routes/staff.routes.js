const { Router } = require('express');
const validate = require('../middleware/validate');
const { authenticate, authorize } = require('../middleware/auth');
const schemas = require('../validators/care.schemas');
const staff = require('../controllers/staff.controller');
const staffService = require('../services/staff.service');
const recordsCtl = require('../controllers/records.controller');
const { uuidParam } = require('./params');

/** Hospital staff dashboard. Every route acts on the staff member's own hospital. */
const router = Router();

router.use(authenticate, authorize('hospital_staff'), async (req, res, next) => {
  req.staffHospital = (await staffService.getStaffHospital(req.user.id)).hospital;
  next();
});

router.param('emergencyId', uuidParam('EMERGENCY_NOT_FOUND', 'Emergency request not found.'));
router.param('bookingId', uuidParam('BOOKING_NOT_FOUND', 'Booking not found.'));
router.param('admissionId', uuidParam('ADMISSION_NOT_FOUND', 'Admission not found.'));
router.param('patientId', uuidParam('PATIENT_NOT_FOUND', 'Patient not found.'));
router.param('documentId', uuidParam('DOCUMENT_NOT_FOUND', 'Document not found.'));

router.get('/dashboard', staff.dashboard);
router.get('/analytics', validate({ query: schemas.analyticsQuery }), staff.analytics);

router.patch('/beds', validate({ body: schemas.setBeds }), staff.setBeds);

router.get('/emergencies', validate({ query: schemas.listScope }), staff.listEmergencies);
for (const action of ['accept', 'en_route', 'arrived', 'admit', 'decline']) {
  router.post(`/emergencies/:emergencyId/${action}`, validate({ body: schemas.staffAction }), staff.emergencyAction(action));
}

router.get('/bookings', validate({ query: schemas.listScope }), staff.listBookings);
for (const action of ['admit', 'reject']) {
  router.post(`/bookings/:bookingId/${action}`, validate({ body: schemas.staffAction }), staff.bookingAction(action));
}

// Patient health record shared with this hospital (profile, contacts, reports)
router.get('/patients/:patientId/record', recordsCtl.staffPatientRecord);
router.get('/documents/:documentId/file', recordsCtl.staffDocumentFile);

// Connection to the hospital's own system (HIS / CRM) over HL7 FHIR
router.get('/integration', recordsCtl.getIntegration);
router.put('/integration', validate({ body: schemas.integrationConfig }), recordsCtl.setIntegration);
router.post('/integration/test', recordsCtl.testIntegration);

router.get('/admissions', validate({ query: schemas.listScope }), staff.listAdmissions);
router.post('/admissions/:admissionId/discharge', validate({ body: schemas.staffAction }), staff.discharge);

module.exports = router;
