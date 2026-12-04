import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/db.js';
import { publicUser } from '../../middleware/auth.js';
import { badRequest, notFound } from '../../utils/httpError.js';
import { normalizePhPhone } from '../../utils/phone.js';
import { normalizeReferenceNo } from '../../utils/referenceNo.js';
import { dayRangeUtc, isDateStr, manilaDateStr } from '../../utils/time.js';
import {
  approveBooking,
  bookingInclude,
  cancelBooking,
  checkIn,
  markNoShow,
  markPaid,
  rejectBooking,
} from '../bookings/bookings.service.js';

export const adminRoutes = Router();

const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid id');
const reasonSchema = z.object({ reason: z.string().trim().min(2, 'Please give a reason').max(200) });
const SHOWN_STATUSES = ['PENDING_APPROVAL', 'CONFIRMED', 'COMPLETED', 'NO_SHOW'];

function dateParam(value) {
  const date = value || manilaDateStr();
  if (!isDateStr(date)) throw badRequest('date must be YYYY-MM-DD');
  return date;
}

// ---------- Dashboard ----------

adminRoutes.get('/dashboard', async (req, res) => {
  const date = dateParam(req.query.date);
  const [start, end] = dayRangeUtc(date);
  const [pendingCount, bookings, paid] = await Promise.all([
    prisma.booking.count({ where: { status: 'PENDING_APPROVAL', startAt: { gt: new Date() } } }),
    prisma.booking.findMany({
      where: { startAt: { gte: start, lt: end }, status: { in: SHOWN_STATUSES } },
      include: bookingInclude,
      orderBy: { startAt: 'asc' },
    }),
    prisma.booking.findMany({
      where: { paidAt: { gte: start, lt: end } },
      select: { totalCentavos: true, paidMethod: true },
    }),
  ]);
  const byMethod = { CASH: 0, GCASH: 0, MAYA: 0 };
  for (const p of paid) byMethod[p.paidMethod] += p.totalCentavos;
  res.json({
    date,
    pendingCount,
    bookings,
    collections: { totalCentavos: paid.reduce((s, p) => s + p.totalCentavos, 0), byMethod },
    unpaidCount: bookings.filter((b) => ['CONFIRMED', 'COMPLETED'].includes(b.status) && !b.paidAt).length,
  });
});

// ---------- Bookings ----------

adminRoutes.get('/bookings', async (req, res) => {
  const { date, status, q } = req.query;
  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = 30;
  const where = {};
  if (date) {
    const [start, end] = dayRangeUtc(dateParam(date));
    where.startAt = { gte: start, lt: end };
  }
  if (status) where.status = status;
  if (q?.trim()) {
    const text = q.trim();
    const or = [{ user: { is: { name: { contains: text, mode: 'insensitive' } } } }];
    const ref = normalizeReferenceNo(text);
    if (ref) or.push({ referenceNo: ref });
    const digits = text.replace(/\D/g, '').replace(/^0|^63/, '');
    if (digits.length >= 4) or.push({ user: { is: { phone: { contains: digits } } } });
    where.OR = or;
  }
  const [total, bookings] = await Promise.all([
    prisma.booking.count({ where }),
    prisma.booking.findMany({
      where,
      include: bookingInclude,
      orderBy: { startAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);
  res.json({ bookings, total, page, pageSize });
});

adminRoutes.get('/bookings/pending', async (req, res) => {
  const bookings = await prisma.booking.findMany({
    where: { status: 'PENDING_APPROVAL', startAt: { gt: new Date() } },
    include: bookingInclude,
    orderBy: { startAt: 'asc' },
  });
  res.json({ bookings });
});

adminRoutes.get('/bookings/lookup', async (req, res) => {
  const referenceNo = normalizeReferenceNo(req.query.ref);
  if (!referenceNo) throw badRequest('Enter a reference number like PB-7K3Q2.');
  const booking = await prisma.booking.findUnique({ where: { referenceNo }, include: bookingInclude });
  if (!booking) throw notFound(`No booking found for ${referenceNo}.`);
  res.json({ booking });
});

adminRoutes.post('/bookings/approve-bulk', async (req, res) => {
  const { ids } = z.object({ ids: z.array(objectId).min(1).max(100) }).parse(req.body);
  const results = [];
  for (const id of ids) {
    try {
      await approveBooking(id, req.user.id);
      results.push({ id, ok: true });
    } catch (err) {
      results.push({ id, ok: false, error: err.message });
    }
  }
  res.json({ results });
});

adminRoutes.post('/bookings/:id/approve', async (req, res) => {
  res.json({ booking: await approveBooking(objectId.parse(req.params.id), req.user.id) });
});

adminRoutes.post('/bookings/:id/reject', async (req, res) => {
  const { reason } = reasonSchema.parse(req.body);
  res.json({ booking: await rejectBooking(objectId.parse(req.params.id), req.user.id, reason) });
});

adminRoutes.post('/bookings/:id/cancel', async (req, res) => {
  const { reason } = reasonSchema.parse(req.body);
  res.json({ booking: await cancelBooking(objectId.parse(req.params.id), req.user.id, reason) });
});

adminRoutes.post('/bookings/:id/paid', async (req, res) => {
  const { method } = z.object({ method: z.enum(['CASH', 'GCASH', 'MAYA']) }).parse(req.body);
  res.json({ booking: await markPaid(objectId.parse(req.params.id), req.user.id, method) });
});

adminRoutes.post('/bookings/:id/check-in', async (req, res) => {
  res.json({ booking: await checkIn(objectId.parse(req.params.id)) });
});

adminRoutes.post('/bookings/:id/no-show', async (req, res) => {
  res.json({ booking: await markNoShow(objectId.parse(req.params.id)) });
});

// ---------- Schedule (day grid with booking details) ----------

adminRoutes.get('/schedule', async (req, res) => {
  const date = dateParam(req.query.date);
  const [start, end] = dayRangeUtc(date);
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
  const [courts, hours, bookings, blocks] = await Promise.all([
    prisma.court.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] }),
    prisma.operatingHours.findUnique({ where: { dayOfWeek: dow } }),
    prisma.booking.findMany({
      where: { startAt: { lt: end }, endAt: { gt: start }, status: { in: SHOWN_STATUSES } },
      include: bookingInclude,
    }),
    prisma.block.findMany({ where: { startAt: { lt: end }, endAt: { gt: start } } }),
  ]);
  res.json({ date, courts, hours, bookings, blocks });
});

// ---------- Players ----------

adminRoutes.get('/players', async (req, res) => {
  const q = String(req.query.q || '').trim();
  const where = {};
  if (q) {
    const digits = q.replace(/\D/g, '').replace(/^0|^63/, '');
    where.OR = [{ name: { contains: q, mode: 'insensitive' } }];
    if (digits.length >= 4) where.OR.push({ phone: { contains: digits } });
  }
  if (req.query.blocked === 'true') where.isBookingBlocked = true;
  const users = await prisma.user.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take: 50,
    include: { _count: { select: { bookings: true } } },
  });
  res.json({
    players: users.map((u) => ({ ...publicUser(u), createdAt: u.createdAt, bookingCount: u._count.bookings })),
  });
});

adminRoutes.get('/players/:id', async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: objectId.parse(req.params.id) } });
  if (!user) throw notFound('Player not found.');
  const bookings = await prisma.booking.findMany({
    where: { userId: user.id },
    include: bookingInclude,
    orderBy: { startAt: 'desc' },
    take: 50,
  });
  res.json({ player: { ...publicUser(user), createdAt: user.createdAt }, bookings });
});

adminRoutes.post('/players/:id/block', async (req, res) => {
  const user = await prisma.user.update({
    where: { id: objectId.parse(req.params.id) },
    data: { isBookingBlocked: true },
  });
  res.json({ player: publicUser(user) });
});

adminRoutes.post('/players/:id/unblock', async (req, res) => {
  const user = await prisma.user.update({
    where: { id: objectId.parse(req.params.id) },
    data: { isBookingBlocked: false, noShowCount: 0 },
  });
  res.json({ player: publicUser(user) });
});

// Promote another phone number to admin (e.g. counter staff).
adminRoutes.post('/players/:id/role', async (req, res) => {
  const { role } = z.object({ role: z.enum(['PLAYER', 'ADMIN']) }).parse(req.body);
  const id = objectId.parse(req.params.id);
  if (id === req.user.id) throw badRequest("You can't change your own role.");
  const user = await prisma.user.update({ where: { id }, data: { role } });
  res.json({ player: publicUser(user) });
});

adminRoutes.post('/players', async (req, res) => {
  const body = z
    .object({ phone: z.string(), name: z.string().trim().min(2).max(60), role: z.enum(['PLAYER', 'ADMIN']) })
    .parse(req.body);
  const phone = normalizePhPhone(body.phone);
  if (!phone) throw badRequest('Enter a valid PH mobile number.');
  const user = await prisma.user.upsert({
    where: { phone },
    update: { role: body.role, name: body.name },
    create: { phone, name: body.name, role: body.role },
  });
  res.status(201).json({ player: publicUser(user) });
});
