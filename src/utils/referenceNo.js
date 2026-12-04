import { randomInt } from 'node:crypto';

// No 0/O, 1/I/L — easy to read out loud and type.
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const LENGTH = 5;

export function generateReferenceNo() {
  let code = '';
  for (let i = 0; i < LENGTH; i++) code += ALPHABET[randomInt(ALPHABET.length)];
  return `PB-${code}`;
}

// Accepts "pb-7k3q2", "PB7K3Q2", "7k3q2" -> "PB-7K3Q2"; null if malformed.
export function normalizeReferenceNo(input) {
  let s = String(input ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (s.length === LENGTH + 2 && s.startsWith('PB')) s = s.slice(2);
  return s.length === LENGTH ? `PB-${s}` : null;
}
