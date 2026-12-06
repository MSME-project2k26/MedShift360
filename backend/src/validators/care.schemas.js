const { z } = require('zod');
const { CONDITIONS } = require('../services/triage');
const { BED_CATEGORIES } = require('../services/hospitalRegistry.service');

const bedCategory = z.enum(Object.keys(BED_CATEGORIES), {
  errorMap: () => ({ message: `Bed type must be one of: ${Object.keys(BED_CATEGORIES).join(', ')}.` }),
});

const note = z.string().trim().max(500, 'Note must be at most 500 characters.').optional();

const latitude = z.coerce.number().min(-90).max(90);
const longitude = z.coerce.number().min(-180).max(180);

// ---------------- Bookings ----------------

const createBooking = z.object({
  // Our hospital id, or the live id shown in search results ("node-123", "nhd-19204")
  hospitalId: z.string({ required_error: 'Hospital is required.' }).trim().min(3).max(60),
  bedCategory,
  reason: z
    .string({ required_error: 'Please tell the hospital why you need the bed.' })
    .trim()
    .min(3, 'Please tell the hospital why you need the bed.')
    .max(500),
  admissionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Admission date must be in YYYY-MM-DD format.'),
  notes: note,
  // Consent to share the health record and reports with the hospital
  shareRecords: z.boolean().default(true),
});

// ---------------- Emergencies ----------------

const createEmergency = z.object({
  lat: latitude,
  lng: longitude,
  locationNote: z.string().trim().max(200).optional(),
  condition: z.enum(Object.keys(CONDITIONS), {
    errorMap: () => ({ message: 'Please choose what is happening.' }),
  }),
  symptoms: z.array(z.string().trim().min(1).max(60)).max(15).default([]),
  description: z.string().trim().max(1000).optional(),
  isConscious: z.boolean().default(true),
  breathingDifficulty: z.boolean().default(false),
  severeBleeding: z.boolean().default(false),
  shareRecords: z.boolean().default(true),
});

// ---------------- Staff ----------------

const setBeds = z.object({
  beds: z
    .array(
      z
        .object({
          category: bedCategory,
          total: z.number().int().min(0).max(5000),
          occupied: z.number().int().min(0).max(5000),
        })
        .refine((b) => b.occupied <= b.total, { message: 'Occupied beds cannot be more than total beds.', path: ['occupied'] }),
    )
    .min(1)
    .max(7),
});

const staffAction = z.object({ note });

const listScope = z.object({ scope: z.enum(['active', 'all']).default('active') });

const analyticsQuery = z.object({ days: z.coerce.number().int().min(1).max(90).default(7) });

// ---------------- Medicines ----------------

const medicineSearch = z.object({
  q: z.string().trim().min(2, 'Type at least 2 letters to search.').max(60),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

// ---------------- Assistant ----------------

const assistantChat = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().trim().min(1).max(4000),
      }),
    )
    .min(1)
    .max(20)
    .refine((m) => m[0].role === 'user' && m.at(-1).role === 'user', {
      message: 'The conversation must start and end with your message.',
    }),
});

// ---------------- Medical records ----------------

const documentUpload = z.object({
  kind: z.enum(['lab_report', 'prescription', 'discharge_summary', 'scan', 'vaccination', 'other'], {
    errorMap: () => ({ message: 'Please choose the type of document.' }),
  }),
  title: z.string({ required_error: 'Please give the document a name.' }).trim().min(2, 'Please give the document a name.').max(120),
  documentDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format.')
    .optional(),
});

// ---------------- Hospital system integration ----------------

const integrationConfig = z.object({
  endpointUrl: z.string().trim().url('Enter a valid URL, e.g. https://his.hospital.in/fhir/medshift.').max(500),
  enabled: z.boolean().default(true),
  rotateSecret: z.boolean().default(false),
});

const signedLink = z.object({
  h: z.string().uuid(),
  exp: z.coerce.number().int(),
  sig: z.string().regex(/^[0-9a-f]{64}$/),
});

// ---------------- Notifications ----------------

const markRead = z.object({ ids: z.array(z.number().int().positive()).max(100).default([]) });

module.exports = {
  createBooking,
  createEmergency,
  setBeds,
  staffAction,
  listScope,
  analyticsQuery,
  medicineSearch,
  assistantChat,
  markRead,
  documentUpload,
  integrationConfig,
  signedLink,
};
