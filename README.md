# Pickle Booking — Backend

Node.js + Express + Prisma 6 + MongoDB API for the pickleball court booking app (Philippines, single facility).

- Frontend: [Pickle-Booking-fe](https://github.com/NELSNEAKO/Pickle-Booking-fe)
- Full spec: [PLAN.md](PLAN.md)

## Features

- Phone + SMS code login (Semaphore), JWT in an httpOnly cookie, rate limits, Data Privacy Act consent
- Availability grid, 1-hour slots, up to 4 consecutive hours per booking, 7-day window, 2 active bookings per player
- Double-booking prevented by a unique index on court + hour (`SlotLock`)
- Owner approval: `PENDING_APPROVAL → CONFIRMED / REJECTED`, unapproved bookings expire at start time
- Admin: approvals, counter lookup by reference number, mark paid (Cash / GCash / Maya), check-in, no-show strikes,
  courts, opening hours, peak pricing, blocked times, players, settings
- Background job (every minute): expire unapproved bookings, send reminder SMS

## Run locally

```bash
cp .env.example .env   # fill in DATABASE_URL (MongoDB Atlas), JWT_SECRET, OTP_SECRET
npm install
npm run db:push        # create collections and indexes
npm run db:seed        # settings, 4 courts, 6 AM–10 PM hours, peak price, admin (SEED_ADMIN_PHONE)
npm run dev            # http://localhost:4000
```

- MongoDB must be a replica set (Prisma needs transactions) — MongoDB Atlas always is.
  Add your IP under Atlas **Network Access**, or the connection fails with a TLS error.
- Without `SEMAPHORE_API_KEY`, no SMS is sent: login codes and notifications are printed in the console (`[sms:dev] ...`).
- Keep `prisma` and `@prisma/client` on **6.x** — Prisma 7 does not support MongoDB yet.

## Deploy

- `npm start` on an always-on host (the background job runs in the same process).
- Set `CLIENT_ORIGIN` to the frontend URL. If frontend and API are on different domains,
  set `COOKIE_SAMESITE=none` and `COOKIE_SECURE=true`.
- Set `SEMAPHORE_API_KEY` and a registered `SEMAPHORE_SENDER_NAME` for real SMS.
