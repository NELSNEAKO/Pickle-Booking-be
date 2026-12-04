import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/db.js';
import { requireAuth } from '../../middleware/auth.js';
import { notFound } from '../../utils/httpError.js';
import { normalizeReferenceNo } from '../../utils/referenceNo.js';
import { uploadUrl } from '../uploads/uploads.service.js';
import {
  balanceOf,
  bookingInclude,
  createBooking,
  expireStaleBookings,
  listMyBookings,
  submitPayment,
} from './bookings.service.js';

export const bookingRoutes = Router();
bookingRoutes.use(requireAuth);

const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid id');

// Adds fields the screens need: proof image URL and the balance left for the venue.
export function bookingJson(b) {
  return { ...b, proofUrl: uploadUrl(b.proofUploadId), balanceCentavos: balanceOf(b) };
}

async function findOwnBooking(req) {
  const referenceNo = normalizeReferenceNo(req.params.referenceNo);
  const booking = referenceNo
    ? await prisma.booking.findUnique({ where: { referenceNo }, include: bookingInclude })
    : null;
  if (!booking || (booking.userId !== req.user.id && req.user.role !== 'ADMIN')) {
    throw notFound('Booking not found.');
  }
  return booking;
}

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
  res.status(201).json({ booking: bookingJson(booking) });
});

bookingRoutes.get('/me', async (req, res) => {
  await expireStaleBookings();
  res.json({ bookings: (await listMyBookings(req.user.id)).map(bookingJson) });
});

bookingRoutes.get('/:referenceNo', async (req, res) => {
  await expireStaleBookings();
  res.json({ booking: bookingJson(await findOwnBooking(req)) });
});

// Proof of payment (image as a data URL). The larger body limit is set for this path in app.js.
bookingRoutes.post('/:referenceNo/payment', async (req, res) => {
  const body = z
    .object({
      methodLabel: z.string().min(1, 'Choose how you paid'),
      amountCentavos: z.number().int(),
      image: z.string().min(1, 'Upload a screenshot of your payment'),
    })
    .parse(req.body);
  const booking = await findOwnBooking(req);
  const updated = await submitPayment(req.user, booking, body);
  res.json({ booking: bookingJson(updated) });
});
