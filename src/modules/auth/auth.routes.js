import { Router } from 'express';
import { z } from 'zod';
import { AUTH_COOKIE, cookieOptions, publicUser, requireAuth, signToken } from '../../middleware/auth.js';
import { pinLimiter, pinResetLimiter, registerLimiter } from '../../middleware/rateLimit.js';
import {
  changePin,
  register,
  requestPinReset,
  resetPinWithToken,
  signInWithPin,
  updateProfile,
} from './auth.service.js';

export const authRoutes = Router();

function signIn(res, user) {
  res.cookie(AUTH_COOKIE, signToken(user), cookieOptions());
}

// Phone + PIN. Unknown numbers get { status: 'new' } so the app can continue to sign-up.
authRoutes.post('/pin', pinLimiter, async (req, res) => {
  const { phone, pin } = z.object({ phone: z.string().min(1, 'Enter your mobile number'), pin: z.string() }).parse(req.body);
  const result = await signInWithPin(phone, pin);
  if (result.status === 'new') return res.json({ status: 'new', phone: result.phone });
  signIn(res, result.user);
  res.json({ status: 'signed_in', user: publicUser(result.user) });
});

authRoutes.post('/register', registerLimiter, async (req, res) => {
  const body = z
    .object({
      phone: z.string(),
      pin: z.string(),
      firstName: z.string(),
      lastName: z.string(),
      email: z.string(),
      consent: z.boolean(),
    })
    .parse(req.body);
  const user = await register(body);
  signIn(res, user);
  res.status(201).json({ user: publicUser(user) });
});

authRoutes.post('/pin/forgot', pinResetLimiter, async (req, res) => {
  const { phone } = z.object({ phone: z.string().min(1, 'Enter your mobile number') }).parse(req.body);
  await requestPinReset(phone);
  res.json({ ok: true });
});

authRoutes.post('/pin/reset', pinLimiter, async (req, res) => {
  const { token, pin } = z.object({ token: z.string().min(10).max(200), pin: z.string() }).parse(req.body);
  const user = await resetPinWithToken(token, pin);
  signIn(res, user);
  res.json({ user: publicUser(user) });
});

authRoutes.post('/pin/change', pinLimiter, requireAuth, async (req, res) => {
  const { currentPin, newPin } = z.object({ currentPin: z.string(), newPin: z.string() }).parse(req.body);
  await changePin(req.user.id, currentPin, newPin);
  res.json({ ok: true });
});

authRoutes.post('/logout', (req, res) => {
  const { maxAge, ...opts } = cookieOptions();
  res.clearCookie(AUTH_COOKIE, opts);
  res.json({ ok: true });
});

authRoutes.get('/me', requireAuth, (req, res) => {
  res.json({ user: publicUser(req.user) });
});

authRoutes.patch('/me', requireAuth, async (req, res) => {
  const body = z
    .object({ firstName: z.string().optional(), lastName: z.string().optional(), email: z.string().optional() })
    .parse(req.body);
  const user = await updateProfile(req.user.id, body);
  res.json({ user: publicUser(user) });
});
