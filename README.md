# Dealer Platform — mobile app

Expo (React Native + TypeScript, Expo Router) app for dealers. It talks directly to the existing NestJS backend
(`Dealership-Platform/backend`) — the same API the web Dealership Portal uses. No backend changes are needed.

- **Expo SDK 58** · React Native 0.88 · TypeScript `strict`
- **API server (default):** `https://api.revixasolutions.com` (`EXPO_PUBLIC_API_URL` in `.env` / `eas.json`)
- **Android package / iOS bundle ID:** `com.dealershipplatform.dealerapp`
- **Store builds:** `eas build --profile production` (Android `.aab`, iOS `.ipa`); build numbers are kept by EAS and go up by themselves (`appVersionSource: remote`, `autoIncrement`)

---

## 1. Run it in Expo Go

Requirements: Node.js 22.13+ (or 24.3+), and the **Expo Go** app on your phone.

```bash
cd Documents/dealer-platform-app
copy .env.example .env      # Windows (macOS / Linux: cp .env.example .env) — optional, see section 3
npm install
npx expo install --fix      # pins every package to the exact versions of the installed Expo SDK
npx expo-doctor@latest      # optional: checks the project setup
npx tsc --noEmit            # type check — must print nothing
npx expo start
```

Scan the QR code with Expo Go (Android) or the Camera app (iPhone). Phone and computer must be on the same Wi-Fi;
if the QR code does not connect, use `npx expo start --tunnel`.

> Expo Go only opens projects made for the SDK it supports. If Expo Go says the project uses an unsupported SDK,
> update Expo Go from the store, or build the APK below (the APK does not need Expo Go).

Log in with the same email and password as the web Dealership Portal.

## 2. Build an installable Android `.apk`

### A. In the cloud with EAS (easiest — no Android Studio needed)

```bash
npm install -g eas-cli
eas login                                  # free Expo account
eas build:configure                        # first time only: links the project (adds extra.eas.projectId to app.json)
eas build -p android --profile preview
```

When the build finishes, EAS prints a link/QR code to download the `.apk`. Open it on the phone and install
(allow "Install unknown apps" when Android asks). The `preview` profile in `eas.json` is set to `"buildType": "apk"`.

### B. Locally on your computer

Needs Android Studio (Android SDK + platform tools) and JDK 17, with `ANDROID_HOME` and `JAVA_HOME` set.

```bash
npx expo prebuild -p android --clean       # generates the android/ folder
cd android
gradlew.bat assembleRelease                # Windows   (macOS / Linux: ./gradlew assembleRelease)
```

The APK is written to `android/app/build/outputs/apk/release/app-release.apk`.
(Expo signs it with the debug keystore by default, which is fine for installing on your own phones.
For a Play Store release use `eas build -p android --profile production`.)

On macOS / Linux you can also run the EAS build on your own machine: `eas build -p android --profile preview --local`
(this does not work on Windows — use A, or the Gradle steps above).

To run a debug build straight on a connected phone / emulator: `npx expo run:android`.

## 3. API server address

| Where | What |
| --- | --- |
| `.env` → `EXPO_PUBLIC_API_URL` (copy `.env.example`) | used by `npx expo start` and local builds. Without a `.env` the app uses the live server `https://api.revixasolutions.com` |
| `eas.json` → `build.preview.env` / `build.production.env` | used by EAS cloud builds (`.env` is not uploaded) |
| In the app: **Login › Server settings**, or **Business › App info** | changes it on that phone only; empty = back to the built-in address |

The live API is `https://`. Plain `http://` is blocked in store builds (iOS `NSAllowsArbitraryLoads: false`, Android
cleartext off), except `localhost` for development. An address typed in the app without `http(s)://` is treated as `https://`.

---

## What the app uses from the backend

Every call sends `Authorization: Bearer <token>`. There are no cookies and no refresh token: the JWT lasts 7 days
(`JWT_EXPIRES_IN`). A `401` logs the app out and returns to Login.
The dealership is inside a dealer's token. Platform owners pick one with the `X-Tenant-Id` header on `/dealer/*` calls.

| Feature | Endpoint |
| --- | --- |
| Login | `POST /auth/login` `{ login, password, portal: 'dealer' \| 'platform', tenantId? }` → `{ token, kind, tenantId }` (`409` + `dealerships[]` when the login exists in several dealerships) |
| Session restore | `GET /auth/me` → `{ user, tenant: { id, name, logo, status, … } }` |
| Dashboard | `GET /dealer/dashboard` → `vehicles: { published, draft, sold }` |
| Inventory list / search | `GET /dealer/vehicles?status=&q=&sort=&page=&pageSize=` |
| Vehicle | `GET` / `PATCH` / `DELETE /dealer/vehicles/:id`, `POST /dealer/vehicles` |
| Status switch | `PATCH /dealer/vehicles/:id` `{ status }` |
| VIN decoder | `POST /dealer/ai/decode-vin` `{ vin }` → `{ fields, warnings, checkDigitOk }` |
| Photo upload | `POST /dealer/media` multipart, field **`files`** → `{ files: [{ url }], errors }`. Always stored as `.jpeg`. `?enhance=1` = Auto White Studio Background, `?folder=site` = logo |
| Studio background available? | `GET /dealer/media/enhancer` |
| CarGurus status / readiness | `GET /dealer/feeds/cargurus/monitor` |
| CarGurus: send for verification (dealer) | `POST /dealer/feeds/cargurus/submit-inventory` |
| CarGurus: Dry Run (Platform Admin) | `POST /platform/cargurus/:tenantId/:submissionId/dry-run`, or `POST /api/cargurus/dry-run` `{ tenantId }` |
| CarGurus: Approve & Sync (Platform Admin) | `POST /platform/cargurus/:tenantId/:submissionId/approve`, `POST /platform/cargurus/:tenantId/resend` |
| Facebook status + Pages | `GET /dealer/facebook/quick-config`, `POST /dealer/facebook/pages/load`, `POST /dealer/facebook/connect` |
| Facebook progress | `GET /dealer/facebook/state?peek=1` |
| Caption from a vehicle | `POST /dealer/facebook/mp/vehicles/:id/generate` `{ ai: false, save: false }` |
| Post to Pages | `POST /dealer/facebook/post` multipart: `profile`, `pages`, `order` (`v:<photo url>`), `caption`, `hashtags`, `vehicle` |
| Marketplace listing | `POST /dealer/facebook/mp/publish` `{ ids }` |
| Posting history | `GET /dealer/facebook/history` |
| Business details | `GET` / `PATCH /dealer/settings` (`name, phone, email, siteUrl, street, city, state, zip, hours, logo`) |
| Duplicate stock number | `GET /dealer/vehicles/stock-check?stock=&id=` → `{ status: none \| active, vehicle }` |
| Walkaround video (server) | `POST /dealer/ai/walkaround` multipart field **`video`** (+ `snapTimes`) → `{ id, status }`, `GET /dealer/ai/walkaround/:id` (poll), `GET /dealer/ai/walkaround/:id/photo/:file` |
| Leads & Inquiries | `GET /dealer/leads?status=&q=&page=&pageSize=`, `GET` / `PATCH` / `DELETE /dealer/leads/:id`, `POST /dealer/leads/:id/reply` `{ body }`, `GET` / `PUT /dealer/leads/email`, `POST /dealer/leads/email/test` |
| Deals / Bill of Sale | `GET /dealer/deals?status=&search=`, `GET /dealer/deals/new?vehicleId=`, `POST /dealer/deals`, `GET` / `PATCH` / `DELETE /dealer/deals/:id`, `POST /dealer/deals/:id/complete` `{ markSold }`, `GET /dealer/deals/:id/pdf/:form`, `POST /dealer/deals/read-license` `{ image }` |
| Delete account (App Store rule) | `DELETE /auth/account` |

| AI search | `POST /dealer/ai/command` `{ text, auto: false }` → `{ intent, reply, search, car_ids, cars }` (the portal's "Just tell it" bar; `auto: false` = nothing is ever changed from the search box) |
| AI Quick Add | `GET /dealer/ai/status`, `POST /dealer/ai/analyze` `{ vehicle, images: [{ media_type, data }] }`, `POST /dealer/ai/analyze-video` `{ frames: [{ data }], audio }`, `POST /dealer/ai/read-closeups`, `POST /dealer/ai/write-description` — JSON with small base64 JPEGs (not multipart). The full photos go to `POST /dealer/media` |
| Design & colors | `GET /dealer/design`, `POST /dealer/design/activate` `{ themeId }`, `PUT /dealer/design/colors` `{ colors }`, `POST /dealer/design/request` `{ themeId, note }` |

### AI features

- **AI search** (Inventory, and the "Ask AI" box on Home): one word, a VIN or a stock number is a normal search while you type.
  Two or more words, or the **AI** switch, send the question to the AI when you press Search. The server returns the matching
  vehicles and one sentence — it has no structured filters (color / price range) to show.
- **Navigation** is the same as the Peerless web Dealer Portal on a phone (`src/components/DealerShell.tsx`): a white top
  bar (☰ · dealership name · green +) and a dark slide-out sidebar with the portal's menu (Home · Inventory · Leads &
  Inquiries · Themes & Designs · Marketing → CarGurus / Facebook Marketplace · Deals & Bill of Sale · Business Details ·
  Account & Settings) and the account menu at the bottom. No bottom tab bar, no subscription / billing links.
- **Adding a vehicle** is ONE screen (`vehicle/ai.tsx`, like the portal's `/dealer/inventory/ai`): the "AI Smart Input ·
  Quick Fill" card (Record / Upload walkaround video, Take / Upload photos, or the VIN + Decode VIN — `POST /dealer/vehicles`
  on save; the VIN is also looked up as soon as 17 characters are typed, AI reads photos with `POST /dealer/ai/analyze`),
  then "Only You Can Answer These" (price, mileage, stock number, history, title status, dealer notes) and the full form,
  all on the same page. The walkaround video is uploaded to the server
  (`POST /dealer/ai/walkaround`): FFmpeg + AI pick the photos, read the VIN sticker and odometer and the dealer's voice, once
  per video, the same stored photos as on the web. Only when the server can't (older backend / no FFmpeg) does the phone
  take still pictures itself (`POST /dealer/ai/analyze-video`, `POST /dealer/ai/read-closeups`).
  Interior color and interior material are never filled in by the VIN or AI (the dealer chooses them), the trim is shown in
  capitals, price, mileage check, stock number and vehicle history come from the dealer ("Only You Can Answer These").
  A vehicle only needs a make, model or VIN to be saved; a vehicle for sale needs a stock number of its own, and the
  Facebook Marketplace fields when Facebook & Marketplace is on (same rules as the portal and the backend).
- Limits set by the server: 40 photos per analysis, 12 video stills per request, an hourly AI request limit per dealership.

### Things that work differently from what you might expect

- **Status names.** The backend stores `PUBLISHED / DRAFT / SOLD`; the app shows **For sale / Draft / Sold**, like the portal.
- **CarGurus** is switched on or off for the whole inventory in Business details (no per-vehicle switch); every vehicle is
  saved with `syndicateCargurus: true`, like the portal.
- **Deals on the phone** cover the buyer (with driver's license scan), price, payment, odometer and warranty, and open
  every form PDF in the phone's own viewer. Co-buyer, trade-in vehicle and warranty details are edited on the web portal.
- **Permissions.** Camera (photos, walkaround videos, license scan) and microphone (sound of walkaround videos). Photos
  and videos are chosen with the system photo picker, which needs no photo-library permission (Google Play policy), so
  the media-library permissions are blocked in `app.json`.
- **Certified Pre-Owned** is a yes/no column in the database (no `null`). "Select…" (blank) on a new vehicle simply
  does not send the field, so the server default (No) applies.
- **CarGurus "Run Dry Run" and "Approve & Sync Now" are Platform Admin endpoints** (`@PlatformOnly()` in
  `cargurus.controller.ts`). A dealer login gets `403` on them, so for dealers the tab shows the read-only feed status,
  the readiness warnings and **Send Inventory for Verification**. Log in with a Platform Admin account
  (Login › Server settings › *Platform Admin login* + the dealership ID) and the two buttons appear and work.
- **Facebook login happens on the server.** Each user's Facebook session runs in a browser on the VPS. The first
  login (with its live browser view) is done once in the web portal (FB Poster › Connect). After that the app posts
  with the saved login.
- The inventory list loads the newest 200 vehicles per filter; search runs on the server across the whole inventory.

## Project layout

```
app/                      screens (Expo Router)
  _layout.tsx             providers + auth gate
  login.tsx
  (tabs)/index.tsx        Home / dashboard
  (tabs)/inventory.tsx
  (tabs)/leads.tsx        Leads & Inquiries (+ inquiry email)
  lead/[id].tsx           one inquiry: reply, status, notes, trade-in photos
  deals/index.tsx         Deals / Bill of Sale
  deals/new.tsx           Sell car (choose the vehicle, buyer, price)
  deals/[id].tsx          one deal: forms (PDF), edit, complete, delete
  (tabs)/_layout.tsx      main pages: web-style top bar, no bottom tab bar (the sidebar moves between them)
  (tabs)/cargurus.tsx     CarGurus (sidebar: Marketing)
  (tabs)/facebook.tsx     Facebook Marketplace (sidebar: Marketing)
  (tabs)/settings.tsx     Business Details
  (tabs)/account.tsx      Account & Settings: website, help, privacy policy, sign out, delete account
  vehicle/ai.tsx          Add Vehicle: AI Smart Input (video / photos / Decode VIN) + the full form, one screen
  vehicle/add.tsx         old link: redirects to Add Vehicle
  vehicle/new.tsx         old link: redirects to Add Vehicle
  design.tsx              Design & colors
  vehicle/[id].tsx        Vehicle details & quick actions
  vehicle/edit/[id].tsx   Edit vehicle
src/lib/                  api client, session, config, types, validation
src/components/           DealerShell (sidebar drawer + top bars), UI kit, VehicleForm, PhotoManager, HoursEditor
```
