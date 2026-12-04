import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { prisma } from '../config/db.js';
import { forbidden, unauthorized } from '../utils/httpError.js';

export const AUTH_COOKIE = 'pb_token';
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export function signToken(user) {
  return jwt.sign({ sub: user.id, role: user.role }, env.jwtSecret, { expiresIn: '30d' });
}

export function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: env.cookieSameSite,
    secure: env.cookieSecure,
    maxAge: MAX_AGE_MS,
    path: '/',
  };
}

// The signed-in user, or null (for routes that work both signed in and out).
export async function currentUser(req) {
  const token = req.cookies?.[AUTH_COOKIE];
  if (!token) return null;
  try {
    const payload = jwt.verify(token, env.jwtSecret);
    return await prisma.user.findUnique({ where: { id: payload.sub } });
  } catch {
    return null;
  }
}

export async function requireAuth(req, res, next) {
  const user = await currentUser(req);
  if (!user) throw unauthorized();
  req.user = user;
  next();
}

export function requireAdmin(req, res, next) {
  if (req.user?.role !== 'ADMIN') throw forbidden('Admins only');
  next();
}

export function publicUser(user) {
  return {
    id: user.id,
    phone: user.phone,
    name: user.name,
    firstName: user.firstName ?? null,
    lastName: user.lastName ?? null,
    email: user.email ?? null,
    hasPin: !!user.pinHash,
    role: user.role,
    noShowCount: user.noShowCount,
    isBookingBlocked: user.isBookingBlocked,
  };
}
