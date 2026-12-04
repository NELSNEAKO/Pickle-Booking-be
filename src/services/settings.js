import { prisma } from '../config/db.js';

export async function getSettings() {
  const existing = await prisma.settings.findUnique({ where: { key: 'main' } });
  if (existing) return existing;
  return prisma.settings.upsert({ where: { key: 'main' }, update: {}, create: { key: 'main' } });
}

// Court-specific rule wins over an all-courts rule; otherwise the default price.
export function priceForHour(rules, courtId, dayOfWeek, hour, settings) {
  const matches = (r) =>
    r.daysOfWeek.includes(dayOfWeek) && hour >= r.startHour && hour < r.endHour;
  const rule =
    rules.find((r) => r.courtId === courtId && matches(r)) ||
    rules.find((r) => !r.courtId && matches(r));
  return rule ? rule.pricePerHourCentavos : settings.defaultPricePerHourCentavos;
}
