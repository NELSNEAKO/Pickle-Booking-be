import { env } from '../config/env.js';

const MAILJET_URL = 'https://api.mailjet.com/v3.1/send';
const EMAILJS_URL = 'https://api.emailjs.com/api/v1.0/email/send';

const mailjetReady = () => !!(env.mailjetApiKey && env.mailjetSecretKey && env.mailFromEmail);
const emailjsReady = () => !!(env.emailjsServiceId && env.emailjsTemplateId && env.emailjsPublicKey && env.emailjsPrivateKey);

// Which provider sends: Mailjet when its keys are set, otherwise EmailJS, otherwise the console (development).
export function emailProvider() {
  if (mailjetReady()) return 'mailjet';
  if (emailjsReady()) return 'emailjs';
  return 'console';
}

// Sends one email. Never throws: a failed email must not break the booking action that triggered it.
export async function sendEmail(message) {
  if (!message?.to) return null;
  const provider = emailProvider();
  if (provider === 'console') {
    console.log(`[email:dev] to ${message.to} | ${message.subject}\n${message.text}\n[/email:dev]`);
    return { dev: true };
  }
  try {
    return provider === 'mailjet' ? await viaMailjet(message) : await viaEmailjs(message);
  } catch (err) {
    console.error(`[email] failed (${provider}):`, err.message);
    return null;
  }
}

async function viaMailjet({ to, toName, subject, text, html }) {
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
  if (!res.ok || body?.Messages?.[0]?.Status !== 'success') {
    const detail = body?.Messages?.[0]?.Errors?.[0]?.ErrorMessage || body?.ErrorMessage || res.statusText;
    throw new Error(`Mailjet ${res.status}: ${detail}`);
  }
  return body;
}

// EmailJS sends through the Gmail account connected to the EmailJS service. One template serves every email:
// To Email = {{to_email}}, Subject = {{subject}}, Content = {{{message_html}}} (three braces keep the HTML).
async function viaEmailjs({ to, toName, subject, text, html }) {
  const res = await fetch(EMAILJS_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      service_id: env.emailjsServiceId,
      template_id: env.emailjsTemplateId,
      user_id: env.emailjsPublicKey,
      accessToken: env.emailjsPrivateKey,
      template_params: {
        to_email: to,
        to_name: toName || '',
        subject,
        message_html: html,
        message_text: text,
        from_name: env.mailFromName,
      },
    }),
  });
  if (!res.ok) throw new Error(`EmailJS ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return { ok: true };
}
