require('dotenv').config();
const { z } = require('zod');

const bool = z
  .enum(['true', 'false', '1', '0'])
  .default('false')
  .transform((v) => v === 'true' || v === '1');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  CORS_ORIGINS: z.string().default('http://localhost:5173'),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),

  SUPABASE_URL: z.string().url(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20),

  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_ACCESS_EXPIRES_IN: z.string().default('30m'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),

  OTP_SECRET: z.string().min(32),
  OTP_TTL_SECONDS: z.coerce.number().int().positive().default(300),
  OTP_RESEND_COOLDOWN_SECONDS: z.coerce.number().int().min(0).default(30),
  OTP_MAX_PER_HOUR: z.coerce.number().int().positive().default(5),
  OTP_DEV_ECHO: bool,

  SMS_PROVIDER: z.enum(['console', 'twilio', 'msg91']).default('console'),
  TWILIO_ACCOUNT_SID: z.string().optional(),
  TWILIO_AUTH_TOKEN: z.string().optional(),
  TWILIO_FROM_NUMBER: z.string().optional(),
  MSG91_AUTH_KEY: z.string().optional(),
  MSG91_OTP_TEMPLATE_ID: z.string().optional(),
  MSG91_CAREGIVER_TEMPLATE_ID: z.string().optional(),
  // Optional: emergency alert to family (variables: name, location). Without it, family alerts are in-app only.
  MSG91_EMERGENCY_TEMPLATE_ID: z.string().optional(),

  EMAIL_PROVIDER: z.enum(['console', 'smtp']).default('console'),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  EMAIL_FROM: z.string().default('MedShift360 <no-reply@medshift360.in>'),

  // Live hospital/doctor data (OpenStreetMap). Comma-separated Overpass API mirrors, tried in order.
  OVERPASS_URLS: z
    .string()
    .default(
      'https://overpass-api.de/api/interpreter,https://maps.mail.ru/osm/tools/overpass/api/interpreter,https://overpass.private.coffee/api/interpreter',
    ),
  PLACES_CACHE_TTL_SECONDS: z.coerce.number().int().min(0).default(600),
  // Live government hospitals (National Hospital Directory of India, public ArcGIS service). Empty disables it.
  HOSPITAL_DIRECTORY_URL: z
    .string()
    .default('https://livingatlas.esri.in/server/rest/services/LivingAtlas/IND_Hospital_Directory/MapServer/0'),
  // Road routes and travel times (OSRM). The public demo server is fine for development; self-host for production.
  OSRM_URL: z.string().default('https://router.project-osrm.org'),
  // Public base URL of this API (used in signed document links sent to hospital systems)
  PUBLIC_API_URL: z.string().url().optional(),

  // Bed bookings and emergencies
  BOOKING_HOLD_HOURS: z.coerce.number().int().min(1).max(72).default(6),
  EMERGENCY_SEARCH_RADIUS_KM: z.coerce.number().min(1).max(200).default(50),
  // A hospital that has not accepted an emergency in this time is skipped and the next one is tried
  EMERGENCY_ACCEPT_TIMEOUT_SECONDS: z.coerce.number().int().min(30).default(180),
  // Development only: randomly admits/discharges patients at demo hospitals so live updates can be seen
  BED_SIMULATOR: bool,

  // AI health assistant (Claude). Without a key the assistant endpoint returns 503.
  ANTHROPIC_API_KEY: z.string().optional(),
  AI_MODEL: z.string().default('claude-opus-5-5'),

  AADHAAR_PROVIDER: z.enum(['mock']).default('mock'),
  AADHAAR_HASH_SECRET: z.string().min(32),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const problems = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
  // eslint-disable-next-line no-console
  console.error(`Invalid environment configuration:\n${problems}\nSee .env.example`);
  process.exit(1);
}

const env = parsed.data;
env.isProduction = env.NODE_ENV === 'production';
env.corsOrigins = env.CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean);
// The OTP is only ever echoed back outside production
env.echoOtp = env.OTP_DEV_ECHO && !env.isProduction;
env.PUBLIC_API_URL = (env.PUBLIC_API_URL || `http://localhost:${env.PORT}/api/v1`).replace(/\/$/, '');
env.aiEnabled = Boolean(env.ANTHROPIC_API_KEY);
env.bedSimulator = env.BED_SIMULATOR && !env.isProduction;
env.aiEnabled = Boolean(env.ANTHROPIC_API_KEY);
env.bedSimulator = env.BED_SIMULATOR && !env.isProduction;
env.overpassUrls = env.OVERPASS_URLS.split(',').map((u) => u.trim()).filter(Boolean);
env.msg91Templates = {
  otp: env.MSG91_OTP_TEMPLATE_ID,
  caregiver_link: env.MSG91_CAREGIVER_TEMPLATE_ID,
  emergency_alert: env.MSG91_EMERGENCY_TEMPLATE_ID,
};

if (env.isProduction) {
  const unsafe = [];
  if (env.SMS_PROVIDER === 'console') unsafe.push('SMS_PROVIDER=console (OTPs would never reach users)');
  if (env.EMAIL_PROVIDER === 'console') unsafe.push('EMAIL_PROVIDER=console');
  if (env.AADHAAR_PROVIDER === 'mock') unsafe.push('AADHAAR_PROVIDER=mock (accepts a fixed OTP)');
  if (unsafe.length) {
    // eslint-disable-next-line no-console
    console.error(`Refusing to start in production with:\n  - ${unsafe.join('\n  - ')}`);
    process.exit(1);
  }
}

if (env.SMS_PROVIDER === 'twilio' && !(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_FROM_NUMBER)) {
  // eslint-disable-next-line no-console
  console.error('SMS_PROVIDER=twilio requires TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM_NUMBER');
  process.exit(1);
}

if (env.SMS_PROVIDER === 'msg91' && !(env.MSG91_AUTH_KEY && env.MSG91_OTP_TEMPLATE_ID && env.MSG91_CAREGIVER_TEMPLATE_ID)) {
  // eslint-disable-next-line no-console
  console.error('SMS_PROVIDER=msg91 requires MSG91_AUTH_KEY, MSG91_OTP_TEMPLATE_ID and MSG91_CAREGIVER_TEMPLATE_ID');
  process.exit(1);
}

if (env.EMAIL_PROVIDER === 'smtp' && !env.SMTP_HOST) {
  // eslint-disable-next-line no-console
  console.error('EMAIL_PROVIDER=smtp requires SMTP_HOST');
  process.exit(1);
}

module.exports = env;
