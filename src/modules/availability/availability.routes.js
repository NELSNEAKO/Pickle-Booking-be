import { Router } from 'express';
import { getSettings } from '../../services/settings.js';
import { badRequest } from '../../utils/httpError.js';
import { isDateStr, manilaDateStr } from '../../utils/time.js';
import { expireStaleBookings } from '../bookings/bookings.service.js';
import { getAvailability } from './availability.service.js';

export const availabilityRoutes = Router();

availabilityRoutes.get('/', async (req, res) => {
  const date = req.query.date || manilaDateStr();
  if (!isDateStr(date)) throw badRequest('date must be YYYY-MM-DD');
  await expireStaleBookings(); // unpaid holds free their slots right away
  res.json(await getAvailability(date));
});

export const publicRoutes = Router();

publicRoutes.get('/info', async (req, res) => {
  const s = await getSettings();
  res.json({
    facilityName: s.facilityName,
    address: s.address,
    contactPhone: s.contactPhone,
    messengerUrl: s.messengerUrl,
    maxHoursPerBooking: s.maxHoursPerBooking,
    bookingWindowDays: s.bookingWindowDays,
    maxActiveBookings: s.maxActiveBookings,
    paymentHoldMinutes: s.paymentHoldMinutes ?? 15,
  });
});
