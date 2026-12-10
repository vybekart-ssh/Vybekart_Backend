# Vybekart Backend — Product Requirements Document (PRD)

> **Source of truth** for API product requirements.  
> Companions: `Architecture.md`, `Rules.md`, `phases.md`, `design.md`.  
> Clients: Android (`com.vybekart.app`), marketing site (`vybekart.co.in`).

| Field | Value |
|-------|--------|
| **Product** | Vybekart API / platform services |
| **Repo** | `Vybekart_Backend` |
| **Status** | Production (serves Play Store app) |
| **Language of product UX copy** | English |
| **Legal operator** | LIVORA RETAIL — `src/company/company-info.ts` |
| **Public API host** | `https://vybekart-backend.onrender.com` |

---

## 1. Vision

Provide a secure, India-ready **live-commerce backend**: identity, catalog, LiveKit streaming, cart/checkout (Razorpay), logistics (Delhivery), trust (ratings/replacements), notifications (FCM/SMS/email), admin ops, and public config for the Android app.

---

## 2. Targeted consumers of the API

| Consumer | Needs |
|----------|--------|
| **Android buyers** | Feed, live tokens, cart, orders, replacements, profile, follow |
| **Android sellers** | KYC profile, products, streams, fulfillment, dashboard metrics, payout preview |
| **Android admins** | Seller verification, users, packing videos, replacements, app config |
| **Ops / cron** | Daily reports, DB backup email, live reminders, storage cleanup (cart sweep is a no-op) |
| **Marketing / outreach** | Seller interest signed links, welcome/order emails, seller bulk email tools |
| **Public** | `/public/android-app`, seller-outreach interest page, health |

Landing Next.js apps generally **do not** call commerce APIs (except shared legal content conceptually); they use their own SMTP for legacy pre-reg.

---

## 3. Core capabilities (requirements)

### 3.1 Identity & access

- Register buyer / seller; login; refresh tokens (Redis-backed). **Date of birth is mandatory** on both registrations (`YYYY-MM-DD`); users created before DOB was collected keep the default set by the migration and are never forced to re-enter it (profile updates keep `birthDate` optional).  
- Phone/email OTP (`OTP_ENV=testing|production`); production SMS via Fast2SMS DLT.  
- JWT access (default **365d**) + refresh tokens (default **365d**, Redis-backed, rotated on refresh) + role guards (`BUYER`, `SELLER`, `ADMIN`); seller verified guard for sensitive seller routes. Sessions are not meant to drop users after a few days.  
- FCM device token registration.  
- Forgot/reset password via OTP.
- **OTP SMS limits per mobile number** (production SMS only, shared by signup / login / forgot-password): one every 30 s (matches the app's resend timer), max 5 per hour and 10 per day → HTTP 429 with a readable message (`OtpSmsLimiterService`). Signed-in apps send the reset OTP only to the account's own number.

### 3.2 Catalog & reference

- Categories, material types, countries/states. `GET /material-types` stays the legacy flat list. `GET /material-types/catalog` returns material composition, fabric types, and traditional Indian textiles, each A–Z with subtypes and Other last.  
- Seller product CRUD with variants JSON, GST/HSN, logistics fields, statuses. Fashion listings may store `materialComposition`, `fabricType`, `textileTradition` and their subtypes. These columns stay null on products listed before the fields existed. The legacy `material` string is kept, and new saves also write a combined display string there.

### 3.3 Live streaming

- Create/schedule/start/stop streams; attach ≤ product set used by app.  
- LiveKit rooms + viewer tokens; optional egress → storage for replay.  
- Socket.IO gateway `/streams` (chat, likes, viewer count, events).  
- Cart items **never expire** (B7); no post-live cart window. Redis cart TTL is a 90-day safety net only.  
- **Adaptive replays:** each archive can have a light HLS copy (720p / 480p / 240p) so playback follows the viewer's network; the original HD video is always kept unchanged (`Architecture.md` §7.4a).  
- Live qualification days for commission reward (Phase 2 rules).

### 3.4 Commerce

- Cart CRUD; delivery quote; checkout.  
- **Multi-seller cart (B8):** the cart holds items from any live/seller (no wipe on stream switch; each line stores its `streamId`); adding the same product+variant **increments** quantity. One address + one Razorpay payment covers the whole cart: checkout creates **one Order per seller** sharing the same Razorpay order/payment id; Delhivery fee is quoted per seller and summed; coupon discount is split pro-rata across orders.  
- Razorpay order create + verify; replacement balance payments.  
- Orders lifecycle: accept → packing video → request delivery → ship/deliver/cancel.  
- Invoices PDF (PDFKit).  
- Failed placement after capture → refund audit path (`PaymentCheckoutFailure`).  
- **Seller sales insights:** daily / weekly / monthly / custom (IST) revenue, orders, estimated payout with trends vs the previous window, chart series, per-order payout breakdown, and a downloadable Excel payout / GST audit report (`Architecture.md` §7.4). Payout figures are **estimates** from the payout calculator, not settlement records.
- **Admin insights + reports:** platform dashboard (GMV, orders, commission, seller payouts, money flow incl. actual Delhivery cost, orders by status, top sellers, pending approvals / returns / packing) for the same periods, optionally filtered to one seller partner; Excel downloads — platform overview, seller payouts (with bank details), orders register (status filter) and any single seller's payout report (`Architecture.md` §7.5).

### 3.5 Logistics

- Delhivery Express integration (production path).  
- Mock delivery only for local/dev-style paths — not a second product.  
- Legacy Borzo-named DB columns may store tracking URLs/status — do not revive Borzo as a carrier without PRD change.

### 3.6 Trust (Phase 2)

- Replacements (not money-back returns): submit window, auto-approve vs admin, seller fulfillment, emails.  
- Buyer & seller ratings + admin overrides + penalty rules.  
- Follow graph (live-oriented product rules).  
- **Archived live replay (24h VOD):** egress replay, buyer feed `archivedLives`, seller dashboard/list, share deep links, engagement preserved 48h in Redis.  
- Admin users directory APIs.

### 3.7 Communications

| Channel | Provider | Use |
|---------|----------|-----|
| Email | **Resend** (preferred on Render) or SMTP Nodemailer | Welcome, orders, support, reports, seller outreach |
| SMS | Fast2SMS DLT | OTP |
| Push | Firebase Admin | Order/live/ops notifications |

From-address roles: noreply / contact / support / seller outreach (CEO) — see Architecture env map.

### 3.8 Admin & public

- Seller approve/reject/request-changes/reregister.  
- Admin push announcements: selected users (full paged list of seller partners / buyers + search) or whole audiences, optional image, optional **live archive** — tapping the notification plays that replay in the app (`API.md` → Admin notifications).  
- Admin buyer / seller partner detail includes `user.birthDate` (`YYYY-MM-DD`); the daily 10 PM IST users CSV has a `birthDate` column.  
- App config min Android version.  
- Packing video review.  
- Seller email campaign admin UI/API.  
- Health endpoints.  
- LiveKit webhooks.

### 3.9 Company / legal

- Single source `VYBEKART_COMPANY_INFO` with optional env overrides.  
- Must stay aligned with landing `/legal` and invoices/emails.

---

## 4. Out of scope (until phases/PRD update)

- Full automated settlement/payout engine (Phase 3).  
- Money-back returns / unrestricted refunds as buyer self-serve (Phase 3 decision).  
- Stripe (dependency may exist unused — do not implement Stripe flows).  
- AWS IVS as primary live stack (legacy docs only; LiveKit is production).  
- OAuth/social login.  
- Bull/BullMQ job platform (use cron + async unless phases change).  
- Making Landing a full commerce client.

---

## 5. Business rules (authoritative highlights)

| Topic | Rule |
|-------|------|
| Live reward | 10 qualified days / rolling 30 (IST); day = ≥30 min live |
| Replacement submit | Within 3 days of `deliveredAt` (buyer-facing policy copy may say 7 days — keep copy consistent with product) |
| Auto-approve replacement | Customer rating ≥ 3; else admin |
| Seller penalty | 5 replacements / 30 days → notify + rating −2 (min 0) |
| Buyer penalty | 3 replacements / 90 days → email + rating −2 (min 0) |
| New buyer rating | Starts at 5.0 until history |
| Currency / geo | India; +91 phones; GST on sellers |

Detail tables: historical `Testing/Phase2.md` — if conflict with this PRD, **update both**.

---

## 6. Non-functional requirements

| Area | Requirement |
|------|-------------|
| Validation | Global `ValidationPipe` (whitelist, forbid non-whitelisted) |
| Security | Helmet, throttling, JWT secrets, no plaintext secrets in git going forward |
| Config | Joi `env.validation.ts`; `.env.local` / `.env` |
| Observability | Request ID middleware; structured logs; health checks |
| Deploy | Docker on Render; Prisma migrate on start |
| DB | PostgreSQL (Supabase pooler in prod) + Redis |

---

## 7. Success metrics

- Auth success + OTP deliverability (prod DLT).  
- Checkout verify → order persistence rate.  
- LiveKit session success / egress replay rate.  
- Delhivery create/track success.  
- Email delivery via Resend.  
- Zero committed production secrets; rotated credentials.

---

## 8. Document ownership

API behavior changes → update this PRD + `Architecture.md` (+ Postman when endpoints change).  
Email visual → `design.md`.  
Roadmap → `phases.md`.  
AI/engineering limits → `Rules.md`.
