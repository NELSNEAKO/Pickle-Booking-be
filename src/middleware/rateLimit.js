import rateLimit from 'express-rate-limit';

const json = (message) => ({ error: message, code: 'RATE_LIMITED' });

function limiter(windowMs, limit, message) {
  return rateLimit({ windowMs, limit, standardHeaders: 'draft-8', legacyHeaders: false, message: json(message) });
}

export const apiLimiter = limiter(60 * 1000, 120, 'Too many requests. Please slow down.');

// PIN sign-in, reset and change, per IP (accounts also lock after 5 wrong PINs).
export const pinLimiter = limiter(15 * 60 * 1000, 30, 'Too many attempts. Please try again later.');

export const registerLimiter = limiter(60 * 60 * 1000, 10, 'Too many sign-ups from this network. Please try again later.');

// Each request can send an email.
export const pinResetLimiter = limiter(60 * 60 * 1000, 5, 'Too many reset requests. Please try again later.');
