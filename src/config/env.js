import 'dotenv/config';

function required(key) {
  const value = process.env[key];
  if (!value) throw new Error(`Missing environment variable ${key} (see .env.example)`);
  return value;
}

required('DATABASE_URL');

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 4000),
  jwtSecret: required('JWT_SECRET'),
  clientOrigins: (process.env.CLIENT_ORIGIN || 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  // Public address of the website, used in email links (PIN reset, booking page).
  appUrl: (process.env.APP_URL || process.env.CLIENT_ORIGIN?.split(',')[0] || 'http://localhost:5173').replace(/\/+$/, ''),
  cookieSameSite: process.env.COOKIE_SAMESITE || 'lax',
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  trustProxy: Number(process.env.TRUST_PROXY || 1),
  // Mailjet (transactional email). Without both keys, emails are printed to the console.
  mailjetApiKey: process.env.MAILJET_API_KEY || '',
  mailjetSecretKey: process.env.MAILJET_SECRET_KEY || '',
  // EmailJS (fallback while Mailjet isn't set up): sends through a connected Gmail. Used only without Mailjet keys.
  emailjsServiceId: process.env.EMAILJS_SERVICE_ID || '',
  emailjsTemplateId: process.env.EMAILJS_TEMPLATE_ID || '',
  emailjsPublicKey: process.env.EMAILJS_PUBLIC_KEY || '',
  emailjsPrivateKey: process.env.EMAILJS_PRIVATE_KEY || '',
  mailFromEmail: process.env.MAIL_FROM_EMAIL || '',
  mailFromName: process.env.MAIL_FROM_NAME || 'Court Booking',
};

export const isProd = env.nodeEnv === 'production';
