# Pickleball Booking System — Plan

> Status: **Draft / proposal phase.** No code is written until this plan is approved.
> Market: Philippines · Single facility · Mobile-first

---

## 1. Goal

Let players see open pickleball court slots and reserve them in a few taps from their phone,
without messaging the owner ("May slot pa po ba?"). Each booking gets a **reference number**
the player shows at the venue. The owner **approves each booking** in a simple admin panel,
manages courts, looks up bookings by reference number, and records payments at the venue.

---

## 2. Tech stack

| Layer | Choice |
|---|---|
| Frontend | Vue 3 + Vite, Vue Router, Pinia, Tailwind CSS, Axios |
| Backend | Node.js + Express |
| Database | MongoDB (Atlas, replica set required by Prisma) |
| ORM | Prisma (pin a major version that supports MongoDB — verify before setup) |
| SMS | Semaphore (OTP endpoint + regular SMS) |
| Payment | None online — full payment at the venue |

Client and server are **separate folders, separate `package.json`, deployed separately**.

---

## 3. Business rules

| Rule | Value | Admin-adjustable |
|---|---|---|
| Slot length | 1 hour, on the hour | No |
| Max length of one booking | 4 consecutive hours, same court | Yes |
| Booking window | Up to 7 days ahead | Yes |
| Max active bookings per player | 2 | Yes |
| Reference number | Issued right away when the player reserves | — |
| Confirmation | **Admin approval required** — booking is `PENDING_APPROVAL` until the admin approves or rejects | — |
| Pending slots | Held while pending (nobody else can book them) | — |
| Unapproved bookings | Auto-expire if still pending at the booking's start time; slots released | — |
| Approval / rejection SMS | Player gets an SMS when approved (confirmation) or rejected (with reason) | — |
| New-booking alert for admin | Dashboard badge only (no SMS to the owner) | — |
| Payment | Full court rate paid at the venue (Cash / GCash / Maya), recorded by admin | — |
| Cancellation | Player contacts the owner; only admin can cancel | — |
| Cancellation SMS | None | — |
| No-show strikes | 3 strikes → online booking blocked until admin reinstates | Yes (strike limit) |
| Reminder SMS | Sent a few hours before the booking (e.g. 3 hrs) | Yes (on/off, hours) |
| Timezone | Asia/Manila (stored in UTC) | — |
| Currency | PHP, stored as integer centavos | — |

**Pricing example**
- 1 hour at ₱300 → **₱300 due at venue**
- 2 hours at ₱300 → **₱600 due at venue**

Court rate can differ by time (peak / off-peak) via pricing rules (§6).

**"Active booking"** = status `PENDING_APPROVAL` or `CONFIRMED` with a start time in the future.

Because there is no upfront payment, the **2-active-booking cap, 7-day window, reminder SMS
and no-show strikes** are the protection against no-shows.

---

## 4. Users and roles

| Role | Can do |
|---|---|
| Guest | Browse availability grid (no login) |
| Player | Reserve, view own bookings and reference numbers, contact owner |
| Admin | Everything in the admin panel (§9) |

Admins log in the same way as players (phone + SMS OTP); their account has `role = ADMIN`.

---

## 5. Authentication (phone + SMS OTP)

1. Player enters phone number → server normalizes and sends a 6-digit code via Semaphore.
2. Player enters code → server verifies → creates account if new → issues JWT.
3. First-time players enter their name once.
4. JWT stored in an **httpOnly cookie** (stays signed in).

**Phone normalization:** accept `09171234567`, `9171234567`, `+639171234567` → store as `+639XXXXXXXXX`.
Only PH mobile numbers (starting with 9, 10 digits after +63).

**Safeguards**
- Code expires after 5 minutes
- Max 5 wrong attempts per code, then it is invalidated
- Resend limited to once per 60 s per phone, plus a daily cap per phone and per IP
- Store only a hash of the code
- Data Privacy Act (RA 10173) consent checkbox + privacy notice link on the login screen

---

## 6. Data model (draft)

```
User
  id, phone (unique), name, role (PLAYER | ADMIN),
  noShowCount, isBookingBlocked, consentAt, createdAt, updatedAt

OtpCode
  id, phone, codeHash, expiresAt, attempts, createdAt

Court
  id, name, type (INDOOR | OUTDOOR), isActive, sortOrder

OperatingHours
  id, dayOfWeek (0-6), openTime ("06:00"), closeTime ("22:00"), isClosed

PricingRule
  id, courtId (null = all courts), dayOfWeek[], startTime, endTime,
  pricePerHourCentavos, label ("Peak", "Off-peak")

Block                      -- admin-blocked time (maintenance, event)
  id, courtId (null = all courts), startAt, endAt, reason, createdBy

Booking
  id, referenceNo (unique, e.g. "PB-7K3Q2"), userId, courtId,
  startAt, endAt, hours, totalCentavos,
  status (see §7),
  -- approval
  approvedAt, approvedBy, rejectedAt, rejectedBy, rejectReason,
  -- venue payment
  paidAt, paidMethod (CASH | GCASH | MAYA), paidBy,
  checkedInAt,
  -- cancellation
  cancelledAt, cancelledBy, cancelReason,
  createdAt, updatedAt

SlotLock                   -- prevents double-booking
  id, courtId, slotStart, bookingId
  UNIQUE (courtId, slotStart)

Settings                   -- single document
  maxHoursPerBooking, bookingWindowDays, maxActiveBookings,
  noShowStrikeLimit, reminderEnabled, reminderHoursBefore,
  contactPhone, messengerUrl, facilityName, address
```

### Reference number
- Format `PB-` + 5 characters, e.g. `PB-7K3Q2`.
- Uses only unambiguous characters (no `0/O`, `1/I/L`) so it's easy to read out loud or type.
- Unique index; regenerated on the rare collision.
- Issued as soon as the player reserves (while still pending approval).
- Shown on the booking screen, in My Bookings, and in the approval SMS.
- Admin looks it up at the counter (typed or scanned from the QR on the player's screen).

### Why a separate `SlotLock` collection
Each booked hour gets one `SlotLock` row with a **unique index on (courtId, slotStart)**.
A 3-hour booking creates 3 locks inside one transaction. If two players tap the same slot at
the same time, the database rejects the second one — no double-booking.
Locks are created when the booking is made (so pending bookings hold their slots).
When a booking is `REJECTED`, `EXPIRED` or `CANCELLED`, its locks are deleted and the slots
open up again, while the booking record itself is kept for history.

---

## 7. Booking statuses

```
 PENDING_APPROVAL ──┬── admin rejects (reason) ─────────► REJECTED  (slots released, SMS)
 (ref. no. issued,  │
  slots held)       ├── not approved by start time ─────► EXPIRED   (slots released)
                    │
                    └── admin approves ──► CONFIRMED (SMS) ──┬── checked in / played ──► COMPLETED
                                                             ├── didn't show up ───────► NO_SHOW   (+1 strike)
                                                             └── admin cancels ────────► CANCELLED (slots released)
```

- A background job expires pending bookings whose start time has passed (also checked on read).
- Reminder SMS is sent only for `CONFIRMED` bookings.
- Admin can also cancel a `PENDING_APPROVAL` booking (treated as a rejection).

---

## 8. Player flow

1. **Open the link** (from FB page / Messenger). Availability grid loads immediately — no login.
2. **Pick a date** (today → +7 days) and **tap consecutive open hours** on one court (max 4).
   Running total shown (amount due at venue).
3. **Tap "Reserve"** → if not signed in: phone → SMS code → name (first time only).
4. Server checks rules (window, max active, max hours, not blocked, slots still free) and
   creates the booking as `PENDING_APPROVAL`; the slots are held.
5. **Booking submitted screen:** reference number (large), status badge **"Waiting for
   approval"**, court, date, time, amount due at venue, venue address.
6. Admin approves → status `CONFIRMED` → **approval SMS** with reference number, date/time,
   court. The booking screen and My Bookings now show **"Confirmed"** plus a QR of the
   reference number.
   Admin rejects → status `REJECTED` → **rejection SMS** with the reason; slots open again.
7. **Reminder SMS** a few hours before a confirmed booking.
8. **At the venue:** player shows the reference number → staff look it up → mark paid
   (Cash / GCash / Maya) → check in.
9. **Need to cancel?** "Contact the owner" button (call / Messenger). Admin cancels in the app.

---

## 9. Admin panel

| Screen | Features |
|---|---|
| **Dashboard** | **Pending approvals count** (badge), today's bookings by court, today's collections, unpaid bookings |
| **Pending approvals** | List of `PENDING_APPROVAL` bookings, oldest / soonest first: reference no., player name + phone, player's strike count and past no-shows, court, date/time → **Approve** / **Reject (with reason)**; bulk approve |
| **Lookup** | Type or scan a reference number → booking details → mark paid / check in |
| **Bookings** | Search by reference no., phone, name; filter by date/status; mark paid, check in, mark no-show, cancel (with reason) |
| **Schedule view** | Day grid of all courts showing bookings and blocks |
| **Courts** | Add / edit / deactivate courts |
| **Hours & pricing** | Operating hours per weekday; peak / off-peak pricing rules |
| **Blocks** | Block a court or all courts for a time range (maintenance, event) |
| **Players** | Search players, see booking history and strikes, block / reinstate |
| **Settings** | Limits, reminder, contact info |

---

## 10. API endpoints (draft)

Base path: `/api`

**Auth**
| Method | Path | Notes |
|---|---|---|
| POST | `/auth/otp/request` | `{ phone }` — rate limited |
| POST | `/auth/otp/verify` | `{ phone, code, consent }` → sets cookie |
| POST | `/auth/logout` | |
| GET | `/auth/me` | current user |
| PATCH | `/auth/me` | `{ name }` |

**Public**
| Method | Path | Notes |
|---|---|---|
| GET | `/availability?date=YYYY-MM-DD` | courts × hourly slots with status + price |
| GET | `/public/info` | facility name, contact, rules |

**Player (auth required)**
| Method | Path | Notes |
|---|---|---|
| POST | `/bookings` | `{ courtId, date, startTime, hours }` → `PENDING_APPROVAL` + reference no. |
| GET | `/bookings/me` | upcoming + past |
| GET | `/bookings/:referenceNo` | own booking only |

**Admin (role ADMIN)**
| Method | Path | Notes |
|---|---|---|
| GET | `/admin/dashboard?date=` | summary |
| GET | `/admin/bookings` | filters: date, status, q |
| GET | `/admin/bookings/lookup?ref=` | reference-number lookup at the counter |
| GET | `/admin/bookings/pending` | pending approvals queue |
| POST | `/admin/bookings/:id/approve` | → `CONFIRMED`, sends SMS |
| POST | `/admin/bookings/:id/reject` | `{ reason }` → `REJECTED`, releases slots, sends SMS |
| POST | `/admin/bookings/approve-bulk` | `{ ids: [] }` |
| POST | `/admin/bookings/:id/paid` | `{ method }` |
| POST | `/admin/bookings/:id/check-in` | |
| POST | `/admin/bookings/:id/no-show` | +1 strike, auto-block at limit |
| POST | `/admin/bookings/:id/cancel` | `{ reason }` |
| CRUD | `/admin/courts` | |
| GET/PUT | `/admin/hours` | |
| CRUD | `/admin/pricing-rules` | |
| CRUD | `/admin/blocks` | |
| GET | `/admin/players` | search |
| POST | `/admin/players/:id/block` / `/unblock` | resets strikes on unblock |
| GET/PUT | `/admin/settings` | |

---

## 11. Folder structure

```
pickleball-booking/
├── PLAN.md
├── client/                         # Vue 3 app
│   ├── public/
│   ├── src/
│   │   ├── api/                    # axios instance + endpoint modules
│   │   ├── assets/
│   │   ├── components/
│   │   │   ├── booking/            # SlotGrid, DatePicker, PriceSummary, ReferenceCard
│   │   │   ├── auth/               # PhoneInput, OtpInput
│   │   │   └── ui/                 # buttons, modals, badges
│   │   ├── layouts/                # PublicLayout, AdminLayout
│   │   ├── views/
│   │   │   ├── public/             # Home (grid), Login
│   │   │   ├── player/             # BookingConfirmed, MyBookings
│   │   │   └── admin/              # Dashboard, PendingApprovals, Lookup, Bookings, Schedule,
│   │   │                           # Courts, HoursPricing, Blocks, Players, Settings
│   │   ├── stores/                 # auth, booking, settings (Pinia)
│   │   ├── router/                 # routes + auth/admin guards
│   │   ├── utils/                  # date (Asia/Manila), money (₱), phone
│   │   ├── App.vue
│   │   └── main.js
│   ├── .env.example
│   ├── index.html
│   ├── package.json
│   └── vite.config.js
│
└── server/                         # Node.js + Express API
    ├── prisma/
    │   ├── schema.prisma
    │   └── seed.js                 # admin user, courts, hours, settings
    ├── src/
    │   ├── config/                 # env, prisma client
    │   ├── modules/
    │   │   ├── auth/               # routes, controller, service (OTP, JWT)
    │   │   ├── availability/
    │   │   ├── bookings/           # create, reference number, status transitions
    │   │   ├── admin/              # admin-only actions
    │   │   ├── courts/
    │   │   └── settings/
    │   ├── jobs/                   # expirePending, sendReminders (every few minutes)
    │   ├── middleware/             # requireAuth, requireAdmin, rateLimit, errorHandler
    │   ├── services/               # sms (Semaphore)
    │   ├── utils/                  # phone, time, money, referenceNo
    │   ├── app.js
    │   └── server.js
    ├── .env.example
    └── package.json
```

---

## 12. Phases

**Phase 1 — MVP / proposal (this plan)**
- Phone + SMS OTP login
- Availability grid, multi-hour booking
- Reference number (+ QR) for every booking
- Admin approval of every booking (approve / reject with reason)
- Approval, rejection and reminder SMS
- Admin: dashboard, pending approvals, lookup, bookings, schedule, courts, hours & pricing, blocks, players, settings
- No-show strikes

**Phase 2**
- Reservation fee (e.g. ₱50, adjustable, deducted from court rate) via manual GCash / Maya QR
  + receipt upload + admin approval, with a 15-minute slot hold
- Open play (per-head sessions)
- Reports (daily / monthly collections, utilization per court)
- Recurring bookings for regulars

**Later (if needed)**
- PayMongo for automatic GCash / Maya confirmation
- Multiple branches

---

## 13. Open items (decide before / during setup)

1. **Hosting** — e.g. client on Vercel; server on Render / Railway; DB on MongoDB Atlas.
2. ~~**Prisma version**~~ — decided: Prisma 6.19 (Prisma 7 has no MongoDB support yet).
3. **Semaphore** — create account, buy credits, register a sender name early (approval takes days).
4. **Domain name** for the booking link.
