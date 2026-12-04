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
  otpSecret: required('OTP_SECRET'),
  clientOrigins: (process.env.CLIENT_ORIGIN || 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  cookieSameSite: process.env.COOKIE_SAMESITE || 'lax',
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  semaphoreApiKey: process.env.SEMAPHORE_API_KEY || '',
  semaphoreSenderName: process.env.SEMAPHORE_SENDER_NAME || '',
  trustProxy: Number(process.env.TRUST_PROXY || 1),
};

export const isProd = env.nodeEnv === 'production';
