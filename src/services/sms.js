import { env } from '../config/env.js';
import { toLocalPhone } from '../utils/phone.js';

const BASE_URL = 'https://api.semaphore.co/api/v4';

async function post(path, params) {
  if (!env.semaphoreApiKey) {
    // Development: no API key, so print instead of sending.
    const text = params.code ? params.message.replace('{otp}', params.code) : params.message;
    console.log(`[sms:dev] to ${params.number}: ${text}`);
    return { dev: true };
  }
  const body = new URLSearchParams({ apikey: env.semaphoreApiKey, ...params });
  if (env.semaphoreSenderName) body.set('sendername', env.semaphoreSenderName);
  const res = await fetch(`${BASE_URL}${path}`, { method: 'POST', body });
  if (!res.ok) throw new Error(`Semaphore ${res.status}: ${await res.text()}`);
  return res.json();
}

// Semaphore's OTP route (priority delivery). {otp} is replaced with `code`.
export function sendOtp(phone, code) {
  return post('/otp', {
    number: toLocalPhone(phone),
    message: 'Your pickleball booking login code is {otp}. It expires in 5 minutes. Do not share it.',
    code,
  });
}

// Notifications never break the request that triggered them.
export async function sendSms(phone, message) {
  try {
    return await post('/messages', { number: toLocalPhone(phone), message });
  } catch (err) {
    console.error('[sms] failed:', err.message);
    return null;
  }
}
