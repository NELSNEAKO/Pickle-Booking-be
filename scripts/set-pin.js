// Set (or reset) the 6-digit PIN for an account, e.g. to give the first admin a PIN.
//
//   npm run user:pin -- --phone 09171234567 --pin 482913
//
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { hashPin, validateNewPin } from '../src/modules/auth/auth.service.js';
import { normalizePhPhone } from '../src/utils/phone.js';

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

const phone = normalizePhPhone(arg('phone'));
if (!phone || !arg('pin')) {
  console.error('Usage: npm run user:pin -- --phone 09171234567 --pin 482913');
  process.exit(1);
}

const prisma = new PrismaClient();
try {
  const pin = validateNewPin(arg('pin'));
  const user = await prisma.user.findUnique({ where: { phone } });
  if (!user) {
    console.error(`No account with phone 0${phone.slice(3)}.`);
    process.exit(1);
  }
  await prisma.user.update({
    where: { id: user.id },
    data: { pinHash: await hashPin(pin), failedPinAttempts: 0, pinLockedUntil: null },
  });
  console.log(`PIN set for ${user.name || 'account'} (0${phone.slice(3)}, ${user.role}).`);
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
