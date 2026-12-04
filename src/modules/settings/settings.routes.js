import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/db.js';
import { getSettings } from '../../services/settings.js';
import { badRequest } from '../../utils/httpError.js';
import { isDateStr, manilaToUtc } from '../../utils/time.js';

// Admin only (mounted under /api/admin).
export const settingsRoutes = Router();

const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid id');
const hour = z.number().int().min(0).max(24);
const centavos = z.number().int().min(0).max(10_000_000);

// ---------- Operating hours ----------

settingsRoutes.get('/hours', async (req, res) => {
  res.json({ hours: await prisma.operatingHours.findMany({ orderBy: { dayOfWeek: 'asc' } }) });
});

settingsRoutes.put('/hours', async (req, res) => {
  const { hours } = z
    .object({
      hours: z
        .array(z.object({ dayOfWeek: z.number().int().min(0).max(6), openHour: hour, closeHour: hour, isClosed: z.boolean() }))
        .max(7),
    })
    .parse(req.body);
  for (const h of hours) {
    if (!h.isClosed && h.closeHour <= h.openHour) throw badRequest('Closing time must be after opening time.');
    const { dayOfWeek, ...data } = h;
    await prisma.operatingHours.upsert({ where: { dayOfWeek }, update: data, create: h });
  }
  res.json({ hours: await prisma.operatingHours.findMany({ orderBy: { dayOfWeek: 'asc' } }) });
});

// ---------- Pricing rules ----------

const ruleSchema = z
  .object({
    label: z.string().trim().min(1).max(40),
    courtId: objectId.nullable().default(null),
    daysOfWeek: z.array(z.number().int().min(0).max(6)).min(1),
    startHour: hour,
    endHour: hour,
    pricePerHourCentavos: centavos,
  })
  .refine((r) => r.endHour > r.startHour, { message: 'End time must be after start time', path: ['endHour'] });

settingsRoutes.get('/pricing-rules', async (req, res) => {
  res.json({ rules: await prisma.pricingRule.findMany({ orderBy: { createdAt: 'asc' } }) });
});

settingsRoutes.post('/pricing-rules', async (req, res) => {
  res.status(201).json({ rule: await prisma.pricingRule.create({ data: ruleSchema.parse(req.body) }) });
});

settingsRoutes.put('/pricing-rules/:id', async (req, res) => {
  const data = ruleSchema.parse(req.body);
  res.json({ rule: await prisma.pricingRule.update({ where: { id: objectId.parse(req.params.id) }, data }) });
});

settingsRoutes.delete('/pricing-rules/:id', async (req, res) => {
  await prisma.pricingRule.delete({ where: { id: objectId.parse(req.params.id) } });
  res.json({ ok: true });
});

// ---------- Blocks (maintenance, events) ----------

settingsRoutes.get('/blocks', async (req, res) => {
  const blocks = await prisma.block.findMany({
    where: { endAt: { gt: new Date() } },
    orderBy: { startAt: 'asc' },
  });
  res.json({ blocks });
});

settingsRoutes.post('/blocks', async (req, res) => {
  const body = z
    .object({
      courtId: objectId.nullable().default(null),
      date: z.string().refine(isDateStr, 'Invalid date'),
      startHour: hour,
      endHour: hour,
      reason: z.string().trim().min(2).max(100),
    })
    .refine((b) => b.endHour > b.startHour, { message: 'End time must be after start time', path: ['endHour'] })
    .parse(req.body);
  const startAt = manilaToUtc(body.date, body.startHour);
  const endAt = manilaToUtc(body.date, body.endHour);
  const block = await prisma.block.create({
    data: { courtId: body.courtId, startAt, endAt, reason: body.reason, createdBy: req.user.id },
  });
  // Existing bookings are NOT cancelled automatically — tell the admin so they can handle them.
  const overlapping = await prisma.booking.findMany({
    where: {
      status: { in: ['PENDING_APPROVAL', 'CONFIRMED'] },
      startAt: { lt: endAt },
      endAt: { gt: startAt },
      ...(body.courtId ? { courtId: body.courtId } : {}),
    },
    select: { id: true, referenceNo: true },
  });
  res.status(201).json({ block, overlappingBookings: overlapping });
});

settingsRoutes.delete('/blocks/:id', async (req, res) => {
  await prisma.block.delete({ where: { id: objectId.parse(req.params.id) } });
  res.json({ ok: true });
});

// ---------- Settings ----------

const settingsSchema = z.object({
  facilityName: z.string().trim().min(1).max(60),
  address: z.string().trim().max(200),
  contactPhone: z.string().trim().max(30),
  messengerUrl: z.union([z.literal(''), z.url()]),
  defaultPricePerHourCentavos: centavos,
  maxHoursPerBooking: z.number().int().min(1).max(12),
  bookingWindowDays: z.number().int().min(0).max(60),
  maxActiveBookings: z.number().int().min(1).max(20),
  noShowStrikeLimit: z.number().int().min(1).max(20),
  reminderEnabled: z.boolean(),
  reminderHoursBefore: z.number().int().min(1).max(48),
  paymentHoldMinutes: z.number().int().min(5).max(120),
});

settingsRoutes.get('/settings', async (req, res) => {
  res.json({ settings: await getSettings() });
});

settingsRoutes.put('/settings', async (req, res) => {
  const data = settingsSchema.partial().parse(req.body);
  await getSettings();
  res.json({ settings: await prisma.settings.update({ where: { key: 'main' }, data }) });
});
