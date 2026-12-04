import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { env } from '../../config/env.js';
import { prisma } from '../../config/db.js';
import { sendOtp } from '../../services/sms.js';
import { normalizePhPhone } from '../../utils/phone.js';
import { manilaDateStr } from '../../utils/time.js';
import { badRequest, tooMany } from '../../utils/httpError.js';

const CODE_TTL_MS = 5 * 60 * 1000;
const RESEND_AFTER_MS = 60 * 1000;
const MAX_ATTEMPTS = 5;
const DAILY_SENDS_PER_PHONE = 8;

function hashCode(phone, code) {
  return createHmac('sha256', env.otpSecret).update(`${phone}:${code}`).digest('hex');
}

function safeEqualHex(a, b) {
  const ab = Buffer.from(a, 'hex');
  const bb = Buffer.from(b, 'hex');
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export function parsePhone(input) {
  const phone = normalizePhPhone(input);
  if (!phone) throw badRequest('Enter a valid PH mobile number (e.g. 0917 123 4567).', 'INVALID_PHONE');
  return phone;
}

export async function requestOtp(phoneInput) {
  const phone = parsePhone(phoneInput);
  const now = new Date();
  const today = manilaDateStr(now);
  const existing = await prisma.otpCode.findUnique({ where: { phone } });

  if (existing) {
    const waitMs = existing.lastSentAt.getTime() + RESEND_AFTER_MS - now.getTime();
    if (waitMs > 0) {
      throw tooMany(`Please wait ${Math.ceil(waitMs / 1000)}s before requesting a new code.`, 'RESEND_TOO_SOON');
    }
  }
  const sentToday = existing?.dayKey === today ? existing.sendCount : 0;
  if (sentToday >= DAILY_SENDS_PER_PHONE) {
    throw tooMany('Too many codes requested for this number today. Please try again tomorrow.', 'DAILY_LIMIT');
  }

  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const data = {
    codeHash: hashCode(phone, code),
    expiresAt: new Date(now.getTime() + CODE_TTL_MS),
    attempts: 0,
    lastSentAt: now,
    dayKey: today,
    sendCount: sentToday + 1,
  };
  await prisma.otpCode.upsert({ where: { phone }, update: data, create: { phone, ...data } });
  await sendOtp(phone, code);

  return { phone, resendInSeconds: RESEND_AFTER_MS / 1000, expiresInSeconds: CODE_TTL_MS / 1000 };
}

export async function verifyOtp({ phone: phoneInput, code, consent }) {
  const phone = parsePhone(phoneInput);
  const otp = await prisma.otpCode.findUnique({ where: { phone } });

  if (!otp?.codeHash || !otp.expiresAt || otp.expiresAt < new Date()) {
    throw badRequest('This code has expired. Please request a new one.', 'CODE_EXPIRED');
  }
  if (otp.attempts >= MAX_ATTEMPTS) {
    throw badRequest('Too many wrong tries. Please request a new code.', 'TOO_MANY_ATTEMPTS');
  }
  if (!safeEqualHex(otp.codeHash, hashCode(phone, String(code)))) {
    const attempts = otp.attempts + 1;
    await prisma.otpCode.update({ where: { phone }, data: { attempts } });
    const left = MAX_ATTEMPTS - attempts;
    throw badRequest(
      left > 0 ? `Wrong code. ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'Too many wrong tries. Please request a new code.',
      'WRONG_CODE',
    );
  }

  let user = await prisma.user.findUnique({ where: { phone } });
  // Check consent before using up the code, so the player can tick the box and retry.
  if (!user && !consent) {
    throw badRequest('Please agree to the privacy notice to create your account.', 'CONSENT_REQUIRED');
  }

  // Code used: invalidate it but keep the resend / daily counters.
  await prisma.otpCode.update({ where: { phone }, data: { codeHash: null, expiresAt: null } });

  if (!user) user = await prisma.user.create({ data: { phone, consentAt: new Date() } });
  return user;
}
