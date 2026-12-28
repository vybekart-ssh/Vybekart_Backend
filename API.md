# VybeKart Backend API Reference

Base URL: `http://localhost:3000` (or your deployed URL)

All POST/PATCH requests must use `Content-Type: application/json`.

Protected endpoints require a Bearer token: `Authorization: Bearer <access_token>`.

---

## Table of Contents

1. [Auth](#auth)
2. [Users](#users)
3. [Products](#products)
4. [Streams](#streams)
5. [Orders](#orders)
6. [Categories](#categories)
7. [Buyers](#buyers)
8. [Sellers](#sellers)
9. [Admin insights](#admin-insights)
10. [Admin notifications](#admin-notifications) · [Adaptive replays (HLS)](#adaptive-replays-hls)
11. [Public app config](#public-app-config)
12. [Health](#health)
13. [Pagination](#pagination)
14. [WebSocket](#websocket-streams)
15. [Errors](#error-responses)

---

## Auth

All auth endpoints are public (no Bearer token required).

### POST `/auth/login`

Login with email and password.

**Request body:**
```json
{
  "email": "user@example.com",
  "password": "password123"
}
```

**Response:**
```json
{
  "access_token": "eyJhbGciOiJIUzI1NiIs...",
  "refresh_token": "eyJhbGciOiJIUzI1NiIs...",
  "user": {
    "id": "uuid",
    "email": "user@example.com",
    "name": "John Doe",
    "roles": ["BUYER"],
    "sellerProfileId": null,
    "buyerProfileId": "uuid"
  }
}
```

**Example:**
```bash
curl -X POST http://localhost:3000/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"user@example.com","password":"password123"}'
```

---

### POST `/auth/refresh`

Refresh access token using a refresh token.

**Request body:**
```json
{
  "refresh_token": "eyJhbGciOiJIUzI1NiIs..."
}
```

**Example:**
```bash
curl -X POST http://localhost:3000/auth/refresh \
  -H "Content-Type: application/json" \
  -d '{"refresh_token":"YOUR_REFRESH_TOKEN"}'
```

---

### POST `/auth/otp/send`

Send OTP to email or phone. At least one of `email` or `phone` is required.

**SMS limits (production, per phone number; shared with `POST /auth/forgot-password`):** one OTP every 30 s, max 5 per hour, 10 per day. Over the limit → `429` with `message` such as `"Please wait 20 seconds before requesting another OTP."` or `"Too many OTP requests for this number. Please try again in an hour."`. `forgot-password` only sends to numbers that have an account.

**Request body:**
```json
{ "email": "user@example.com" }
```
or
```json
{ "phone": "+919876543210" }
```

**Response:** `{ "message": "OTP sent successfully" }`

**Note:** Phone must be E.164 format (e.g. `+919876543210`).

---

### POST `/auth/otp/verify`

Verify OTP. Returns tokens if existing user, or `{ isNewUser: true }` if new.

**Request body:**
```json
{ "email": "user@example.com", "code": "123456" }
```
or
```json
{ "phone": "+919876543210", "code": "123456" }
```

**Response (existing user):** `access_token`, `refresh_token`, `user`

**Response (new user):** `{ "isNewUser": true, "email"?: string, "phone"?: string }`

---

### POST `/auth/register/buyer`

Register a new buyer.

**Request body:**
```json
{
  "email": "buyer@example.com",
  "password": "password123",
  "firstName": "Jane",
  "lastName": "Doe",
  "gender": "FEMALE",
  "birthDate": "1998-03-12",
  "phone": "+919876543210"
}
```

| Field      | Type   | Required | Notes        |
|------------|--------|----------|--------------|
| email      | string | Yes      | Valid email  |
| password   | string | Yes      | Min 6 chars  |
| firstName  | string | Yes      |              |
| middleName | string | No       |              |
| lastName   | string | Yes      |              |
| gender     | string | Yes      | `MALE` \| `FEMALE` \| `OTHER` \| `PREFER_NOT_TO_SAY` |
| birthDate  | string | **Yes**  | `YYYY-MM-DD`, not in the future, year ≥ 1900. Missing → 400 `Date of birth is required` |
| name       | string | No       | Legacy display name (built from first/middle/last when omitted) |
| phone      | string | Yes      | E.164 format |

---

### POST `/auth/register/seller`

Register a new seller.

**Request body:**
```json
{
  "email": "seller@example.com",
  "password": "password123",
  "firstName": "John",
  "lastName": "Seller",
  "gender": "MALE",
  "birthDate": "1990-07-21",
  "phone": "+919876543210",
  "businessName": "My Store",
  "description": "Selling great products",
  "gstNumber": "29AABCT1332L1ZV",
  "categoryIds": ["uuid-1", "uuid-2"],
  "pickupAddress": {
    "line1": "123 Main St",
    "line2": "Block A",
    "city": "Mumbai",
    "state": "Maharashtra",
    "zip": "400001"
  },
  "bankAccount": "1234567890",
  "ifscCode": "HDFC0001234"
}
```

| Field        | Type   | Required | Notes                      |
|--------------|--------|----------|----------------------------|
| email        | string | Yes      | Valid email                |
| password     | string | Yes      | Min 6 chars                |
| firstName    | string | Yes      |                            |
| middleName   | string | No       |                            |
| lastName     | string | Yes      |                            |
| gender       | string | Yes      | `MALE` \| `FEMALE` \| `OTHER` \| `PREFER_NOT_TO_SAY` |
| birthDate    | string | **Yes**  | `YYYY-MM-DD` (same rules as buyer) |
| name         | string | No       | Legacy display name        |
| businessName | string | Yes      |                            |
| phone        | string | Yes      | E.164 format               |
| description  | string | No       |                            |
| gstNumber    | string | No       |                            |
| categoryIds  | string[]| No       | UUIDs of categories        |
| pickupAddress| object | No       | line1, line2?, city, state, zip (6 digits) |
| bankAccount  | string | No       | 9–18 digits                |
| ifscCode     | string | No       | 11 chars (e.g. HDFC0001234)|

---

## Users

### GET `/users`

List all users (paginated). Public.

**Query params:** `page` (default 1), `limit` (default 20, max 100)

**Example:**
```bash
curl "http://localhost:3000/users?page=1&limit=20"
```

---

## Products

### POST `/products/generate-description`

Write a product description from the seller's step 1 fields and, when present, the main product photo. **Auth:** Seller only.

The backend calls Gemini. If the key is missing, the daily seller limit is reached, or every Gemini model is out of quota, the API returns **503** with:

`Cannot generate a description at the moment. Please type your own description.`

**Request body:**
```json
{
  "name": "Banarasi silk saree",
  "categoryName": "Sarees",
  "materialComposition": "Silk",
  "fabricType": "Banarasi",
  "textileTradition": "Banarasi",
  "suitableForOccasion": "Yes",
  "imageBase64": "<jpeg base64 of the main photo, optional>",
  "imageMimeType": "image/jpeg"
}
```

**Response:**
```json
{
  "description": "This Banarasi silk saree ..."
}
```

---

### POST `/products`

Create a product. **Auth:** Seller only.

**Request body:**
```json
{
  "name": "Cool T-Shirt",
  "description": "Comfortable cotton tee",
  "price": 999.99,
  "stock": 50,
  "images": ["https://example.com/img1.jpg"],
  "videoUrl": "https://example.com/video.mp4",
  "categoryId": "uuid"
}
```

| Field       | Type    | Required | Notes          |
|-------------|---------|----------|----------------|
| name        | string  | Yes      |                |
| description | string  | No       |                |
| price       | number  | Yes      | ≥ 0            |
| stock       | number  | No       | ≥ 0, default 0 |
| images      | string[]| No       | URLs           |
| videoUrl    | string  | No       | Valid URL      |
| categoryId  | string  | No       | UUID           |

**Example:**
```bash
curl -X POST http://localhost:3000/products \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -d '{"name":"T-Shirt","price":999,"stock":50}'
```

---

### GET `/products`

List all products. Public. **Query params:** `page`, `limit`

---

### GET `/products/my-listings`

List products owned by the authenticated seller. **Auth:** Seller only. **Query params:** `page`, `limit`

---

### GET `/products/:id`

Get a product by ID. Public.

---

### PATCH `/products/:id`

Update a product. **Auth:** Seller (owner only). **Request body:** Same fields as create (all optional, partial update)

---

### DELETE `/products/:id`

Delete a product. **Auth:** Seller (owner only).

---

## Streams

### POST `/streams`

Create a live stream. **Auth:** Seller only.

Returns stream with `token`, `livekitUrl`, `livekitRoomName` for connecting to LiveKit.

**Request body:**
```json
{
  "title": "My Live Sale",
  "description": "Exciting deals today!"
}
```

**Example:**
```bash
curl -X POST http://localhost:3000/streams \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -d '{"title":"Live Sale","description":"Deals!"}'
```

---

### GET `/streams/active`

List active (live) streams. Public. **Query params:** `page`, `limit`

---

### GET `/streams/:id`

Get a stream by ID. Public.

---

### POST `/streams/:id/token`

Get a LiveKit join token. **Auth:** Required (buyer or seller).

- **Seller (owner):** receives publisher token (can publish video)
- **Others:** receive subscriber token (can only watch)

**Request body:**
```json
{
  "identity": "user-display-name",
  "metadata": "optional-metadata"
}
```

**Response:**
```json
{
  "token": "eyJhbGciOiJIUzI1NiIs...",
  "livekitUrl": "https://your-project.livekit.cloud",
  "roomName": "stream-uuid"
}
```

**Example:**
```bash
curl -X POST http://localhost:3000/streams/STREAM_ID/token \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -d '{"identity":"viewer-123"}'
```

---

### PATCH `/streams/:id`

Update a stream. **Auth:** Seller (owner only). **Request body:** `{ "title"?: string, "description"?: string }`

---

### PATCH `/streams/:id/stop`

Stop a stream. **Auth:** Seller (owner only).

Stops LiveKit egress, sets `endedAt`, begins replay processing. **Likes/comments Redis keys are retained** for archive replay (48h TTL); they are cleared on stream delete only. If a seller-phone HD copy is already the replay (`replaySource: DEVICE`), the egress result does not replace it.

---

### POST `/streams/:id/device-recording/upload-session`

Seller-phone HD copy: get a signed resumable (TUS) upload to Supabase Storage. **Auth:** Seller (owner only).

**Body:** `{ "sizeBytes": number (int ≥ 1), "durationSec"?: number }`

**Response:** `{ "alreadyUploaded": false, "endpoint": "https://<ref>.storage.supabase.co/storage/v1/upload/resumable/sign", "signature": "<token>", "bucket", "objectName": "vybekart-replays/device/<streamId>.mp4", "contentType": "video/mp4", "chunkSizeBytes": 6291456, "expiresInSeconds": 7200 }` — or `{ "alreadyUploaded": true, ... }` when the device copy is already `READY`.

Client sends every TUS request with headers `x-signature: <signature>`, `Tus-Resumable: 1.0.0`; create with `x-upsert: true` and `Upload-Metadata` (`bucketName`, `objectName`, `contentType`). **Errors:** 400 too large (`DEVICE_RECORDING_MAX_BYTES`, default 10 GB), 403 not owner, 404 stream gone, 502/503 storage unavailable.

---

### POST `/streams/:id/device-recording/complete`

Confirms the upload. **Auth:** Seller (owner only). **Body:** `{ "sizeBytes": number, "durationSec"?: number }`

Verifies the object exists with the same size, then sets `replayUrl` (device copy), `replayStatus: READY`, `replaySource: DEVICE`, `deviceRecordingStatus: READY`. **400** when the object is missing / size differs (client re-uploads).

---

### POST `/streams/:id/device-recording/status`

App-side progress for ops/admin. **Auth:** Seller (owner only). **Body:** `{ "status": "RECORDING" | "PENDING_UPLOAD" | "FAILED", "error"?: string (≤ 500) }`. Never downgrades a `READY` device copy.

---

### GET `/streams/:id/live-state`

Single round-trip for live or **archive** UI: engagement summary, view count, comments tail, `archiveAvailable` flag. **Auth:** Required (buyer or seller).

Works for ended streams within the archive window (and for stream owner after public expiry).

---

### GET `/streams/:id/archive`

Validate and return metadata for watching an **archived live replay**. **Auth:** Required (buyer or seller).

| Rule | Detail |
|------|--------|
| Archive window | **24 hours** after `endedAt` for buyers (`ARCHIVE_AVAILABILITY_HOURS`) |
| Owner override | Seller (stream owner) may replay after public expiry |
| Replay | Requires `replayStatus: READY` and `replayUrl` for buyers; owner may see processing state |
| Engagement | Likes/comments/follow remain in Redis for **48h** after stream end |

**Response (abbreviated):**
```json
{
  "streamId": "uuid",
  "title": "Festive Kurtis Live",
  "thumbnailUrl": "https://…",
  "replayUrl": "https://…/replay.mp4",
  "replayStatus": "READY",
  "viewCount": 248,
  "engagement": { "likes": 42, "comments": 12 },
  "products": [ … ],
  "expired": false,
  "archiveExpiresAt": "2026-09-03T12:00:00.000Z"
}
```

**Query:** `prefetch=1` (or `true`) — app is buffering this replay in the background (buyer reels); **no view is counted**. Count it later with `POST /streams/:id/views`.

---

### GET `/streams/:id/viewer-token`

LiveKit subscriber token for a live stream (alias `GET /streams/viewer-token/:id`). **Auth:** none. **Query:** `identity` (LiveKit identity, e.g. `buyer-<uuid>`), `prefetch=1` (or `true`) — background pre-connect for the buyer reels feed, **no view is counted**. Without `prefetch` the first token per identity per 10 min increments `viewCount` (unchanged behavior).

**Response:** `{ "token": "…", "wsUrl": "wss://…", "roomName": "…" }`. `400` if the stream is not live.

---

### POST `/streams/:id/views`

Counts one view when a preloaded reel becomes visible. **Auth:** Required. **Body:** `{ "identity"?: string (≤ 160) }` — send the same LiveKit identity used for `viewer-token` for live streams.

| Stream state | Dedupe key (same as existing counters) |
|--------------|----------------------------------------|
| Live | `stream:viewer:join:{id}:{identity}` for 10 min (falls back to `viewer-{userId}`) |
| Ended (replay) | `stream:archive:view:{id}:{userId}` for 1 h |
| Owner | never counted |

**Response:** `{ "counted": true | false }`. `404` if the stream does not exist.

---

### POST `/streams/:id/comments`

Add a comment. **Auth:** Required. Allowed during **live and archive** (within availability rules). Seller replies include `isSeller: true`.

---

### POST `/streams/:id/like`

Toggle like. **Auth:** Required. Allowed during live and archive.

---

### POST `/streams/:id/follow`

Follow seller from stream. **Auth:** Buyer. Allowed during live and archive.

---

### DELETE `/streams/:id`

Delete a stream. **Auth:** Seller (owner only).

---

## Orders

### POST `/orders`

Create an order. **Auth:** Buyer only.

**Request body:**
```json
{
  "items": [
    { "productId": "uuid", "quantity": 2 },
    { "productId": "uuid-2", "quantity": 1 }
  ],
  "shippingAddress": "123 Main St, Mumbai 400001"
}
```

| Field           | Type   | Required | Notes                    |
|-----------------|--------|----------|--------------------------|
| items           | array  | Yes      | At least one item        |
| items[].productId| string| Yes      | UUID                     |
| items[].quantity| number| Yes      | ≥ 1                      |
| shippingAddress | string | No       |                          |

---

### GET `/orders`

List orders for the authenticated buyer. **Auth:** Buyer only. **Query params:** `page`, `limit`

---

### GET `/orders/seller`

List orders containing the seller’s products. **Auth:** Seller only. **Query params:** `page`, `limit` (max 100), `status`, `date` (`today` or a single IST day `YYYY-MM-DD`), or an inclusive IST range `from` + `to` (`YYYY-MM-DD`; `400` if `from` > `to`). `date` wins when both are sent.

---

### GET `/orders/:id`

Get order details. **Auth:** Buyer or seller (must be related to the order).

---

### POST `/orders/:id/packing-video`

Upload the packing video for a paid live-stream order (also `POST /replacements/:id/packing-video` for replacements). **Auth:** verified seller. **Body:** multipart `video` (≤ 120 MB request limit). On success the order becomes `PACKED` and `packingVideoUrl` points to permanent Supabase Storage.

| Error | Meaning |
|-------|---------|
| `413` | Storage rejected the file size — record a shorter video |
| `503` | Storage unavailable after 3 attempts — order unchanged, retry |

---

### PATCH `/orders/:id/ship`

Mark order as shipped. **Auth:** Seller only. Order must be PAID.

**Request body:**
```json
{
  "trackingId": "TRK123456789",
  "carrierName": "Bluedart"
}
```

---

### PATCH `/orders/:id/deliver`

Mark order as delivered. **Auth:** Seller only. Order must be SHIPPED.

---

### PATCH `/orders/:id/cancel`

Cancel an order. **Auth:** Buyer only. Order must be PENDING or PAID.

---

### PATCH `/orders/:id/return`

Request return on a delivered order. **Auth:** Buyer only. Order must be DELIVERED.

---

## Categories

### GET `/categories`

List all categories. Public.

---

### GET `/categories/:id`

Get a category by ID. Public.

---

## Buyers

### GET `/buyers/profile`

Get the authenticated buyer’s profile. **Auth:** Buyer only.

**Example:**
```bash
curl http://localhost:3000/buyers/profile \
  -H "Authorization: Bearer YOUR_TOKEN"
```

---

### DELETE `/buyers/account`

Permanently delete the signed-in buyer account. **Auth:** required.

The login is deactivated. Phone, email, name, gender, photo, addresses, and push tokens are removed, and the birthdate is replaced with `1900-01-01`. The name on comments and bids becomes "Deleted user", and Creator Program application contact details are blanked. Order history stays. The same phone or email can register again. A deleted account cannot sign in.

Admin accounts are refused.

**Response:**
```json
{ "success": true }
```

**Example:**
```bash
curl -X DELETE http://localhost:3000/buyers/account \
  -H "Authorization: Bearer YOUR_TOKEN"
```

---

### GET `/buyers/blocks`

Stores the signed-in buyer blocked. **Auth:** Buyer.

**Response:**
```json
{ "items": [{ "sellerId": "uuid", "businessName": "…", "logoUrl": "…", "blockedAt": "…" }] }
```

---

### POST `/buyers/blocks/:sellerId`

Block a verified store. The store is also unfollowed. Their lives, replays, store page, and products stay out of this buyer's feed, following, and discover lists. **Auth:** Buyer. `404` if the store is missing or not verified.

**Response:**
```json
{ "blocked": true, "sellerId": "uuid" }
```

---

### DELETE `/buyers/blocks/:sellerId`

Unblock a store. **Auth:** Buyer.

**Response:**
```json
{ "blocked": false, "sellerId": "uuid" }
```

---

### GET `/buyers/sellers/:sellerId/channel`

Seller channel page for buyers (one store's lives and replays; the app's reels feed in channel mode swipes only through these). **Auth:** Buyer. `404` if the seller does not exist, is not `VERIFIED`, or the buyer blocked the store.

**Response:**
```json
{
  "seller": {
    "id": "uuid", "businessName": "…", "description": "…", "logoUrl": "…", "bannerUrl": "…",
    "sellerId": "uuid", "overall": 4.6, "quality": 4.5, "originality": 4.7, "valueForMoney": 4.4,
    "replacementPercent": 2
  },
  "following": true,
  "liveStreams": [
    { "id": "uuid", "title": "…", "viewCount": 120, "isLive": true, "thumbnailUrl": "…",
      "startedAt": "…", "categoryId": "…",
      "seller": { "id": "uuid", "businessName": "…", "logoUrl": "…" },
      "streamProducts": [ { "product": { … } } ] }
  ],
  "archivedLives": [
    { "id": "uuid", "title": "…", "thumbnailUrl": "…", "endedAt": "…", "replayUrl": "…",
      "replayDurationSec": 1800, "viewCount": 248,
      "seller": { "id": "uuid", "businessName": "…", "logoUrl": "…" } }
  ]
}
```

- `liveStreams`: same rules as `GET /streams/active` (live, broadcasting, not ended), newest first, max 20.
- `archivedLives`: same rules as the buyer feed (public, `READY` replay, within the archive window), newest first, max 50.

---

## Sellers

### GET `/sellers/profile`

Get the authenticated seller’s profile. **Auth:** Seller only.

---

### PATCH `/sellers/profile`

Update seller profile. **Auth:** Seller only.

**Request body:**
```json
{
  "description": "Updated store description",
  "bankAccount": "1234567890",
  "ifscCode": "HDFC0001234",
  "logoUrl": "https://example.com/logo.png",
  "bannerUrl": "https://example.com/banner.png"
}
```

---

### GET `/sellers/dashboard`

Get seller dashboard stats. **Auth:** Seller only.

**Response (abbreviated):**
```json
{
  "todayRevenue": 1421,
  "todayOrders": 15,
  "followers": 1204,
  "revenueLast7Days": [ { "dayLabel": "26 Aug", "amount": 200 } ],
  "ordersLast7Days": [ { "dayLabel": "26 Aug", "count": 3 } ],
  "scheduledLiveSessions": [ { "id": "…", "title": "…", "startedAt": "…" } ],
  "activeLiveSession": null,
  "archivedLiveSessions": [
    {
      "id": "uuid",
      "title": "Festive Kurtis Live",
      "thumbnailUrl": "https://…",
      "endedAt": "2026-09-02T10:00:00.000Z",
      "replayUrl": "https://…",
      "replayDurationSec": 2700,
      "replayStatus": "READY",
      "viewCount": 248
    }
  ],
  "liveReward": { "minutesToday": 18, "rewardActive": false }
}
```

`archivedLiveSessions`: seller's own ended streams from the **last 24h** with `replayStatus` `READY` or `RECORDING` (max **15** on dashboard).

---

### GET `/sellers/insights`

Sales insights for a reporting window (dashboard cards, Orders page). **Auth:** verified seller (`JwtAuthGuard`, `RolesGuard`, `SellerVerifiedGuard`).

**Query params:**

| Param | Values |
|-------|--------|
| `period` | `daily` (today, default) · `weekly` (last 7 days incl. today) · `monthly` (1st of month → today) · `custom` |
| `from`, `to` | `YYYY-MM-DD`, required for `custom`; inclusive, max **366** days, not in the future (`400` otherwise) |

All windows are **IST** calendar days. Each is compared with the window of the same length immediately before it (yesterday, previous 7 days, same span last month, previous period).

**Counting rules:** orders in `PAID`, `PACKED`, `SHIPPED`, `DELIVERED`. Revenue = the seller's item subtotal (price × qty, GST-inclusive); buyer-paid delivery and Vybekart-funded coupons are excluded. Payout uses the same calculator as the add-product estimate (gateway 2% + GST, logistics, commission unless waived, TDS 0.1%, TCS 0.5%). Logistics is a flat ₹75 + 18% GST (₹88.50) on every order, whoever pays for delivery. The actual Delhivery charge and the buyer's delivery fee are never returned to sellers.

**Response (abbreviated):**
```json
{
  "period": "weekly",
  "from": "2026-10-06",
  "to": "2026-10-12",
  "label": "6 Oct – 12 Oct 2026",
  "granularity": "day",
  "previous": { "from": "2026-09-29", "to": "2026-10-05", "label": "29 Sep – 5 Oct 2026" },
  "gstRegistered": true,
  "commissionWaiverActive": false,
  "summary": {
    "revenue": 17321.87, "orders": 15, "units": 22, "avgOrderValue": 1154.79,
    "estimatedPayout": 15240.12, "totalDeductions": 2081.75,
    "previousRevenue": 15100, "previousOrders": 12, "previousPayout": 13290.4,
    "revenueChangePercent": 14.7, "ordersChangePercent": 25, "payoutChangePercent": 14.7
  },
  "payout": {
    "grossSales": 17321.87, "taxableValue": 14679.55, "productGst": 2642.32,
    "gatewayFee": 408.8, "logisticsFee": 1327.5, "commission": 0, "tds": 14.68, "tcs": 73.4,
    "totalDeductions": 2081.75, "netPayout": 15240.12,
    "gatewayGst": 62.36, "logisticsGst": 202.5, "commissionGst": 0, "inputGstCredits": 338.26,
    "couponDiscounts": 0
  },
  "series": [ { "label": "6 Oct", "revenue": 2100, "orders": 2, "payout": 1846.19 } ]
}
```

- `*ChangePercent` is `null` when the previous window was 0 and the current one is not ("new").
- `granularity`: `hour3` (8 three-hour buckets, single day) · `day` (≤ 62 days) · `week` (≤ 182 days) · `month`.
- `netPayout` = `grossSales` − `totalDeductions`; each order's deductions are rounded first so per-order rows add up to the totals exactly.

---

### GET `/sellers/insights/revenue`

Same as `/sellers/insights` plus `orders[]` (every counted order in the window, newest first) for the Revenue page. **Auth:** verified seller.

```json
{
  "orders": [
    {
      "id": "uuid", "shortId": "AB12", "invoiceNumber": "VK/2026/00012",
      "createdAt": "2026-10-12T10:15:00.000Z", "status": "DELIVERED", "buyerName": "Rahul",
      "title": "Leather Sneakers +1 more", "thumbnailUrl": "https://…", "units": 2,
      "itemSales": 2100, "couponDiscount": 0, "totalDeductions": 253.81, "netPayout": 1846.19,
      "items": [ { "name": "Leather Sneakers", "variantLabel": "Size 9", "quantity": 1, "unitPrice": 1500, "lineTotal": 1500, "imageUrl": "https://…" } ],
      "breakdown": { "customerPrice": 2100, "netSettlement": 1846.19, "deductions": [], "taxes": [], "info": [], "disclaimers": [] }
    }
  ]
}
```

`breakdown` uses the same `SellerPayoutBreakdown` shape as the add-product payout sheet (`netSettlement` = the order's `netPayout`).

---

### GET `/sellers/insights/report`

Download the GST / payout audit workbook (`.xlsx`) for the same `period` / `from` / `to` params. **Auth:** verified seller.

Response: `Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`, `Content-Disposition: attachment; filename="Vybekart_Payout_Report_<Store>_<from>_to_<to>.xlsx"`, `Cache-Control: no-store`.

| Sheet | Contents |
|-------|----------|
| Summary | Seller (store, owner, contact, GSTIN, registration status, address, commission status), period, key figures, settlement breakdown, GST summary, buyer payments, notes |
| Orders | One row per order: IDs, invoice, IST date/time, status, buyer, address, products, units, gross / taxable / GST, coupon, every deduction, net payout, GST on fees, Razorpay payment ID, packed / shipped / delivered dates, carrier, tracking. Totals row (`SUBTOTAL`) |
| Line items | One row per product line: SKU, HSN, GST %, qty, unit price, line total, taxable value, GST amount |
| Daily summary | Every day in the range (orders, units, sales, deductions, payout), including zero days |

Frozen headers, auto-filter, INR number format (`₹`), IST timestamps.

---

### GET `/sellers/archived-lives`

List seller's archived live replays for the **View all** screen. **Auth:** Seller only.

Same shape as `archivedLiveSessions` items above; returns up to **50** streams (24h window, `READY` or `RECORDING`).

**Example:**
```bash
curl -H "Authorization: Bearer YOUR_TOKEN" \
  https://vybekart-backend.onrender.com/sellers/archived-lives
```

---

### GET `/sellers/pending`

List sellers pending approval. **Auth:** Admin only.

---

### PATCH `/sellers/:id/approve`

Approve a pending seller. **Auth:** Admin only.

---

### PATCH `/sellers/:id/reject`

Reject a pending seller. **Auth:** Admin only.

**Request body:**
```json
{ "reason": "Optional rejection reason" }
```

---

## Admin insights

Both routes: **Auth:** Admin only (`JwtAuthGuard`, `RolesGuard`, `@Roles(ADMIN)`). Same IST windows as `/sellers/insights` (`period` = `daily` | `weekly` | `monthly` | `custom` with `from`/`to` `YYYY-MM-DD`, ≤ 366 days). Counted orders: `PAID`, `PACKED`, `SHIPPED`, `DELIVERED`. Multi-seller orders are split per seller (one payout calculation per seller).

### GET `/admin/insights`

Platform dashboard for the window. Optional `sellerId` (UUID) narrows every figure to one seller partner.

```json
{
  "period": "daily", "from": "2026-10-12", "to": "2026-10-12", "label": "Today", "granularity": "hour3",
  "previous": { "from": "2026-10-11", "to": "2026-10-11", "label": "Yesterday" },
  "seller": null,
  "summary": {
    "gmv": 12450, "orders": 18, "units": 25, "avgOrderValue": 691.67, "buyers": 15, "activeSellers": 6,
    "totalCollected": 12610, "buyerDeliveryFees": 360, "couponDiscounts": 200,
    "sellerPayouts": 10120.4, "sellerDeductions": 2329.6, "commission": 622.5,
    "gatewayFee": 293.82, "logisticsFee": 1593, "tds": 10.6, "tcs": 52.9,
    "delhiveryCost": 1440, "logisticsNet": 513, "platformContribution": 840.6,
    "previousGmv": 9800, "previousOrders": 14, "previousCommission": 490,
    "gmvChangePercent": 27.04, "ordersChangePercent": 28.57, "commissionChangePercent": 27.04
  },
  "series": [{ "label": "09:00", "revenue": 1200, "orders": 2, "commission": 60 }],
  "statusCounts": { "PAID": 4, "PACKED": 3, "SHIPPED": 6, "DELIVERED": 5, "CANCELLED": 1, "RETURNED": 0 },
  "topSellers": [{ "sellerId": "…", "businessName": "…", "logoUrl": null, "orders": 5, "gmv": 4200, "payout": 3410, "commission": 210 }],
  "platform": {
    "sellersVerified": 42, "sellersPending": 3, "sellersNeedChanges": 1, "newSellers": 2,
    "buyersTotal": 1180, "newBuyers": 9, "pendingReplacements": 2, "awaitingPacking": 4
  }
}
```

- `commission` is GST-inclusive. `logisticsNet` = seller logistics deductions + buyer-paid delivery − actual Delhivery charges. `platformContribution` = commission − GST on commission + `logisticsNet` − coupons (estimate).
- `platform` counts are live and platform-wide (not period- or seller-bound) except `newSellers` / `newBuyers` (period-bound).

### GET `/admin/insights/report`

Excel workbook (`.xlsx`, `Cache-Control: no-store`). Query: `type`, `period`, `from`, `to`, optional `sellerId`, optional `status` (`PAID` | `PACKED` | `SHIPPED` | `DELIVERED`, orders register only).

| `type` | Sheets | Notes |
|--------|--------|-------|
| `overview` (default) | Summary (scope, key figures, buyer payments, seller settlement, Vybekart earnings, taxes withheld, orders by status, notes), Sellers, Orders, Daily summary | `sellerId` optional |
| `sellers` | Summary (settlement), Seller payouts (incl. bank account / IFSC — confidential), Seller orders | `sellerId` optional |
| `orders` | Orders (buyer contact, shipping payer, buyer delivery charge, total paid, actual Delhivery charge, payout split), Line items | `sellerId`, `status` optional |
| `seller` | The seller's own payout workbook (same as `/sellers/insights/report`) | `sellerId` **required** (400 otherwise) |

Filename: `Vybekart_Admin_{Platform_Overview|Seller_Payouts|Orders_Register}[_<Seller>][_<STATUS>]_<from>_to_<to>.xlsx`; `seller` type uses the seller report filename.

---

## Admin notifications

All routes: **Auth:** Admin only.

### GET `/admin/notifications/recipients`

Recipient picker, newest users first. Query: `role` (`SELLER` | `BUYER`), optional `q` (name, email, phone, store name), `page` (default 1), `limit` (default 30, max 50). Without `q` it pages through **every** seller partner / buyer.

```json
{ "total": 245, "page": 1, "limit": 30, "hasMore": true,
  "items": [{ "userId": "…", "name": "Asha Rao", "email": "…", "phone": "+91…", "businessName": "Asha Textiles", "isSeller": true, "isBuyer": false, "hasDevice": true }] }
```

### POST `/admin/notifications/send`

```json
{ "audience": "SELECTED", "userIds": ["…"], "title": "New drop", "body": "Watch the replay",
  "imageUrl": "https://…", "archiveStreamId": "…", "clientRequestId": "uuid" }
```

| Field | Notes |
|-------|-------|
| `audience` | `SELECTED` (needs `userIds`, ≤ 1000) \| `ALL_SELLERS` \| `ALL_BUYERS` \| `ALL_USERS` |
| `body` / `imageUrl` / `archiveStreamId` | At least one is required |
| `archiveStreamId` | Optional live archive (UUID). Must have ended with a `READY` replay, else 400. When `body` is empty it defaults to “Watch “<title>” by <store> on Vybekart”; when `imageUrl` is empty the archive thumbnail is used |
| `clientRequestId` | Same id = delivered once (409 on repeat within 10 min) |

FCM data: `type=ADMIN_BROADCAST`, `broadcastId`, `title`, `body`, `imageUrl`, `archiveStreamId`, `archiveUrl` (`https://www.vybekart.co.in/archive/<id>`). Android opens the replay in-app on tap (buyers → replay reels, seller partners → archive player). Response is the saved `AdminBroadcast` row (incl. `archiveStreamId`, `archiveTitle`).

### GET `/admin/notifications` · POST `/admin/notifications/image`

History (`limit` ≤ 100) and image upload (multipart `image`, JPEG / PNG / WebP ≤ 5 MB → `{ imageUrl }`).

`GET /admin/archives?sellerId=` rows include `playable` (ready replay, not live, not expired) and `expired`, used by the archive picker, plus `hlsStatus` / `hlsSource` / `hlsError` / `hlsUrl` for the light version.

---

## Adaptive replays (HLS)

The original MP4 in `replayUrl` is never modified. A lighter adaptive copy (720p / 480p / 240p, fragmented MP4 + byte-range HLS playlists) lives in `<replay bucket>/vybekart-replays/hls/<streamId>/`. `GET /streams/:id/archive` returns `hlsUrl` (master playlist) when `hlsStatus = READY`; apps prefer it and fall back to `replayUrl`.

Every fragment needs a `tfdt` box and moof-relative addressing, or iPhone freezes after a few seconds. Older seller-app versions wrote neither; `npm run hls:process -- --repair` fixes those copies without re-encoding (uploads `fix_*` files through the admin routes below; no API change).

| Route | Auth | Body | Notes |
|-------|------|------|-------|
| `POST /streams/:id/hls/upload-session` | Seller (own live) | `{ files: [{ name, sizeBytes }] }` | Signed TUS slot per file (`endpoint`, `bucket`, `chunkSizeBytes`, `files[{ name, objectName, signature, contentType }]`). Sets `hlsStatus = PROCESSING` |
| `POST /streams/:id/hls/complete` | Seller (own live) | `{ files, master }` | Checks every object's size, then `hlsUrl` = public URL of `master`, `hlsStatus = READY`, `hlsSource = DEVICE` |
| `POST /streams/:id/hls/status` | Seller (own live) | `{ status: PROCESSING \| FAILED, error? }` | Never downgrades a READY copy |
| `GET /admin/archives/hls/pending?limit=` | Admin | — | Ended archives with a ready original and no READY copy (oldest first) — used by `npm run hls:process` |
| `POST /admin/archives/:id/hls/upload-session` · `/complete` · `/status` | Admin | same as above | `hlsSource = ADMIN_TOOL` |

File names: flat `^[a-z0-9][a-z0-9_-]{0,40}\.(m3u8\|mp4\|m4s)$`, 2–24 files, ≤ 20 GB total. Deleting an archive also deletes its `hls/` folder. Archives created from a pasted `.m3u8` link are marked READY automatically.

---

## Public app config

### GET `/public/android-app`

Unauthenticated version and checkout config used by Android and iPhone.

**Response:**
```json
{
  "minAndroidVersionCode": 19,
  "latestAndroidVersionName": "2.8",
  "minIosVersion": "1.0",
  "latestIosVersionName": "1.0",
  "productGstPriceThresholdInr": 1000,
  "productGstPercentBelow": 5,
  "productGstPercentAtOrAbove": 12,
  "shippingPayer": "SELLER_PAYS",
  "vcpEnabled": false
}
```

Android compares `minAndroidVersionCode` with the installed `versionCode`. iPhone compares `minIosVersion` with the installed marketing version. A failed load lets the app continue.

### GET `/admin/app-config` · PATCH `/admin/app-config`

Admin read and update of the same config. **Auth:** Admin. PATCH accepts any of `minAndroidVersionCode`, `latestAndroidVersionName`, `minIosVersion`, `latestIosVersionName`, GST slab fields, `shippingPayer`, and `vcpEnabled`. iPhone versions are dotted numbers such as `1.0`.

---

## Health

### GET `/health`

Health check (database connectivity). Public.

**Example:**
```bash
curl http://localhost:3000/health
```

---

## Pagination

Endpoints that return paginated lists use this response shape:

```json
{
  "data": [...],
  "meta": {
    "total": 100,
    "page": 1,
    "limit": 20,
    "totalPages": 5,
    "hasNext": true,
    "hasPrev": false
  }
}
```

---

## WebSocket (Streams)

Connect to the streams namespace for chat, likes, and product pins:

**URL:** `ws://localhost:3000/streams` (or your server URL)

**Events (client → server):**

| Event        | Payload                                      | Description       |
|--------------|----------------------------------------------|-------------------|
| join_room    | `{ streamId: string }`                       | Join stream room  |
| chat_message | `{ streamId, message, senderName? }`         | Send chat message |
| like_stream  | `{ streamId }`                               | Send a like       |
| pin_product  | `{ streamId, productId, productName? }`      | Pin a product     |

**Events (server → client):**

| Event          | Payload                                                       |
|----------------|---------------------------------------------------------------|
| viewer_count   | `{ streamId, count }`                                         |
| new_message    | `{ streamId, message, senderName, senderId, timestamp }`      |
| floating_hearts| `{ streamId, from }`                                          |
| pinned_product | `{ streamId, productId, productName, timestamp }`             |

---

## Error Responses

Errors use HTTP status codes and a JSON body:

```json
{
  "statusCode": 400,
  "message": "Validation failed",
  "error": "Bad Request"
}
```

Common status codes: `400` (Bad Request), `401` (Unauthorized), `403` (Forbidden), `404` (Not Found), `409` (Conflict).
