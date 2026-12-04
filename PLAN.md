# Court Booking System — Plan

> Status: **Phase 1 built** (phone + PIN accounts, QR payment with proof, owner approval, email receipts).
> Market: Philippines · Single facility · Mobile-first · Repos: `Pickle-Booking-fe`, `Pickle-Booking-be`

---

## 1. Goal

Players see open court slots and book in a few taps from their phone, without messaging the owner
("May slot pa po ba?"). They pay part or all of the fee by **GCash / Maya / any QR**, upload a screenshot,
and get a **reference number and receipts by email**. The owner checks the proof and approves each booking.
**No SMS** is used anywhere (no per-message costs).

---

## 2. Tech stack

| Layer | Choice |
|---|---|
| Frontend | Vue 3 + Vite, Vue Router, Pinia, Tailwind CSS v4, Axios — hosted on Vercel |
| Backend | Node.js + Express 5 — hosted on Render |
| Database | MongoDB Atlas (replica set, needed by Prisma) |
| ORM | Prisma **6.19** (Prisma 7 has no MongoDB support yet) |
| Email | **Mailjet** HTTP API (free, ~200/day); fallback **EmailJS + Gmail** (free, 200/month) while Mailjet is pending |
| Images | Stored in MongoDB (`Upload` collection); resized in the browser before upload |

Vercel forwards `/api/*` to Render, so the browser only talks to one domain (login cookie works on iPhone/Safari).

---

## 3. Business rules

| Rule | Value | Admin-adjustable |
|---|---|---|
| Slot length | 1 hour, on the hour | No |
| Max length of one booking | 4 consecutive hours, same court | Yes |
| Booking window | Up to 7 days ahead | Yes |
| Max active bookings per player | 2 (unpaid holds, pending and confirmed all count) | Yes |
| Payment | QR (GCash/Maya/any) — **any amount** ₱1…total online, rest at the venue | — |
| Proof of payment | **Required** before the booking reaches the owner | — |
| Payment hold | Slots held **15 min** while the player pays; then released | Yes |
| Approval | Owner approves / rejects each booking (with reason) | — |
| Unapproved bookings | Expire at the booking's start time; slots released | — |
| Cancellation | Player contacts the owner; only admin cancels (refunds handled by the owner) | — |
| No-show strikes | 3 strikes → online booking blocked until admin reinstates | Yes (limit) |
| Reminder | Email a few hours before a confirmed booking | Yes (on/off, hours) |
| Timezone / currency | Asia/Manila (stored UTC) · PHP in integer centavos | — |

**Pricing example:** 4 PM ₱300 + 5 PM peak ₱350 = ₱650 → player pays ₱200 online → **₱450 at the venue**.

---

## 4. Accounts (phone + 6-digit PIN, no SMS)

- The **mobile number** identifies the account (normalized to `+639XXXXXXXXX`; not verified).
- **Sign-up** happens at checkout (or on the login page): phone + PIN → **type the PIN again** →
  first name, last name, **email**, privacy consent (RA 10173).
- **Sign-in**: phone + PIN. Sessions last 30 days (httpOnly cookie). Admins sign in the same way.
- PIN rules: exactly 6 digits, obvious PINs refused (123456, 000000…), stored as a **bcrypt hash**.
  **5 wrong PINs → 15-minute lock**, plus per-IP rate limits.
- **Forgot PIN**: one-time reset link (30 min) emailed to the account's email. The owner can also set a
  **temporary PIN** in Admin → Players.
- Known trade-off: numbers aren't verified, so someone could register another person's number first;
  the owner can fix it in admin.

---

## 5. Player flow

1. **Grid**: pick a date (today → +7 days) and tap consecutive open hours on one court → **Reserve**.
2. **Checkout `/checkout`**
   - **A** phone + PIN → existing account signs in; new number → **B** confirm PIN → **C** names, email, consent.
   - **D Summary**: court, date, time, total, "receipt goes to …@gmail.com (change)" → **Continue to payment**
     (creates the booking as `AWAITING_PAYMENT`, slots locked, 15-min countdown).
   - **E Payment**: choose a QR (GCash/Maya/…), Save QR, account name/number with Copy, **amount paid**,
     **upload screenshot** → **Submit** → `PENDING_APPROVAL` + "Booking received" email.
3. Owner approves → **confirmation email** (receipt: reference, paid online, balance at venue).
   Rejects → email with the reason; slots released.
4. **At the venue**: show the reference number / QR → staff mark the balance paid → check in.

---

## 6. Booking statuses

```
AWAITING_PAYMENT ──┬── no proof within 15 min ─────────► EXPIRED   (slots released)
(slots held)       └── proof + amount sent ──► PENDING_APPROVAL
                                                 ├── admin rejects (reason) ──► REJECTED  (email, slots released)
                                                 ├── not approved by start ───► EXPIRED   (slots released)
                                                 └── admin approves ──► CONFIRMED (email)
                                                                          ├── checked in ──► COMPLETED
                                                                          ├── no-show ─────► NO_SHOW (+1 strike)
                                                                          └── admin cancels ► CANCELLED (slots released)
```
A background job (every minute) and every availability/booking read expire stale holds.

---

## 7. Data model (MongoDB via Prisma)

- **User**: phone (unique), name, firstName, lastName, email, pinHash, failedPinAttempts, pinLockedUntil,
  role (PLAYER/ADMIN), noShowCount, isBookingBlocked, consentAt.
- **PinReset**: tokenHash (unique), userId, expiresAt, usedAt.
- **Court**, **OperatingHours**, **PricingRule** (peak/off-peak), **Block** (maintenance/events).
- **Booking**: referenceNo (`PB-XXXXX`), user, court, startAt/endAt, hours, totalCentavos, status, holdExpiresAt,
  paidOnlineCentavos, paymentMethodLabel, proofUploadId, proofSubmittedAt, approval/rejection/cancel fields,
  paidAt/paidMethod (balance at venue), checkedInAt, reminderSentAt.
- **SlotLock**: unique (courtId, slotStart) — the double-booking guard; deleted when a booking is released.
- **Upload**: kind (QR | PROOF), mimeType, size, data (bytes) — type checked by file signature, max 2 MB.
- **PaymentMethod**: label, accountName, accountNumber, qrUploadId, isActive, sortOrder.
- **Settings**: facility info, default price, limits, reminder, paymentHoldMinutes.

New fields on existing documents are optional so older records still load.

---

## 8. Admin panel

| Screen | Features |
|---|---|
| Dashboard | Pending count, day's bookings, collected (online + at venue), balances to collect |
| Pending approvals | Proof thumbnail, amount + method, balance, player's no-shows → Approve / Review / bulk approve |
| Counter lookup | Reference number (typed or scanner) → mark balance paid, check in |
| Bookings | Search by reference, name, phone or email; filters; all actions |
| Schedule | Day grid of all courts (holds, pending, confirmed, blocks) |
| Courts · Hours & pricing · Blocks | Courts, opening hours, regular/peak prices, closed times |
| Players | Search, history, block/reinstate, make admin, **set temporary PIN**, add staff (temporary PIN) |
| Settings | Facility info, limits, payment hold minutes, reminder email, **Payment QR codes** (upload/edit/hide) |

---

## 9. API (summary)

- Auth: `POST /auth/pin`, `/auth/register`, `/auth/pin/forgot`, `/auth/pin/reset`, `/auth/pin/change`,
  `GET/PATCH /auth/me`, `POST /auth/logout`
- Public: `GET /availability?date=`, `/public/info`, `/public/payment-methods`, `/uploads/:id`
- Player: `POST /bookings`, `POST /bookings/:ref/payment`, `GET /bookings/me`, `GET /bookings/:ref`
- Admin: dashboard, bookings (pending, lookup, approve/reject/cancel/paid/check-in/no-show, bulk approve),
  schedule, courts, hours, pricing rules, blocks, players (+ temp-pin, role, block), payment-methods, settings

---

## 10. Phases

**Phase 1 — done:** everything above.

**Phase 2:** open play (per-head sessions), reports (monthly collections, court usage), recurring bookings,
clean-up of old payment screenshots.

**Later (if needed):** PayMongo for automatic payment confirmation, multiple branches, SMS notifications.

---

## 11. Setup checklist (production)

1. Render env: `MAILJET_API_KEY`, `MAILJET_SECRET_KEY`, `MAIL_FROM_EMAIL` (validated sender in Mailjet), `MAIL_FROM_NAME`,
   `APP_URL=https://pickle-booknow.vercel.app`, `TRUST_PROXY=2`; remove `SEMAPHORE_*` and `OTP_SECRET`.
2. Give the admin a PIN: `npm run user:pin -- --phone 0917XXXXXXX --pin XXXXXX`.
3. Admin → Settings: facility name/address/contact, and **upload at least one payment QR** (bookings are
   refused until one exists).
4. Before launch: delete test accounts, change the Atlas password and JWT secret that were shared in chat,
   restrict Atlas Network Access, move Render to an always-on plan (reminders/expiry run in the server).
