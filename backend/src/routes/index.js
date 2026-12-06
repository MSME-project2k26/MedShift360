const { Router } = require('express');
const validate = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const { sendSuccess } = require('../utils/response');
const ApiError = require('../utils/ApiError');
const careSchemas = require('../validators/care.schemas');
const misc = require('../controllers/misc.controller');
const recordsCtl = require('../controllers/records.controller');
const { uuidParam } = require('./params');
const authRoutes = require('./auth.routes');
const usersRoutes = require('./users.routes');
const dependentsRoutes = require('./dependents.routes');
const hospitalsRoutes = require('./hospitals.routes');
const staffRoutes = require('./staff.routes');

const router = Router();

router.get('/health', (req, res) =>
  sendSuccess(res, {
    data: { status: 'ok', uptimeSeconds: Math.round(process.uptime()), timestamp: new Date().toISOString() },
  }),
);

router.use('/auth', authRoutes);
router.use('/users', usersRoutes);
router.use('/dependents', dependentsRoutes);
router.use('/hospitals', hospitalsRoutes);
router.use('/staff', staffRoutes);

// Medicine prices and same-ingredient alternatives
router.get('/medicines/search', authenticate, validate({ query: careSchemas.medicineSearch }), misc.searchMedicines);
router.param('medicineId', (req, res, next, value) => {
  if (!/^\d{1,12}$/.test(value)) throw ApiError.notFound('MEDICINE_NOT_FOUND', 'Medicine not found.');
  next();
});
router.get('/medicines/:medicineId', authenticate, misc.getMedicine);

// In-app notifications
router.get('/notifications', authenticate, misc.listNotifications);
router.post('/notifications/read', authenticate, validate({ body: careSchemas.markRead }), misc.markNotificationsRead);

// Documents for a hospital's own system, from the signed links in FHIR bundles (no login)
router.param('documentId', uuidParam('DOCUMENT_NOT_FOUND', 'Document not found.'));
router.get(
  '/integrations/documents/:documentId',
  validate({ query: careSchemas.signedLink }),
  recordsCtl.signedDocument,
);

// Live updates (Server-Sent Events)
router.get('/events', authenticate, misc.events);

module.exports = router;
