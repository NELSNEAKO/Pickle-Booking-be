import bcrypt from 'bcryptjs';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { env } from '../../config/env.js';
import { prisma } from '../../config/db.js';
import { sendEmail } from '../../services/email.js';
import { pinResetEmail } from '../../services/emailTemplates.js';
import { getSettings } from '../../services/settings.js';
import { badRequest, conflict, tooMany, unauthorized } from '../../utils/httpError.js';
import { normalizePhPhone } from '../../utils/phone.js';

const PIN_RE = /^\d{6}$/;
const BCRYPT_ROUNDS = 10;
const MAX_FAILED = 5;
const LOCK_MS = 15 * 60 * 1000;
const RESET_TTL_MS = 30 * 60 * 1000;
const RESET_RESEND_MS = 60 * 1000;

// Most-guessed 6-digit PINs (plus any single repeated digit, checked separately).
const WEAK_PINS = new Set([
  '123456', '654321', '123123', '121212', '112233', '123321', '012345', '098765', '987654', '234567',
  '345678', '456789', '567890', '696969', '159753', '147258', '111222', '101010', '202020', '131313',
]);

// Compared against when the number is unknown, so response time doesn't reveal which numbers have accounts.
const DUMMY_HASH = bcrypt.hashSync('dummy-pin-000000', BCRYPT_ROUNDS);

export function parsePhone(input) {
  const phone = normalizePhPhone(input);
  if (!phone) throw badRequest('Enter a valid PH mobile number (e.g. 0917 123 4567).', 'INVALID_PHONE');
  return phone;
}

export function normalizeEmail(input) {
  const email = String(input ?? '').trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? email : null;
}

export function validateNewPin(pin) {
  const p = String(pin ?? '');
  if (!PIN_RE.test(p)) throw badRequest('Your PIN must be exactly 6 digits.', 'INVALID_PIN');
  if (WEAK_PINS.has(p) || /^(\d)\1{5}$/.test(p)) {
    throw badRequest('That PIN is too easy to guess. Please choose another.', 'WEAK_PIN');
  }
  return p;
}

export function hashPin(pin) {
  return bcrypt.hash(pin, BCRYPT_ROUNDS);
}

function cleanName(value, label) {
  const name = String(value ?? '').trim().replace(/\s+/g, ' ');
  if (name.length < 1 || name.length > 40) throw badRequest(`Please enter your ${label}.`, 'INVALID_NAME');
  return name;
}

// Step A of checkout / the login page.
// Existing number + right PIN → signed in. Unknown number → { status: 'new' } (nothing is created yet).
export async function signInWithPin(phoneInput, pinInput) {
  const phone = parsePhone(phoneInput);
  const pin = String(pinInput ?? '');
  if (!PIN_RE.test(pin)) throw badRequest('Enter your 6-digit PIN.', 'INVALID_PIN');

  const user = await prisma.user.findUnique({ where: { phone } });
  if (!user) {
    await bcrypt.compare(pin, DUMMY_HASH);
    return { status: 'new', phone };
  }
  if (!user.pinHash) {
    throw badRequest('This number has no PIN yet. Tap "Forgot PIN?" or ask the owner to set one.', 'NO_PIN');
  }

  const now = new Date();
  if (user.pinLockedUntil && user.pinLockedUntil > now) {
    const minutes = Math.ceil((user.pinLockedUntil - now) / 60000);
    throw tooMany(`Too many wrong PINs. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}, or tap "Forgot PIN?".`, 'LOCKED');
  }

  if (!(await bcrypt.compare(pin, user.pinHash))) {
    const failed = (user.failedPinAttempts ?? 0) + 1;
    if (failed >= MAX_FAILED) {
      await prisma.user.update({
        where: { id: user.id },
        data: { failedPinAttempts: 0, pinLockedUntil: new Date(now.getTime() + LOCK_MS) },
      });
      throw tooMany('Too many wrong PINs. Try again in 15 minutes, or tap "Forgot PIN?".', 'LOCKED');
    }
    await prisma.user.update({ where: { id: user.id }, data: { failedPinAttempts: failed } });
    const left = MAX_FAILED - failed;
    throw unauthorized(`Wrong PIN. ${left} ${left === 1 ? 'try' : 'tries'} left.`, 'WRONG_PIN');
  }

  if (user.failedPinAttempts || user.pinLockedUntil) {
    await prisma.user.update({ where: { id: user.id }, data: { failedPinAttempts: 0, pinLockedUntil: null } });
  }
  return { status: 'signed_in', user };
}

export async function register({ phone: phoneInput, pin: pinInput, firstName, lastName, email: emailInput, consent }) {
  const phone = parsePhone(phoneInput);
  const pin = validateNewPin(pinInput);
  const first = cleanName(firstName, 'first name');
  const last = cleanName(lastName, 'last name');
  const email = normalizeEmail(emailInput);
  if (!email) throw badRequest('Enter a valid email address.', 'INVALID_EMAIL');
  if (!consent) throw badRequest('Please agree to the privacy notice.', 'CONSENT_REQUIRED');

  const taken = () => conflict('This number already has an account. Log in with your PIN.', 'PHONE_TAKEN');
  if (await prisma.user.findUnique({ where: { phone }, select: { id: true } })) throw taken();
  try {
    return await prisma.user.create({
      data: {
        phone,
        firstName: first,
        lastName: last,
        name: `${first} ${last}`,
        email,
        pinHash: await hashPin(pin),
        failedPinAttempts: 0,
        consentAt: new Date(),
      },
    });
  } catch (err) {
    if (err?.code === 'P2002') throw taken();
    throw err;
  }
}

export async function updateProfile(userId, { firstName, lastName, email: emailInput }) {
  const data = {};
  if (firstName !== undefined) data.firstName = cleanName(firstName, 'first name');
  if (lastName !== undefined) data.lastName = cleanName(lastName, 'last name');
  if (emailInput !== undefined) {
    const email = normalizeEmail(emailInput);
    if (!email) throw badRequest('Enter a valid email address.', 'INVALID_EMAIL');
    data.email = email;
  }
  const current = await prisma.user.findUnique({ where: { id: userId } });
  const first = data.firstName ?? current.firstName;
  const last = data.lastName ?? current.lastName;
  if (first || last) data.name = [first, last].filter(Boolean).join(' ');
  return prisma.user.update({ where: { id: userId }, data });
}

// Always succeeds from the caller's point of view, so it can't be used to find out which numbers exist.
export async function requestPinReset(phoneInput) {
  const phone = normalizePhPhone(phoneInput);
  const user = phone ? await prisma.user.findUnique({ where: { phone } }) : null;
  if (!user?.email) return;

  const recent = await prisma.pinReset.findFirst({ where: { userId: user.id }, orderBy: { createdAt: 'desc' } });
  if (recent && Date.now() - recent.createdAt.getTime() < RESET_RESEND_MS) return;

  const token = randomBytes(32).toString('base64url');
  await prisma.pinReset.deleteMany({ where: { userId: user.id, usedAt: null } });
  await prisma.pinReset.create({
    data: { tokenHash: sha256(token), userId: user.id, expiresAt: new Date(Date.now() + RESET_TTL_MS) },
  });
  const settings = await getSettings();
  const mail = pinResetEmail(settings.facilityName, user.firstName || user.name, `${env.appUrl}/reset-pin?token=${token}`);
  await sendEmail({ to: user.email, toName: user.name, ...mail });
}

export async function resetPinWithToken(token, pinInput) {
  const pin = validateNewPin(pinInput);
  const reset = await prisma.pinReset.findUnique({ where: { tokenHash: sha256(String(token ?? '')) } });
  if (!reset || reset.usedAt || reset.expiresAt < new Date()) {
    throw badRequest('This link has expired or was already used. Please request a new one.', 'RESET_EXPIRED');
  }
  const [, user] = await prisma.$transaction([
    prisma.pinReset.update({ where: { id: reset.id }, data: { usedAt: new Date() } }),
    prisma.user.update({
      where: { id: reset.userId },
      data: { pinHash: await hashPin(pin), failedPinAttempts: 0, pinLockedUntil: null },
    }),
  ]);
  return user;
}

export async function changePin(userId, currentPin, newPinInput) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user?.pinHash || !(await bcrypt.compare(String(currentPin ?? ''), user.pinHash))) {
    throw badRequest('Your current PIN is wrong.', 'WRONG_PIN');
  }
  const pin = validateNewPin(newPinInput);
  await prisma.user.update({
    where: { id: userId },
    data: { pinHash: await hashPin(pin), failedPinAttempts: 0, pinLockedUntil: null },
  });
}

// Owner sets a temporary PIN for a player who can't use email reset. Returned once, never stored in plain text.
export async function setTemporaryPin(userId) {
  let pin;
  do pin = String(randomInt(0, 1_000_000)).padStart(6, '0');
  while (WEAK_PINS.has(pin) || /^(\d)\1{5}$/.test(pin));
  await prisma.user.update({
    where: { id: userId },
    data: { pinHash: await hashPin(pin), failedPinAttempts: 0, pinLockedUntil: null },
  });
  return pin;
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}
