import { prisma } from '../../config/db.js';
import { sendEmail } from '../../services/email.js';
import {
  bookingApprovedEmail,
  bookingReceivedEmail,
  bookingRejectedEmail,
  bookingReminderEmail,
} from '../../services/emailTemplates.js';
import { getSettings, priceForHour } from '../../services/settings.js';
import { badRequest, conflict, forbidden, notFound } from '../../utils/httpError.js';
import { generateReferenceNo } from '../../utils/referenceNo.js';
import { addDays, isDateStr, manilaDateStr, manilaToUtc, weekday } from '../../utils/time.js';
import { isBlocked } from '../availability/availability.service.js';
import { listActivePaymentMethods } from '../payments/paymentMethods.routes.js';
import { saveImage } from '../uploads/uploads.service.js';

// Bookings that hold their slots and count toward a player's limit.
export const ACTIVE_STATUSES = ['AWAITING_PAYMENT', 'PENDING_APPROVAL', 'CONFIRMED'];
const HOUR_MS = 60 * 60 * 1000;
const DEFAULT_HOLD_MINUTES = 15;

export const bookingInclude = {
  court: { select: { id: true, name: true, type: true } },
  user: {
    select: { id: true, name: true, firstName: true, lastName: true, phone: true, email: true, noShowCount: true, isBookingBlocked: true },
  },
};

export function balanceOf(b) {
  return Math.max(0, b.totalCentavos - (b.paidOnlineCentavos ?? 0));
}

async function notify(booking, mail) {
  if (!booking.user?.email) return;
  await sendEmail({ to: booking.user.email, toName: booking.user.name, ...mail });
}

// ---------- Player ----------

// Step D of checkout: holds the slots while the player pays (status AWAITING_PAYMENT).
export async function createBooking(user, { courtId, date, startHour, hours }) {
  if (user.isBookingBlocked) {
    throw forbidden('Online booking is paused for your account. Please contact the owner.', 'BOOKING_BLOCKED');
  }
  if (!user.name) throw badRequest('Please add your name first.', 'NAME_REQUIRED');
  if (!user.email) throw badRequest('Please add your email first, so we can send your receipt.', 'EMAIL_REQUIRED');

  await expireStaleBookings();
  const settings = await getSettings();
  const today = manilaDateStr();
  if (!isDateStr(date)) throw badRequest('Invalid date.');
  if (date < today || date > addDays(today, settings.bookingWindowDays)) {
    throw badRequest(`You can book up to ${settings.bookingWindowDays} days ahead.`, 'OUTSIDE_WINDOW');
  }
  if (hours < 1 || hours > settings.maxHoursPerBooking) {
    throw badRequest(`You can book 1 to ${settings.maxHoursPerBooking} hours at a time.`, 'TOO_MANY_HOURS');
  }
  if (!(await listActivePaymentMethods()).length) {
    throw badRequest('Online payment is not set up yet. Please contact the owner.', 'NO_PAYMENT_METHOD');
  }

  const court = await prisma.court.findUnique({ where: { id: courtId } });
  if (!court?.isActive) throw notFound('Court not found.');

  const dow = weekday(date);
  const opening = await prisma.operatingHours.findUnique({ where: { dayOfWeek: dow } });
  if (!opening || opening.isClosed || startHour < opening.openHour || startHour + hours > opening.closeHour) {
    throw badRequest('That time is outside opening hours.', 'OUTSIDE_HOURS');
  }

  const startAt = manilaToUtc(date, startHour);
  const endAt = manilaToUtc(date, startHour + hours);
  const now = new Date();
  if (startAt <= now) throw badRequest('That time has already started.', 'IN_PAST');

  const blocks = await prisma.block.findMany({ where: { startAt: { lt: endAt }, endAt: { gt: startAt } } });
  if (isBlocked(blocks, court.id, startAt, endAt)) {
    throw conflict('That court is not available at that time.', 'BLOCKED');
  }

  const activeCount = await prisma.booking.count({
    where: { userId: user.id, status: { in: ACTIVE_STATUSES }, startAt: { gt: now } },
  });
  if (activeCount >= settings.maxActiveBookings) {
    throw badRequest(
      `You already have ${activeCount} upcoming booking${activeCount === 1 ? '' : 's'} (limit ${settings.maxActiveBookings}).`,
      'MAX_ACTIVE',
    );
  }

  const slotStarts = Array.from({ length: hours }, (_, i) => new Date(startAt.getTime() + i * HOUR_MS));
  const taken = await prisma.slotLock.count({ where: { courtId: court.id, slotStart: { in: slotStarts } } });
  if (taken) throw conflict('Sorry, one of those slots was just booked. Please pick another time.', 'SLOT_TAKEN');

  const rules = await prisma.pricingRule.findMany();
  const totalCentavos = slotStarts.reduce(
    (sum, _, i) => sum + priceForHour(rules, court.id, dow, startHour + i, settings),
    0,
  );
  const holdExpiresAt = new Date(now.getTime() + (settings.paymentHoldMinutes ?? DEFAULT_HOLD_MINUTES) * 60 * 1000);

  // The unique (courtId, slotStart) index on SlotLock is the real double-booking guard.
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        const booking = await tx.booking.create({
          data: {
            referenceNo: generateReferenceNo(),
            userId: user.id,
            courtId: court.id,
            startAt,
            endAt,
            hours,
            totalCentavos,
            status: 'AWAITING_PAYMENT',
            holdExpiresAt,
            paidOnlineCentavos: 0,
          },
          include: bookingInclude,
        });
        await tx.slotLock.createMany({
          data: slotStarts.map((slotStart) => ({ courtId: court.id, slotStart, bookingId: booking.id })),
        });
        return booking;
      });
    } catch (err) {
      // Two requests racing for the same slot: MongoDB aborts one with a write conflict.
      // Retry — the retry then hits the unique index and reports the slot as taken.
      if (err?.code === 'P2034') continue;
      if (err?.code !== 'P2002') throw err;
      if (String(err.meta?.target ?? '').includes('referenceNo')) continue; // rare: regenerate
      throw conflict('Sorry, one of those slots was just booked. Please pick another time.', 'SLOT_TAKEN');
    }
  }
  throw new Error('Could not generate a unique reference number');
}

// Step E of checkout: proof of payment → the booking goes to the owner for approval.
export async function submitPayment(user, booking, { methodLabel, amountCentavos, image }) {
  if (booking.userId !== user.id) throw notFound('Booking not found.');
  if (booking.status !== 'AWAITING_PAYMENT') {
    throw badRequest('Payment for this booking was already sent.', 'BAD_STATUS');
  }
  if (!booking.holdExpiresAt || booking.holdExpiresAt <= new Date()) {
    await expireStaleBookings();
    throw badRequest('Your payment time ran out and the slot was released. Please book again.', 'HOLD_EXPIRED');
  }
  const methods = await listActivePaymentMethods();
  const method = methods.find((m) => m.label === methodLabel);
  if (!method) throw badRequest('Choose how you paid.', 'INVALID_METHOD');
  if (!Number.isInteger(amountCentavos) || amountCentavos < 100 || amountCentavos > booking.totalCentavos) {
    throw badRequest(`Enter the amount you paid (₱1 to ₱${booking.totalCentavos / 100}).`, 'INVALID_AMOUNT');
  }

  const proofUploadId = await saveImage('PROOF', image, user.id);
  // Conditional update: if the hold expired in the meantime, nothing is changed.
  const { count } = await prisma.booking.updateMany({
    where: { id: booking.id, status: 'AWAITING_PAYMENT' },
    data: {
      status: 'PENDING_APPROVAL',
      paidOnlineCentavos: amountCentavos,
      paymentMethodLabel: method.label,
      proofUploadId,
      proofSubmittedAt: new Date(),
      holdExpiresAt: null,
    },
  });
  if (!count) {
    await prisma.upload.delete({ where: { id: proofUploadId } }).catch(() => {});
    throw badRequest('Your payment time ran out and the slot was released. Please book again.', 'HOLD_EXPIRED');
  }
  const updated = await prisma.booking.findUnique({ where: { id: booking.id }, include: bookingInclude });
  const settings = await getSettings();
  await notify(updated, bookingReceivedEmail(settings.facilityName, updated));
  return updated;
}

export function listMyBookings(userId) {
  return prisma.booking.findMany({
    where: { userId },
    orderBy: { startAt: 'desc' },
    take: 50,
    include: bookingInclude,
  });
}

// ---------- Admin transitions ----------

async function load(id) {
  const booking = await prisma.booking.findUnique({ where: { id }, include: bookingInclude });
  if (!booking) throw notFound('Booking not found.');
  return booking;
}

function requireStatus(booking, allowed, action) {
  if (!allowed.includes(booking.status)) {
    throw badRequest(`Can't ${action} a booking that is ${booking.status.replaceAll('_', ' ').toLowerCase()}.`, 'BAD_STATUS');
  }
}

function releaseSlots(tx, bookingId) {
  return tx.slotLock.deleteMany({ where: { bookingId } });
}

export async function approveBooking(id, adminId) {
  const booking = await load(id);
  requireStatus(booking, ['PENDING_APPROVAL'], 'approve');
  const now = new Date();
  if (booking.startAt <= now) throw badRequest('This booking has already started and can no longer be approved.', 'EXPIRED');

  const settings = await getSettings();
  // Approved inside the reminder window: the confirmation email doubles as the reminder.
  const withinReminder = booking.startAt.getTime() - now.getTime() <= settings.reminderHoursBefore * HOUR_MS;

  const updated = await prisma.booking.update({
    where: { id },
    data: {
      status: 'CONFIRMED',
      approvedAt: now,
      approvedBy: adminId,
      ...(withinReminder ? { reminderSentAt: now } : {}),
    },
    include: bookingInclude,
  });
  await notify(updated, bookingApprovedEmail(settings.facilityName, updated));
  return updated;
}

export async function rejectBooking(id, adminId, reason) {
  const booking = await load(id);
  requireStatus(booking, ['PENDING_APPROVAL'], 'reject');
  const updated = await prisma.$transaction(async (tx) => {
    await releaseSlots(tx, id);
    return tx.booking.update({
      where: { id },
      data: { status: 'REJECTED', rejectedAt: new Date(), rejectedBy: adminId, rejectReason: reason },
      include: bookingInclude,
    });
  });
  const settings = await getSettings();
  await notify(updated, bookingRejectedEmail(settings.facilityName, updated, reason));
  return updated;
}

export async function cancelBooking(id, adminId, reason) {
  const booking = await load(id);
  requireStatus(booking, ACTIVE_STATUSES, 'cancel');
  return prisma.$transaction(async (tx) => {
    await releaseSlots(tx, id);
    return tx.booking.update({
      where: { id },
      data: { status: 'CANCELLED', cancelledAt: new Date(), cancelledBy: adminId, cancelReason: reason, holdExpiresAt: null },
      include: bookingInclude,
    });
  });
}

// The balance (total minus what was paid online) collected at the venue.
export async function markPaid(id, adminId, method) {
  const booking = await load(id);
  requireStatus(booking, ['CONFIRMED', 'COMPLETED'], 'mark as paid');
  if (booking.paidAt) throw badRequest('Already marked as paid.', 'ALREADY_PAID');
  if (balanceOf(booking) === 0) throw badRequest('Nothing left to pay — it was fully paid online.', 'NO_BALANCE');
  return prisma.booking.update({
    where: { id },
    data: { paidAt: new Date(), paidMethod: method, paidBy: adminId },
    include: bookingInclude,
  });
}

export async function checkIn(id) {
  const booking = await load(id);
  requireStatus(booking, ['CONFIRMED'], 'check in');
  return prisma.booking.update({
    where: { id },
    data: { status: 'COMPLETED', checkedInAt: new Date() },
    include: bookingInclude,
  });
}

export async function markNoShow(id) {
  const booking = await load(id);
  requireStatus(booking, ['CONFIRMED'], 'mark as no-show');
  if (booking.startAt > new Date()) throw badRequest("Can't mark a no-show before the booking starts.", 'NOT_STARTED');
  const settings = await getSettings();
  return prisma.$transaction(async (tx) => {
    const user = await tx.user.update({
      where: { id: booking.userId },
      data: { noShowCount: { increment: 1 } },
    });
    if (user.noShowCount >= settings.noShowStrikeLimit && !user.isBookingBlocked) {
      await tx.user.update({ where: { id: user.id }, data: { isBookingBlocked: true } });
    }
    return tx.booking.update({ where: { id }, data: { status: 'NO_SHOW' }, include: bookingInclude });
  });
}

// ---------- Background (also called before reads that depend on free slots) ----------

// Unpaid holds past their deadline, and pending bookings never approved by their start time.
export async function expireStaleBookings() {
  const now = new Date();
  const stale = await prisma.booking.findMany({
    where: {
      OR: [
        { status: 'AWAITING_PAYMENT', holdExpiresAt: { lte: now } },
        { status: 'AWAITING_PAYMENT', startAt: { lte: now } },
        { status: 'PENDING_APPROVAL', startAt: { lte: now } },
      ],
    },
    select: { id: true },
  });
  if (!stale.length) return 0;
  const ids = stale.map((b) => b.id);
  await prisma.$transaction([
    prisma.slotLock.deleteMany({ where: { bookingId: { in: ids } } }),
    prisma.booking.updateMany({
      where: { id: { in: ids }, status: { in: ['AWAITING_PAYMENT', 'PENDING_APPROVAL'] } },
      data: { status: 'EXPIRED', holdExpiresAt: null },
    }),
  ]);
  return ids.length;
}

export async function sendDueReminders() {
  const settings = await getSettings();
  if (!settings.reminderEnabled) return 0;
  const now = new Date();
  const due = await prisma.booking.findMany({
    where: {
      status: 'CONFIRMED',
      reminderSentAt: null,
      startAt: { gt: now, lte: new Date(now.getTime() + settings.reminderHoursBefore * HOUR_MS) },
    },
    include: bookingInclude,
  });
  for (const b of due) {
    // Mark first so a slow email never causes a duplicate on the next run.
    await prisma.booking.update({ where: { id: b.id }, data: { reminderSentAt: new Date() } });
    await notify(b, bookingReminderEmail(settings.facilityName, b));
  }
  return due.length;
}
