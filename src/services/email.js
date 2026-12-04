import { env } from '../config/env.js';

const MAILJET_URL = 'https://api.mailjet.com/v3.1/send';

// Sends one email through Mailjet's HTTP API (works on hosts that block SMTP ports).
// Without Mailjet keys (development) the email is printed to the console instead.
// Never throws: a failed email must not break the booking action that triggered it.
export async function sendEmail({ to, toName, subject, text, html }) {
  if (!to) return null;
  if (!env.mailjetApiKey || !env.mailjetSecretKey) {
    console.log(`[email:dev] to ${to} | ${subject}\n${text}\n[/email:dev]`);
    return { dev: true };
  }
  try {
    const auth = Buffer.from(`${env.mailjetApiKey}:${env.mailjetSecretKey}`).toString('base64');
    const res = await fetch(MAILJET_URL, {
      method: 'POST',
      headers: { authorization: `Basic ${auth}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        Messages: [
          {
            From: { Email: env.mailFromEmail, Name: env.mailFromName },
            To: [{ Email: to, ...(toName ? { Name: toName } : {}) }],
            Subject: subject,
            TextPart: text,
            HTMLPart: html,
          },
        ],
      }),
    });
    const body = await res.json().catch(() => null);
    const status = body?.Messages?.[0]?.Status;
    if (!res.ok || status !== 'success') {
      const detail = body?.Messages?.[0]?.Errors?.[0]?.ErrorMessage || body?.ErrorMessage || res.statusText;
      throw new Error(`Mailjet ${res.status}: ${detail}`);
    }
    return body;
  } catch (err) {
    console.error('[email] failed:', err.message);
    return null;
  }
}
