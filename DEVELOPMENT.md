# NodeLink development guide

Working notes for the two-app Expo monorepo (`nodelink-delivery-v1`).
Default integration branch: **`development`**. Feature work goes on PRs, never straight onto `development`.

This matches what is running as of 1 September 2026: client send-flow UI on a development build (Samsung / Android), React Native **0.79.6**, Expo SDK **53**.

---

## What we are building

Native client + rider apps talking directly to Supabase:

- **Client** (`apps/client`) — send a package, track an order.
- **Rider** (`apps/rider`) — clock in at a node, accept / run jobs.

Shared tokens and helpers live in `packages/shared`. There is no WhatsApp webhook anymore — mobile apps are the only client, and they talk to Supabase through RPCs directly (see `supabase/README.md`).

Security model (do not weaken it):

- Mobile uses the **anon** key + user JWT only.
- Order create / node match / “riders online” go through **RPCs**, not raw table writes.
- Service-role key stays on the server (Edge Functions only). Never in the app.
- Same rule for the Termii key: it lives only in the `send-sms-hook` Edge Function's secrets, never in either Expo app.

---

## Repo layout

```
nodelink-delivery-v1/
  package.json              npm workspaces
  DEVELOPMENT.md            this file
  AGREEMENT.md
  apps/client/              Expo Router client
  apps/rider/               Expo Router rider
  packages/shared/          theme, phone, order statuses
  supabase/                 migrations (RLS + RPCs) — clients only; service_nodes/riders are portal-owned, not created here; functions/send-sms-hook is wired
```

Workspaces: `apps/*`, `packages/*`. Use **npm** only. Do not mix pnpm/yarn.

---

## Git

| Branch | Role |
|---|---|
| `development` | Integration. Protected. PR only. |
| `client/send-flow-ui` | Client screens / assets (merged into `development`). |
| `client/otp-auth` | Current: real signInWithOtp + Termii delivery. |
| `rider/…` | Teammate. |

```bash
git checkout development
git pull origin development
git checkout -b client/short-name
# work, commit, push
git push -u origin client/short-name
```

PR base = `development`. After merge:

```bash
git checkout development && git pull
git branch -d client/short-name
```

Do not recreate a `develop` branch — one existed by mistake and was deleted; don't bring it back.

**Never commit**

- `apps/*/.env`
- `apps/*/android/` and `apps/*/ios/` from `expo run:*`
- `node_modules/`, `*.apk`, keystores

**Do commit** `package-lock.json`, `app.json` (including EAS `projectId`), Metro config, assets.

---

## First-time setup

```bash
git clone git@github.com:ityaventsys/nodelink-delivery-v1.git
cd nodelink-delivery-v1
npm install

cp apps/client/.env.example apps/client/.env
cp apps/rider/.env.example apps/rider/.env
```

`.env` (client), not committed:

```
EXPO_PUBLIC_SUPABASE_URL=
EXPO_PUBLIC_SUPABASE_ANON_KEY=
# optional, __DEV__ only
EXPO_PUBLIC_DEV_EMAIL=
EXPO_PUBLIC_DEV_PASSWORD=
```

Node 18+. Same npm on both machines.

---

## Run

Repo root:

```bash
npm run client    # Metro for NodeLink
npm run rider     # Metro for NodeLink Rider
```

Or:

```bash
cd apps/client
npx expo start --dev-client --clear
```

Open the **NodeLink** (or Rider) development client on the phone — not Expo Go.

Phone and laptop on the same Wi‑Fi. If the app cannot find Metro:
`http://<LAN-IP>:8081`.

Rebuild the native binary only when you change native deps, permissions, icons, splash, Maps key, or `newArchEnabled`.

---

## Pinned versions (do not drift)

Expo SDK **53** expects:

| Package | Version |
|---|---|
| `expo` | `~53.0.x` |
| `react` | `19.0.0` |
| `react-native` | **`0.79.6`** |

Both apps **and** the workspace root must resolve the same `react-native`.

Check:

```bash
npm ls react-native react --depth=1
cd apps/client && npx expo-doctor
npx expo install --fix
```

`@react-native/virtualized-lists` and `@react-native/js-polyfills` must be **0.79.6**, never 0.84.x.

If Metro cannot see those packages, install them at the **repo root**:

```bash
npm install react@19.0.0 react-native@0.79.6 \
  @react-native/js-polyfills@0.79.6 \
  @react-native/virtualized-lists@0.79.6
```

---

## Metro (monorepo)

`apps/client/metro.config.js` and `apps/rider/metro.config.js` must watch the repo root and must **not** isolate lookup:

```js
config.watchFolders = [monorepoRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(monorepoRoot, 'node_modules'),
];
config.resolver.disableHierarchicalLookup = false;
```

After Metro or dependency changes: `npx expo start --dev-client --clear`.

---

## Development builds

Two EAS projects, two bundle ids:

| App | Application id | EAS slug |
|---|---|---|
| Client | `ng.nodelink.client` | `nodelink-client` |
| Rider | `ng.nodelink.rider` | `nodelink-rider` |

`extra.eas.projectId` in each `app.json` is the matching UUID. Do not copy ids across apps.

`eas.json` development profile builds an **APK** (`developmentClient: true`).

Local compile:

```bash
cd apps/client
npx expo run:android
```

Cloud:

```bash
npx eas-cli build --profile development --platform android
```

Invite the other developer to the Expo org / EAS project. GitHub access does not grant EAS.

Preview (`eas build --profile preview`) is later. No Metro, no skip-OTP buttons you want testers to hit.

---

## Brand and assets

Official colours (`packages/shared/src/theme.js`):

| Token | Hex |
|---|---|
| green | `#008751` |
| blue | `#0066FF` |
| orange | `#FF6B00` |
| charcoal | `#1A1A1A` |
| white | `#FFFFFF` |
| lightGray | `#F5F5F5` |
| border | `#E0E0E0` |

Screens import `colors` from `@nodelink/shared`. If buttons look unstyled, the theme file is stale (missing `green` / `charcoal`) or Metro cache is stale.

Client assets (`apps/client/assets/`):

| File | Use |
|---|---|
| `icon.png` | Store / launcher (1024²) |
| `adaptive-icon.png` | Android adaptive foreground — **needs repadding**: should be `adaptive-icon-padded.png` with artwork at ~64% of canvas; current file is edge-to-edge and will likely clip on some launchers |
| `splash-icon.png` | Splash mark, `contain` on `#FFFFFF` |
| `logo-mark.png` | In-app circular lockup |
| `brand.png` | Horizontal “NodeLink” wordmark |
| `rider.png` | Rider glyph (maps later) |
| `marker.png` | Dropoff pin (maps later) |

`app.json`:

- `icon` → `./assets/icon.png`
- `splash.image` → `./assets/splash-icon.png`, background `#FFFFFF`
- `android.adaptiveIcon.foregroundImage` → padded file
- `android.adaptiveIcon.backgroundColor` → `#1A1A1A`

Expo has **no** adaptive-icon padding key. Padding is in the PNG.

Icon / splash / adaptive changes need a **new native build**.

Notification icon is not done. When needed: white silhouette on transparent 96², not the full-colour lockup.

`LogoMark` uses `logo-mark.png` + `brand.png`. Do not paint “NodeLink” into the app icon.

---

## Client UI (what is implemented)

Flow:

1. Sign in (phone)
2. Verify OTP — real Supabase phone auth, delivered via Termii (see `supabase/README.md` → OTP delivery)
3. Home — Send a package / Track an order
4. Pickup — real `MapView`, live location via `expo-location`, tap-to-drop-pin, geofence check against a client-side stub node list (see "Service nodes / rider presence" below for why)
5. Dropoff — address + receiver phone (no map/coordinates yet — see "Not implemented yet")
6. Confirm — stub `₦2,400`, no order is actually created (see "Not implemented yet")
7. Track — static status stepper, always shows `created`

State for the send flow is `apps/client/lib/orderDraft.js` (in-memory only).

### Maps (`apps/client/app/(main)/pickup.js`)

Real `react-native-maps` + `expo-location`, confirmed rendering on-device. `expo-location` is pinned in `apps/client/package.json`, and a real Maps SDK for Android key is set in `apps/client/app.json` → `android.config.googleMaps.apiKey` (restricted to this app's package name + SHA-1 fingerprint in Google Cloud Console — add the EAS build's fingerprint too if you switch off local `expo run:android` builds).

### Service nodes / rider presence — mobile does NOT own this data

`service_nodes` and `riders` are real, **portal-owned** tables — not mobile's to create, alter, or drop. An earlier version of this repo's migrations wrongly guessed minimal versions of both and dropped the real ones in the process, twice. That's fixed, but the lesson stays: mobile migrations never touch either table again, not even as a `create table if not exists`.

Rider presence/check-in already exists on the portal side: `rider_self_check_in(lat, lng)` (a rider checking themselves in, only succeeds if they're actually within the node) and `rider_location_ping(lat, lng)`, plus node-agent-assisted check-in (an agent can check a rider in, but only while the agent is themselves within the node). Mobile does not have read access to this data yet and does not run its own competing presence system anymore — an earlier `node_riders` table + `clock_into_node`/`clock_out` RPCs did exactly that, including inserting directly into `riders`, which the portal has stated must never happen from any code. Both were retired via `supabase/migrations/20260902110000_retire_guessed_schema.sql`.

**Current state:** the pickup screen's "inside a node" + rider-count check is a pure client-side mock against `STUB_SERVICE_NODES` (`packages/shared/src/serviceNodes.js`) — no DB call at all. This stays until the portal side provides either a read path (an RPC, most likely) for real node/presence data, or explicit instructions for what mobile should call. Do not write new migrations against `service_nodes` or rider presence without that — see the retirement migration's comment for the full incident writeup.

### OTP auth (`apps/client/lib/otpAuth.js`)

`sendOtp(phone)` calls `supabase.auth.signInWithOtp({ phone })`; `verifyOtp(phone, token)` calls `supabase.auth.verifyOtp({ phone, token, type: 'sms' })`. Supabase generates and checks the code — delivery happens via the `send-sms-hook` Edge Function, which forwards to Termii. Neither screen nor `otpAuth.js` ever sees a Termii key.

### Dev login (no SMS)

`apps/client/lib/devAuth.js`, buttons on Sign in when `__DEV__`:

- **Skip OTP (dev)** — no Supabase session, opens Home.
- **Console login (dev user)** — `signInWithPassword` using `EXPO_PUBLIC_DEV_EMAIL` / `EXPO_PUBLIC_DEV_PASSWORD`. Create that user in the Supabase dashboard (Auth → Users). Session id prints in Metro.

Remove both buttons before preview/store.

---

## Not implemented yet

- Real service node / rider presence data on the client — currently a client-side mock; blocked on a read path from the portal side (see "Service nodes / rider presence" above)
- `orders` — deliberately set aside, not built against right now. May end up mobile-owned, may become part of a future portal Orders/Billing module — undecided. `create_order`, the order-creation call on the confirm screen, and the real-status fetch on the track screen were all retired along with it (`supabase/migrations/20260902110000_retire_guessed_schema.sql`); those screens are stubs again until there's a real answer.
- Dropoff coordinates — `dropoff.js` is still address-text-only, no map/geocoding
- Realtime track
- Order status transitions (assign / picked up / in transit / delivered)
- Rider product UI — and note this is now blocked on the portal's real check-in RPCs, not on mobile writing its own
- Push / notification icon

Maps on Android stay blank without a Maps SDK key **and** a rebuild — resolved for local `expo run:android` builds; add the EAS keystore's SHA-1 too if you switch to cloud builds.

---

## Errors we already hit

### `Unable to resolve @react-native/virtualized-lists`

Hoisting + Metro. Install `@react-native/virtualized-lists@0.79.6` at the root. Do not install 0.84.x. Keep `disableHierarchicalLookup` false.

### `Cannot find module @react-native/js-polyfills`

Same hole. Install `@react-native/js-polyfills@0.79.6` at the **repo root** (where `@expo/metro-config` lives).

### `AppRegistryBinding::stopSurface failed. Global was not installed`

Native APK and JS bundle were different RN versions (0.79.2 vs 0.79.6), or the bundle never finished. Align versions, `expo install --fix`, uninstall the app, `./gradlew clean`, `npx expo run:android`. Reload alone will not fix it.

### Theme “does not apply”

Screens use `colors.green`. Old `theme.js` only had `teal` / `navy`. Replace theme and `--clear` Metro.

### Maps missing

Not wired. See above.

### Migrating against tables that don't belong to this repo

Twice: a mobile migration did `create table if not exists` / `drop table` on `clients` (correctly, after checking `information_schema` first), then wrongly did the same on `riders` and `service_nodes` — real, portal-owned tables with 30+ columns and live data, not empty shells. `if not exists` silently no-ops if the table's already there in some other shape, which is how the first symptom (`column "id" does not exist` on a policy) showed up — it doesn't protect you from schema mismatch, only from an error on the `create table` line itself. Rule going forward: mobile migrations only create/alter tables listed as mobile-owned in this file (`clients`, and `node_riders`/`orders` if either ever comes back). Everything else is a foreign key reference at most, never a `create table` or `drop table`, and never assumed empty without checking a row count first.

---

## Suggested order from here

1. ~~Commit the running client UI + lockfile on `client/send-flow-ui`, PR into `development`.~~ Done.
2. ~~`client/otp-auth` — real OTP via Supabase + Termii Send SMS Hook.~~ Done — keep Skip OTP for UI work, dashboard email login now works via `EXPO_PUBLIC_DEV_EMAIL`.
3. ~~Get a real Google Maps API key into `apps/client/app.json`, rebuild.~~ Done, confirmed rendering on-device.
4. Get a read path for real service node + rider presence data from the portal side (RPC, most likely) — this unblocks the pickup screen's mock and is the actual next step.
5. Settle whether `orders` is mobile-owned or portal-owned before building anything against it again.
6. Dropoff map/geocoding, to eventually backfill dropoff coordinates.
7. Rider home on `rider/…` — blocked on the same portal read path as #4.
8. Preview builds last.

---

## Commands cheat sheet

```bash
# install
npm install

# client Metro
npm run client

# local Android binary
cd apps/client && npx expo run:android

# doctor
cd apps/client && npx expo-doctor && npx expo install --fix

# versions
npm ls react-native --depth=1

# clean native
cd apps/client/android && ./gradlew clean
```
