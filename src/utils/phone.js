// Accepts 09171234567, 9171234567, +639171234567, 639171234567 (spaces/dashes ignored).
// Returns +639XXXXXXXXX, or null if it is not a PH mobile number.
export function normalizePhPhone(input) {
  const digits = String(input ?? '').replace(/\D/g, '');
  let local;
  if (digits.length === 12 && digits.startsWith('639')) local = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('09')) local = digits.slice(1);
  else if (digits.length === 10 && digits.startsWith('9')) local = digits;
  else return null;
  return `+63${local}`;
}

// +639171234567 -> 09171234567 (the format Semaphore and Filipino users expect)
export function toLocalPhone(phone) {
  return `0${phone.slice(3)}`;
}
