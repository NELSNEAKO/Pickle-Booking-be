import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/db.js';
import { requireAuth } from '../../middleware/auth.js';
import { notFound } from '../../utils/httpError.js';
import { normalizeReferenceNo } from '../../utils/referenceNo.js';
import { bookingInclude, createBooking, listMyBookings } from './bookings.service.js';

export const bookingRoutes = Router();
bookingRoutes.use(requireAuth);

const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid id');

bookingRoutes.post('/', async (req, res) => {
  const body = z
    .object({
      courtId: objectId,
      date: z.string(),
      startHour: z.number().int().min(0).max(23),
      hours: z.number().int().min(1).max(12),
    })
    .parse(req.body);
  const booking = await createBooking(req.user, body);
  res.status(201).json({ booking });
});

bookingRoutes.get('/me', async (req, res) => {
  res.json({ bookings: await listMyBookings(req.user.id) });
});

bookingRoutes.get('/:referenceNo', async (req, res) => {
  const referenceNo = normalizeReferenceNo(req.params.referenceNo);
  const booking = referenceNo
    ? await prisma.booking.findUnique({ where: { referenceNo }, include: bookingInclude })
    : null;
  if (!booking || (booking.userId !== req.user.id && req.user.role !== 'ADMIN')) {
    throw notFound('Booking not found.');
  }
  res.json({ booking });
});
