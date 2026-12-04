// Booking emails: plain text plus a simple HTML version that reads well in Gmail on a phone.
import { env } from '../config/env.js';
import { formatPeso } from '../utils/money.js';
import { formatSlotRange } from '../utils/time.js';

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function balanceOf(b) {
  return Math.max(0, b.totalCentavos - (b.paidOnlineCentavos ?? 0));
}

function rows(b) {
  return [
    ['Reference no.', b.referenceNo],
    ['Court', b.court.name],
    ['When', formatSlotRange(b.startAt, b.endAt)],
    ['Total', formatPeso(b.totalCentavos)],
    ['Paid online', `${formatPeso(b.paidOnlineCentavos ?? 0)}${b.paymentMethodLabel ? ` (${b.paymentMethodLabel})` : ''}`],
    ['Balance at the venue', formatPeso(balanceOf(b))],
  ];
}

function layout(facility, heading, intro, b, outro = '') {
  const link = b ? `${env.appUrl}/bookings/${b.referenceNo}` : '';
  const table = b
    ? `<table style="width:100%;border-collapse:collapse;margin:16px 0;font-size:14px">${rows(b)
        .map(
          ([k, v]) =>
            `<tr><td style="padding:6px 0;color:#57534e">${escapeHtml(k)}</td><td style="padding:6px 0;text-align:right;font-weight:600">${escapeHtml(v)}</td></tr>`,
        )
        .join('')}</table>`
    : '';
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;max-width:480px;margin:auto;color:#1c1917">
<p style="font-size:13px;color:#57534e;margin:0 0 8px">${escapeHtml(facility)}</p>
<h1 style="font-size:20px;margin:0 0 12px">${escapeHtml(heading)}</h1>
<p style="font-size:14px;line-height:1.5;margin:0">${escapeHtml(intro)}</p>
${table}
${outro ? `<p style="font-size:14px;line-height:1.5">${escapeHtml(outro)}</p>` : ''}
${link ? `<p><a href="${link}" style="display:inline-block;background:#047857;color:#fff;padding:10px 16px;border-radius:10px;text-decoration:none;font-weight:600">View booking</a></p>` : ''}
</div>`;
  const text = [
    facility,
    '',
    heading,
    intro,
    '',
    ...(b ? rows(b).map(([k, v]) => `${k}: ${v}`) : []),
    ...(outro ? ['', outro] : []),
    ...(link ? ['', `View booking: ${link}`] : []),
  ].join('\n');
  return { html, text };
}

export function bookingReceivedEmail(facility, b) {
  return {
    subject: `Booking received – ${b.referenceNo}`,
    ...layout(
      facility,
      'We got your booking',
      'Thanks! Your payment proof was received. The owner will check it and confirm your booking. Your slot is held until then.',
      b,
      'Keep your reference number. You will get another email once it is confirmed.',
    ),
  };
}

export function bookingApprovedEmail(facility, b) {
  return {
    subject: `Confirmed – ${b.referenceNo}`,
    ...layout(
      facility,
      'Your booking is confirmed',
      'See you on the court! Show your reference number at the counter.',
      b,
      balanceOf(b) > 0 ? `Please pay the balance of ${formatPeso(balanceOf(b))} at the venue.` : 'Fully paid — nothing to pay at the venue.',
    ),
  };
}

export function bookingRejectedEmail(facility, b, reason) {
  return {
    subject: `Booking not approved – ${b.referenceNo}`,
    ...layout(
      facility,
      'Sorry, your booking was not approved',
      `Reason: ${reason}`,
      b,
      'For questions about your payment, please contact the owner and mention your reference number.',
    ),
  };
}

export function bookingReminderEmail(facility, b) {
  return {
    subject: `Reminder – ${b.court.name}, ${formatSlotRange(b.startAt, b.endAt)}`,
    ...layout(
      facility,
      'See you soon!',
      'This is a reminder of your court booking.',
      b,
      balanceOf(b) > 0 ? `Balance to pay at the venue: ${formatPeso(balanceOf(b))}.` : '',
    ),
  };
}

export function pinResetEmail(facility, name, link) {
  const intro = `Hi ${name || 'there'}, someone asked to reset the PIN for your account. If it was you, open the link below within 30 minutes. If not, you can ignore this email.`;
  return {
    subject: 'Reset your PIN',
    html: `<div style="font-family:Arial,Helvetica,sans-serif;max-width:480px;margin:auto;color:#1c1917">
<p style="font-size:13px;color:#57534e;margin:0 0 8px">${escapeHtml(facility)}</p>
<h1 style="font-size:20px;margin:0 0 12px">Reset your PIN</h1>
<p style="font-size:14px;line-height:1.5">${escapeHtml(intro)}</p>
<p><a href="${link}" style="display:inline-block;background:#047857;color:#fff;padding:10px 16px;border-radius:10px;text-decoration:none;font-weight:600">Set a new PIN</a></p>
</div>`,
    text: `${facility}\n\nReset your PIN\n${intro}\n\n${link}`,
  };
}
