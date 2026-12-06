const express = require('express');
const { Router } = express;
const validate = require('../middleware/validate');
const { otpLimiter, placesLimiter, emergencyLimiter, assistantLimiter } = require('../middleware/rateLimit');
const schemas = require('../validators/profile.schemas');
const careSchemas = require('../validators/care.schemas');
const profile = require('../controllers/profile.controller');
const places = require('../controllers/places.controller');
const care = require('../controllers/care.controller');
const misc = require('../controllers/misc.controller');
const recordsCtl = require('../controllers/records.controller');
const placesSchemas = require('../validators/places.schemas');
const { uuidParam } = require('./params');

/**
 * Routes that act on one patient (req.subjectId). Mounted twice:
 *   /users/me/...                 -> the logged-in user
 *   /dependents/:patientId/...    -> an elderly person the caregiver manages
 */
const router = Router();

router.param('contactId', uuidParam('EMERGENCY_CONTACT_NOT_FOUND', 'Emergency contact not found.'));
router.param('bookingId', uuidParam('BOOKING_NOT_FOUND', 'Booking not found.'));
router.param('emergencyId', uuidParam('EMERGENCY_NOT_FOUND', 'Emergency request not found.'));
router.param('documentId', uuidParam('DOCUMENT_NOT_FOUND', 'Document not found.'));

router.get('/profile', profile.getProfile);
router.patch('/profile', validate({ body: schemas.updateProfile }), profile.updateProfile);
router.get('/medical-summary', profile.getMedicalSummary);

// Doctors near the patient for the conditions in their profile (live OpenStreetMap data)
router.get('/suggested-doctors', placesLimiter, validate({ query: placesSchemas.suggestedDoctors }), places.suggestedDoctors);

router.get('/aadhaar', profile.getAadhaarStatus);
router.post('/aadhaar/send-otp', otpLimiter, validate({ body: schemas.aadhaarSendOtp }), profile.sendAadhaarOtp);
router.post('/aadhaar/verify-otp', validate({ body: schemas.aadhaarVerifyOtp }), profile.verifyAadhaarOtp);

router.get('/emergency-contacts', profile.listEmergencyContacts);
router.post('/emergency-contacts', validate({ body: schemas.createEmergencyContact }), profile.createEmergencyContact);
router.patch('/emergency-contacts/:contactId', validate({ body: schemas.updateEmergencyContact }), profile.updateEmergencyContact);
router.delete('/emergency-contacts/:contactId', profile.deleteEmergencyContact);

// Bed bookings
router.get('/bookings', care.listBookings);
router.post('/bookings', validate({ body: careSchemas.createBooking }), care.createBooking);
router.get('/bookings/:bookingId', care.getBooking);
router.post('/bookings/:bookingId/cancel', care.cancelBooking);

// Emergency requests
router.get('/emergencies', care.listEmergencies);
router.post('/emergencies', emergencyLimiter, validate({ body: careSchemas.createEmergency }), care.createEmergency);
router.get('/emergencies/:emergencyId', care.getEmergency);
router.post('/emergencies/:emergencyId/cancel', care.cancelEmergency);
router.post('/emergencies/:emergencyId/retry', emergencyLimiter, care.retryEmergency);

// Recent bookings and emergencies (home screen)
router.get('/activity', care.activity);

// Medical records (reports, prescriptions, scans). Upload body is the raw file.
router.get('/documents', recordsCtl.listDocuments);
router.post(
  '/documents',
  express.raw({ type: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'], limit: '5mb' }),
  validate({ query: careSchemas.documentUpload }),
  recordsCtl.uploadDocument,
);
router.get('/documents/:documentId/file', recordsCtl.documentFile);
router.delete('/documents/:documentId', recordsCtl.deleteDocument);

// AI health assistant, personalised with this patient's profile
router.post('/assistant/chat', assistantLimiter, validate({ body: careSchemas.assistantChat }), misc.assistantChat);

module.exports = router;
