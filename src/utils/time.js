// The Philippines is UTC+8 all year (no daylight saving), so a fixed offset is exact.
// Dates are passed around as "YYYY-MM-DD" strings in Manila time; instants are stored in UTC.
const OFFSET_MS = 8 * 60 * 60 * 1000;

export function manilaDateStr(date = new Date()) {
  return new Date(date.getTime() + OFFSET_MS).toISOString().slice(0, 10);
}

export function isDateStr(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

// Manila date + hour -> UTC Date
export function manilaToUtc(dateStr, hour = 0) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, hour) - OFFSET_MS);
}

export function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

// 0 = Sunday … 6 = Saturday
export function weekday(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function dayRangeUtc(dateStr) {
  return [manilaToUtc(dateStr, 0), manilaToUtc(addDays(dateStr, 1), 0)];
}

const dateFmt = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila',
  weekday: 'short',
  month: 'short',
  day: 'numeric',
});
const hourFmt = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila',
  hour: 'numeric',
  hour12: true,
});

// "Mon, Dec 8, 7 PM–9 PM"
export function formatSlotRange(startAt, endAt) {
  return `${dateFmt.format(startAt)}, ${hourFmt.format(startAt)}–${hourFmt.format(endAt)}`;
}
