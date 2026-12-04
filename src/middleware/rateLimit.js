import rateLimit from 'express-rate-limit';

const json = (message) => ({ error: message, code: 'RATE_LIMITED' });

export const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: json('Too many requests. Please slow down.'),
});

// SMS costs money: cap code requests per IP (per-phone limits live in the auth service).
export const otpIpLimiter = rateLimit({
  windowMs: 24 * 60 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: json('Too many code requests from this network today.'),
});

export const otpVerifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: json('Too many attempts. Please try again later.'),
});
