import { prisma } from '../../config/db.js';
import { getSettings, priceForHour } from '../../services/settings.js';
import { addDays, dayRangeUtc, manilaDateStr, manilaToUtc, weekday } from '../../utils/time.js';

// Grid for one date: every active court × every opening hour, with status and price.
// status: available | booked | blocked | past | closed
export async function getAvailability(dateStr) {
  const settings = await getSettings();
  const today = manilaDateStr();
  const lastBookableDate = addDays(today, settings.bookingWindowDays);
  const dow = weekday(dateStr);
  const [dayStart, dayEnd] = dayRangeUtc(dateStr);

  const [courts, hours, rules, blocks, locks] = await Promise.all([
    prisma.court.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] }),
    prisma.operatingHours.findUnique({ where: { dayOfWeek: dow } }),
    prisma.pricingRule.findMany(),
    prisma.block.findMany({ where: { startAt: { lt: dayEnd }, endAt: { gt: dayStart } } }),
    prisma.slotLock.findMany({ where: { slotStart: { gte: dayStart, lt: dayEnd } } }),
  ]);

  const isClosed = !hours || hours.isClosed || hours.closeHour <= hours.openHour;
  const bookableDate = dateStr >= today && dateStr <= lastBookableDate;
  const lockKeys = new Set(locks.map((l) => `${l.courtId}|${l.slotStart.getTime()}`));
  const now = Date.now();

  const hourList = isClosed ? [] : range(hours.openHour, hours.closeHour);

  return {
    date: dateStr,
    today,
    lastBookableDate,
    bookableDate,
    isClosed,
    openHour: isClosed ? null : hours.openHour,
    closeHour: isClosed ? null : hours.closeHour,
    maxHoursPerBooking: settings.maxHoursPerBooking,
    courts: courts.map((court) => ({
      id: court.id,
      name: court.name,
      type: court.type,
      slots: hourList.map((hour) => {
        const startAt = manilaToUtc(dateStr, hour);
        const endAt = manilaToUtc(dateStr, hour + 1);
        let status = 'available';
        if (startAt.getTime() <= now) status = 'past';
        else if (lockKeys.has(`${court.id}|${startAt.getTime()}`)) status = 'booked';
        else if (isBlocked(blocks, court.id, startAt, endAt)) status = 'blocked';
        else if (!bookableDate) status = 'closed';
        return {
          hour,
          startAt,
          status,
          priceCentavos: priceForHour(rules, court.id, dow, hour, settings),
        };
      }),
    })),
  };
}

export function isBlocked(blocks, courtId, startAt, endAt) {
  return blocks.some(
    (b) => (!b.courtId || b.courtId === courtId) && b.startAt < endAt && b.endAt > startAt,
  );
}

function range(from, to) {
  return Array.from({ length: to - from }, (_, i) => from + i);
}
