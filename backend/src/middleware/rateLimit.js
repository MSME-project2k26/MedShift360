const rateLimit = require('express-rate-limit');

function limiter({ windowMinutes, limit, message }) {
  return rateLimit({
    windowMs: windowMinutes * 60 * 1000,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (req, res, next, options) => {
      res.status(options.statusCode).json({
        success: false,
        error: {
          code: 'RATE_LIMITED',
          message,
          details: { retryAfterSeconds: Math.ceil(options.windowMs / 1000) },
        },
      });
    },
  });
}

// Per-IP limits. Per-number OTP limits are enforced separately in otp.service.
module.exports = {
  apiLimiter: limiter({ windowMinutes: 15, limit: 600, message: 'Too many requests. Please slow down.' }),
  loginLimiter: limiter({
    windowMinutes: 15,
    limit: 20,
    message: 'Too many login attempts. Please wait 15 minutes and try again.',
  }),
  // Hospital/doctor lookups call a shared public service (Overpass); keep usage polite
  placesLimiter: limiter({
    windowMinutes: 15,
    limit: 120,
    message: 'Too many searches. Please wait a few minutes and try again.',
  }),
  // Each emergency request alerts hospitals and family; stop accidental repeats
  emergencyLimiter: limiter({
    windowMinutes: 15,
    limit: 10,
    message: 'Too many emergency requests. Please call 108 directly.',
  }),
  // AI assistant calls cost money per message
  assistantLimiter: limiter({
    windowMinutes: 15,
    limit: 40,
    message: 'You have sent many messages to the assistant. Please wait a few minutes.',
  }),
  otpLimiter: limiter({
    windowMinutes: 15,
    limit: 15,
    message: 'Too many OTP requests. Please wait 15 minutes and try again.',
  }),
};
