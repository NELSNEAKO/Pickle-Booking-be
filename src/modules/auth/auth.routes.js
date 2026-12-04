import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/db.js';
import { AUTH_COOKIE, cookieOptions, publicUser, requireAuth, signToken } from '../../middleware/auth.js';
import { otpIpLimiter, otpVerifyLimiter } from '../../middleware/rateLimit.js';
import { requestOtp, verifyOtp } from './auth.service.js';

export const authRoutes = Router();

authRoutes.post('/otp/request', otpIpLimiter, async (req, res) => {
  const { phone } = z.object({ phone: z.string().min(1, 'Phone number is required') }).parse(req.body);
  res.json(await requestOtp(phone));
});

authRoutes.post('/otp/verify', otpVerifyLimiter, async (req, res) => {
  const body = z
    .object({
      phone: z.string().min(1),
      code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code'),
      consent: z.boolean().optional(),
    })
    .parse(req.body);
  const user = await verifyOtp(body);
  res.cookie(AUTH_COOKIE, signToken(user), cookieOptions());
  res.json({ user: publicUser(user), needsName: !user.name });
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
  const { name } = z
    .object({ name: z.string().trim().min(2, 'Name is too short').max(60, 'Name is too long') })
    .parse(req.body);
  const user = await prisma.user.update({ where: { id: req.user.id }, data: { name } });
  res.json({ user: publicUser(user) });
});
