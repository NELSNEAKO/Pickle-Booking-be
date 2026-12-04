# Pickle Booking — Backend

Node.js + Express + Prisma 6 + MongoDB API for the court booking app (Philippines, single facility).

- Frontend: [Pickle-Booking-fe](https://github.com/NELSNEAKO/Pickle-Booking-fe)
- Full spec: [PLAN.md](PLAN.md)

## Features

- Accounts with **mobile number + 6-digit PIN** (bcrypt, 5-try lockout, rate limits) — no SMS
- **Forgot PIN** by emailed one-time link; admins can set a temporary PIN
- Availability grid, 1-hour slots, up to 4 consecutive hours, 7-day window, 2 active bookings per player
- Double-booking prevented by a unique index on court + hour (`SlotLock`)
- **QR payment**: booking held 15 min (`AWAITING_PAYMENT`) → player uploads screenshot + amount →
  `PENDING_APPROVAL` → owner approves/rejects; balance collected at the venue
- Payment QR codes (GCash, Maya, any) managed by admins; images stored in MongoDB
- Emails via **Brevo (SMTP)**, with Mailjet or EmailJS + Gmail as alternatives: booking received, confirmed (receipt), rejected, reminder, PIN reset
- Admin: approvals with proof, counter lookup, balance paid, check-in, no-show strikes, courts, hours,
  peak pricing, blocked times, players, settings
- Background job (every minute): expire unpaid holds and unapproved bookings, send reminders

## Run locally

```bash
cp .env.example .env   # fill in DATABASE_URL (MongoDB Atlas) and JWT_SECRET
npm install
npm run db:push        # create collections and indexes
npm run db:seed        # settings, 4 courts, 6 AM–10 PM hours, peak price, admin (SEED_ADMIN_PHONE / SEED_ADMIN_PIN)
npm run user:pin -- --phone 09171234567 --pin 482913   # set or reset any account's PIN
npm run dev            # http://localhost:4000
```

- MongoDB must be a replica set (Prisma needs transactions) — MongoDB Atlas always is.
  Add your IP under Atlas **Network Access**, or the connection fails with a TLS error.
- Email provider: the first one configured of Brevo SMTP (`BREVO_SMTP_*`), Mailjet, EmailJS. With none, no email is sent: emails (including PIN reset links) are printed in the console (`[email:dev] ...`).
- Keep `prisma` and `@prisma/client` on **6.x** — Prisma 7 does not support MongoDB yet.
- Admins must upload at least one payment QR (Admin → Settings) before players can book.

## Deploy (Render)

- Build: `npm install --include=dev && npx prisma generate` · Start: `npm start` · Health check: `/api/health`
- Run `npm run db:push` against the production database after schema changes (Render doesn't run it).
- Env: `NODE_ENV=production`, `DATABASE_URL`, `JWT_SECRET`, `CLIENT_ORIGIN`, `APP_URL` (site address for email links),
  `TRUST_PROXY=2` (behind the Vercel `/api` rewrite), `COOKIE_SAMESITE`/`COOKIE_SECURE`,
  `BREVO_SMTP_HOST`, `BREVO_SMTP_PORT` (587, or 2525 if blocked), `BREVO_SMTP_USER`, `BREVO_SMTP_KEY`, `BREVO_FROM_EMAIL`, `BREVO_FROM_NAME`;
  or Mailjet: `MAILJET_API_KEY`, `MAILJET_SECRET_KEY`, `MAIL_FROM_EMAIL`, `MAIL_FROM_NAME`;
  or EmailJS: `EMAILJS_SERVICE_ID`, `EMAILJS_TEMPLATE_ID`, `EMAILJS_PUBLIC_KEY`, `EMAILJS_PRIVATE_KEY` (see `.env.example`).
- Use an always-on instance for real use: the background job runs in the server process.
