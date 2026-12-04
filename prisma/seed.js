import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { hashPin, validateNewPin } from '../src/modules/auth/auth.service.js';
import { normalizePhPhone } from '../src/utils/phone.js';

const prisma = new PrismaClient();

async function main() {
  await prisma.settings.upsert({ where: { key: 'main' }, update: {}, create: { key: 'main' } });

  for (let day = 0; day < 7; day++) {
    await prisma.operatingHours.upsert({
      where: { dayOfWeek: day },
      update: {},
      create: { dayOfWeek: day, openHour: 6, closeHour: 22 },
    });
  }

  if ((await prisma.court.count()) === 0) {
    await prisma.court.createMany({
      data: [1, 2, 3, 4].map((n) => ({ name: `Court ${n}`, sortOrder: n })),
    });
  }

  if ((await prisma.pricingRule.count()) === 0) {
    await prisma.pricingRule.create({
      data: {
        label: 'Peak',
        daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
        startHour: 17,
        endHour: 22,
        pricePerHourCentavos: 35000,
      },
    });
  }

  const adminPhone = normalizePhPhone(process.env.SEED_ADMIN_PHONE);
  if (adminPhone) {
    const pin = process.env.SEED_ADMIN_PIN ? validateNewPin(process.env.SEED_ADMIN_PIN) : null;
    const pinData = pin ? { pinHash: await hashPin(pin), failedPinAttempts: 0, pinLockedUntil: null } : {};
    await prisma.user.upsert({
      where: { phone: adminPhone },
      update: { role: 'ADMIN', ...pinData },
      create: {
        phone: adminPhone,
        name: process.env.SEED_ADMIN_NAME || 'Admin',
        role: 'ADMIN',
        consentAt: new Date(),
        ...pinData,
      },
    });
    console.log(`Admin: ${adminPhone}${pin ? ' (PIN set)' : ' (no PIN — run npm run user:pin)'}`);
  } else {
    console.warn('SEED_ADMIN_PHONE missing or invalid — no admin created.');
  }

  console.log('Seed complete.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
