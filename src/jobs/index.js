import { expireStaleBookings, sendDueReminders } from '../modules/bookings/bookings.service.js';

const INTERVAL_MS = 60 * 1000;
let running = false;

async function tick() {
  if (running) return;
  running = true;
  try {
    const expired = await expireStaleBookings();
    if (expired) console.log(`[jobs] expired ${expired} unpaid or unapproved booking(s)`);
    const reminded = await sendDueReminders();
    if (reminded) console.log(`[jobs] sent ${reminded} reminder(s)`);
  } catch (err) {
    console.error('[jobs] failed:', err.message);
  } finally {
    running = false;
  }
}

export function startJobs() {
  tick();
  return setInterval(tick, INTERVAL_MS);
}
