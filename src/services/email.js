import { env } from '../config/env.js';

const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';

// Sends one email through Brevo's HTTP API (works on hosts that block SMTP ports).
// Without BREVO_API_KEY (development) the email is printed to the console instead.
// Never throws: a failed email must not break the booking action that triggered it.
export async function sendEmail({ to, toName, subject, text, html }) {
  if (!to) return null;
  if (!env.brevoApiKey) {
    console.log(`[email:dev] to ${to} | ${subject}\n${text}\n[/email:dev]`);
    return { dev: true };
  }
  try {
    const res = await fetch(BREVO_URL, {
      method: 'POST',
      headers: { 'api-key': env.brevoApiKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: { email: env.mailFromEmail, name: env.mailFromName },
        to: [{ email: to, ...(toName ? { name: toName } : {}) }],
        subject,
        textContent: text,
        htmlContent: html,
      }),
    });
    if (!res.ok) throw new Error(`Brevo ${res.status}: ${await res.text()}`);
    return await res.json();
  } catch (err) {
    console.error('[email] failed:', err.message);
    return null;
  }
}
