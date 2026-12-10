# Vybekart Backend — Architecture

> **Source of truth** for server architecture, modules, integrations, and folder layout.  
> Older `FLOW.md` describing IVS/Stripe is **historical** — production is LiveKit + Razorpay + Delhivery + Resend.

---

## 1. System context

```mermaid
flowchart TB
  Android[VybekartAndroid] -->|REST JWT| API[NestJS API]
  Android -->|Socket.IO /streams| API
  Android -->|LiveKit media| LK[LiveKit Cloud]
  API --> LK
  API --> PG[(PostgreSQL / Supabase)]
  API --> Redis[(Redis)]
  API --> RZ[Razorpay]
  API --> DL[Delhivery]
  API --> S3[Supabase Storage]
  API --> Mail[Resend or SMTP]
  API --> SMS[Fast2SMS]
  API --> FCM[Firebase Admin]
  Cron[Nest Schedule] --> API
  Landing[Landing3D] -.->|archive links + assetlinks.json| Web[vybekart.co.in]
  API -->|seller outreach interest| Ops[Email ops]
```

**Deploy:** Render Docker web service + Redis Key Value; Supabase Postgres; LiveKit Cloud.  
**Local:** `docker-compose.yml` for Postgres 15 + Redis 7; Nest runs on host.

---

## 2. Tech stack

| Layer | Choice |
|-------|--------|
| Runtime | Node.js 22 (Docker image) |
| Framework | NestJS 11 + Express |
| Language | TypeScript 5.7 |
| ORM | Prisma 5.22 |
| DB | PostgreSQL (`DATABASE_URL`, `DIRECT_URL` for migrations) |
| Cache / OTP / refresh | Redis (`ioredis`) |
| Auth | Passport JWT + bcrypt + Redis refresh + OTP |
| Realtime | Socket.IO (`StreamsGateway`, namespace `streams`) |
| Live | LiveKit server SDK; optional legacy IVS flag off |
| Payments | Razorpay |
| Logistics | Delhivery Express API |
| Email | Resend HTTP API **or** Nodemailer SMTP |
| SMS | Fast2SMS DLT |
| Push | Firebase Admin |
| Storage | Local `uploads/` + Supabase Storage (public URLs) |
| PDF | PDFKit + DejaVu fonts |
| Excel | `exceljs` (seller payout / GST audit workbook `GET sellers/insights/report`; admin reports `GET admin/insights/report`) |
| Images | sharp |
| Validation | class-validator / class-transformer; Joi env |
| Security | helmet, throttler, CORS |
| Jobs | `@nestjs/schedule` cron (no BullMQ) |
| Health | `@nestjs/terminus` |

---

## 3. Repository structure

```
Vybekart_Backend/
├── src/
│   ├── main.ts                 # bootstrap, pipes, helmet, CORS, uploads
│   ├── app.module.ts
│   ├── env.validation.ts
│   ├── admin/
│   ├── app-config/
│   ├── auth/
│   ├── buyers/
│   ├── categories/
│   ├── common/                 # request-id, dto, resend-fetch, public-base-url
│   ├── company/                # legal entity constants
│   ├── countries/
│   ├── delhivery/
│   ├── health/
│   ├── invoices/
│   ├── livekit/
│   ├── mail/ + templates/
│   ├── material-types/
│   ├── media/
│   ├── notifications/
│   ├── orders/
│   ├── payments/
│   ├── pricing/                # seller-payout-calculator (library)
│   ├── prisma/
│   ├── products/
│   ├── ratings/
│   ├── redis/
│   ├── replacements/
│   ├── reports/
│   ├── seller-emails/
│   ├── seller-outreach/
│   ├── sellers/
│   ├── storage/
│   ├── streams/                # REST + gateway
│   ├── support/
│   ├── users/
│   └── webhooks/               # LiveKit
├── prisma/schema.prisma + migrations/
├── scripts/                    # render-migrate, email demos, audits
├── Testing/                    # Phase2 specs, runbooks
├── postman/
├── Dockerfile, docker-compose.yml, render.yaml
├── PRD.md, Architecture.md, Rules.md, phases.md, design.md
├── API.md, README.md, TESTING.md   # supplementary; root five win on conflict
```

---

## 4. Module responsibilities (summary)

| Module | Responsibility |
|--------|----------------|
| `auth` | Login, register, OTP, refresh, FCM token |
| `buyers` | Profile, feed (incl. `archivedLives`), addresses, follow, referrals, help |
| `sellers` | Profile, dashboard (+ `archivedLiveSessions`), `GET archived-lives`, sales insights + Excel report (`sellers/insights/*`, §7.4), bank/store/pickup, media, resubmit |
| `products` | Seller listings CRUD, including optional fabric fields (`materialComposition`, `fabricType`, `textileTradition` and subtypes) |
| `material-types` | Legacy flat material list plus `GET /material-types/catalog` |
| `orders` | Cart, quote, checkout orchestration, buyer/seller order APIs, fulfillment |
| `payments` | Razorpay create/verify + replacement balance |
| `streams` | REST lifecycle + Socket.IO + LiveKit integration surface |
| `livekit` | Room/token/egress helpers |
| `replacements` | Buyer/seller/admin replacement pipeline |
| `ratings` | Buyer↔seller ratings + admin override |
| `admin` | KYC, users, packing videos, config hooks |
| `delhivery` | Shipment create/track/status |
| `mail` | Transport + templates + order notification orchestration |
| `notifications` | FCM + SMS + reminders |
| `storage` / `media` | Uploads, Supabase, cleanup |
| `invoices` | Tax PDF |
| `support` | FAQs, tickets, concerns |
| `reports` | CSV users + DB backup email |
| `seller-emails` / `seller-outreach` | Growth email + signed interest |
| `company` | Legal identity |
| `app-config` | Public Android min version |
| `health` | Liveness / DB |

Empty/legacy: `borzo/` — do not extend.

---

## 5. Auth architecture

```
Client → POST /auth/login|otp|register
       ← access JWT + refresh token id
Client → Authorization: Bearer <access>
Refresh → Redis key refresh:{tokenId}
OTP → Redis otp:{identifier} TTL
Guards → JwtAuthGuard → RolesGuard → SellerVerifiedGuard / BuyerAccessGuard
```

No cookie sessions; no OAuth.

---

## 6. Data architecture

- Prisma models: User (roles array), Buyer, Seller, Product, Stream*, Order*, PaymentCheckoutFailure, Replacement*, ratings, follow, notifications, FAQ/support, AppConfig (min Android version + product GST slab rules), etc.  
- Enums for roles, verification, order/replacement statuses, stream replay, etc.  
- Migrations under `prisma/migrations/` — deploy via `scripts/render-migrate.sh` on Render start.

---

## 7. Realtime architecture

- HTTP creates stream + LiveKit room.  
- Clients connect Socket.IO to `/streams` with join/chat/like/viewer events.  
- Egress webhook `POST /webhooks/livekit` finalizes replay media in storage.

### 7.1 Archived live replay

| Constant | Value | Meaning |
|----------|-------|---------|
| `ARCHIVE_AVAILABILITY_HOURS` | 24 | Buyers may watch/share/archive-shop within this window after `endedAt` |
| `STREAM_ENGAGEMENT_TTL_SECONDS` | 48h | Redis likes/comments survive stream stop for archive replay |

**Lifecycle:**

1. Seller stops stream → egress uploads replay → `replayStatus` becomes `READY`.  
2. `GET /streams/:id/archive` returns replay URL + products + engagement.  
3. `GET /streams/:id/live-state` polls views/likes/comments during archive playback.  
4. `POST /streams/:id/comments|like|follow` remain enabled during archive (buyer rules + owner override).  
5. On stream **delete**, ephemeral Redis keys are cleared.  
6. `GET /buyers/feed` exposes public `archivedLives`; `GET /sellers/dashboard` and `GET /sellers/archived-lives` expose **seller-owned** archives only.

**Share URL (client):** `https://www.vybekart.co.in/archive/{streamId}` → Android App Links via `/.well-known/assetlinks.json` on landing site.

### 7.2 Seller-phone HD copy (device recording)

Egress records the degraded WebRTC stream, so the Android seller app also saves a 720p copy on the phone and uploads it after the live (`StreamDeviceRecordingService`, `streams/:id/device-recording/*`).

1. App reports `RECORDING` / `PENDING_UPLOAD` / `FAILED` (`Stream.deviceRecordingStatus`; `READY` is never downgraded).  
2. `upload-session` → Supabase **signed TUS** token for `vybekart-replays/device/{streamId}.mp4` in `LIVEKIT_RECORDING_S3_BUCKET` (or public bucket); app uploads directly (6 MB chunks, 2 h token, resumable). Size cap `DEVICE_RECORDING_MAX_BYTES` (default 10 GB).  
3. `complete` → HEAD-verifies object + size → `replayUrl` = device copy, `replayStatus READY`, `replaySource DEVICE`.  
4. **Egress stays the fallback:** `Stream.replaySource` (`EGRESS` / `DEVICE` / `ADMIN`); stop-stream finalize and the egress webhook never overwrite a `DEVICE` replay.  
5. Ops: Supabase bucket + project **global file-size limit** must allow multi-GB uploads.

### 7.2a Packing videos (permanent)

`PackingVideoStorageService` stores order (`packing/<orderId>.mp4`) and replacement (`packing/replacements/repl_<id>.mp4`) packing videos **only** in the Supabase public bucket. It retries up to 3 times and HEAD-verifies the stored size. It never writes to the Render disk (wiped on every deploy — the old silent fallback is why videos “disappeared”). On failure the request fails and the order stays `PAID`, so the seller retries: `413` when the Storage size limit rejects the file, `503` otherwise. No job ever deletes `packing/*` objects. Ops: keep the bucket / project per-file limit ≥ 50 MB (the app records ≈ 42 MB max). Legacy `/uploads/packing/*` URLs still redirect to Storage when the object exists.

### 7.3 Buyer reels feed + seller channel

The Android buyer app shows lives and replays in a vertical swipe feed and **pre-connects / pre-buffers** the next and previous videos in the background.

1. Background loads call `GET /streams/:id/viewer-token?prefetch=1` and `GET /streams/:id/archive?prefetch=1` — same responses, but **no `viewCount` increment**.  
2. When the video is actually on screen the app calls `POST /streams/:id/views` once; it reuses the existing Redis dedupe keys (live: identity, 10 min; replay: buyer, 1 h), so a view is never double-counted with a non-prefetch call.  
3. `GET /buyers/sellers/:sellerId/channel` (`BuyersService.getSellerChannel`) returns one verified seller's header + follow flag + live streams + non-expired `READY` public replays for the channel page; the channel reels swipe only through these.

---

### 7.4 Seller sales insights + payout report

Code: `src/sellers/insights/` (`SellerInsightsService`, `SellerPayoutReportService`, `insights-range.util.ts`, `order-payout.util.ts`). Routes in `API.md` (`GET sellers/insights`, `/insights/revenue`, `/insights/report`).

1. **Windows (IST):** `daily` = today, `weekly` = last 7 days incl. today, `monthly` = 1st → today, `custom` = inclusive `from`/`to` (≤ 366 days, not future). Each is compared with the equal-length window just before it. Buckets: 3-hour (1 day), day (≤ 62), week (≤ 182), month.
2. **Counted orders:** `PAID`, `PACKED`, `SHIPPED`, `DELIVERED` containing the seller's products. Revenue = seller item subtotal (GST-inclusive price × qty).
3. **Per-order payout** reuses `pricing/seller-payout-calculator.ts` (same maths as the add-product estimate) with the order's real context: product GST % when the seller has a GSTIN, a flat ₹75 + 18% GST logistics deduction on every order (whoever pays delivery), and the seller's current commission-waiver status. Coupons are Vybekart-funded. The real Delhivery charge and the buyer's delivery fee are never exposed in seller insights, the payout sheet or the Excel report. Net = item sales − sum of rounded deductions, so API totals, per-order rows and Excel columns reconcile exactly.
4. **Excel:** `exceljs` workbook (Summary, Orders, Line items, Daily summary), INR formats, IST timestamps, `SUBTOTAL` totals rows; streamed as an attachment (`Cache-Control: no-store`). Shared styling / sheet helpers live in `src/sellers/insights/excel-kit.ts` (used by seller and admin reports).
5. `GET orders/seller` accepts `from`/`to` (inclusive IST days) so the Android Orders page lists exactly the insights window.

### 7.4a Adaptive replays (HLS)

Code: `src/streams/stream-hls.service.ts` (+ `dto/stream-hls.dto.ts`), routes in `API.md` → Adaptive replays. `Stream.hlsUrl / hlsStatus / hlsSource / hlsError / hlsUpdatedAt` (migration `20261102010000_stream_hls`).

1. **Original is untouched.** `replayUrl` (device HD / egress / admin upload) never changes; the adaptive copy is extra files under `vybekart-replays/hls/<streamId>/`.
2. **Who makes it:** the seller's phone after its HD upload (`hlsSource = DEVICE`), otherwise the admin PC tool `npm run hls:process` (`scripts/hls/`, FFmpeg on the admin's PC, uploads through signed slots — no Supabase key on the PC, `hlsSource = ADMIN_TOOL`). No paid Render worker.
3. **Format:** per quality one fragmented MP4 (`v720` = original frames re-packed, `v480`, `v240`) + byte-range media playlist + `master.m3u8` (light variant first). Uploads use the same signed TUS flow as the device HD recording.
4. **Playback:** `GET streams/:id/archive` adds `hlsUrl` only when READY; Android ExoPlayer (HLS module) adapts per network and falls back to the MP4 on error. Old app builds ignore `hlsUrl`.

### 7.5 Admin insights + reports

Code: `src/admin/insights/` (`AdminInsightsService`, `AdminReportService`), DTOs in `src/admin/dto/admin-insights-query.dto.ts`. Routes `GET admin/insights` and `GET admin/insights/report` (`API.md` → Admin insights), admin-only via the `AdminController` guards.

1. Same IST windows and counted statuses as §7.4; optional `sellerId` scopes everything to one seller.
2. Every order is split per seller and run through the same `computeOrderPayout` as seller insights, so admin payout figures always match what each seller sees.
3. Admin-only figures (never sent to sellers): buyer delivery charge, total paid by buyer, actual Delhivery charge (`Order.deliveryFee`), `logisticsNet` (seller logistics + buyer delivery − Delhivery) and estimated `platformContribution` (commission − GST on commission + logisticsNet − coupons).
4. Reports: `overview`, `sellers` (incl. bank details — confidential), `orders` (optional `status` filter) and `seller` (reuses `SellerPayoutReportService.buildFromDataset` with `SellerInsightsService.collectForSeller`, so it is identical to the seller's own download).

## 8. Email architecture

1. Prefer `RESEND_API_KEY` → `https://api.resend.com/emails`.  
2. Else Nodemailer SMTP (`MAIL_*`). Render free tier often blocks SMTP → **Resend in production**.  
3. Shared HTML shell: `mail/templates/vybekart-email-layout.ts` (`VYBE_THEME`).  
4. Feature templates: welcome, order, seller outreach, etc.  
5. Branding URLs from env (`ALPHA_WEBSITE_URL`, logo URLs, support emails).

---

## 9. Environment & config map (groups)

| Group | Examples |
|-------|----------|
| Core | `DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET`, `JWT_REFRESH_SECRET`, `REDIS_URL` |
| Live | `LIVEKIT_*`, recording/S3-compatible egress settings |
| Storage | Supabase URL + service role + bucket |
| Mail | `RESEND_API_KEY`, `MAIL_*`, `NOREPLY_EMAIL`, `CONTACT_EMAIL`, `SUPPORT_EMAIL` |
| SMS | Fast2SMS + DLT template IDs; `OTP_ENV` |
| Push | `FIREBASE_SERVICE_ACCOUNT_JSON` |
| Pay | Razorpay key/secret |
| Logistics | Delhivery token/env |
| Brand/legal | `VYBEKART_*`, `ALPHA_*`, `APP_DOWNLOAD_URL` |
| Outreach | Seller outreach HMAC secrets / from addresses |
| Support contact | `SUPPORT_ACCOUNT_MANAGER_NAME`, `SUPPORT_ACCOUNT_MANAGER_PHONE`, `SUPPORT_ACCOUNT_MANAGER_EMAIL`. The phone is served by `GET /support/contact` and in the order-help `support.phone`; if unset or blank it falls back to `DEFAULT_SUPPORT_PHONE` in `src/support/support.constants.ts` |

Validation: `src/env.validation.ts` (Joi). Never commit real secrets; rotate anything that was ever pasted into README/render samples.

---

## 10. Error & cross-cutting patterns

- Throw Nest HTTP exceptions; default JSON `{ statusCode, message, error }`.  
- Global ValidationPipe + ThrottlerGuard.  
- Request ID middleware on all routes.  
- No custom global filter required unless introducing a standard error envelope — document if added.

---

## 11. Deployment flow

1. Docker multi-stage build → `nest build` + assets.  
2. Start: migrate deploy → `node dist/...`.  
3. `render.yaml` defines service + Redis; secrets via Render dashboard.  
4. No GitHub Actions CI in-repo today — optional Phase 4.

---

## 12. Doc precedence

Root five docs **win** over `FLOW.md` / partial `API.md`. Keep `API.md` and Postman updated when adding endpoints; link from PRs.
