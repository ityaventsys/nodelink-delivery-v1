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

**Portal is the source of truth for portal-owned schema/RPCs, not any saved doc.** A guide file (like `supabase/MOBILE_GEOFENCE_DISPLAY_GUIDE.md`) is a snapshot at the time it was written, not something to trust blindly going forward — verify against a live call before writing code against it, the way the array-unwrapping bug there was actually caught. When in doubt, ask the portal thread directly rather than assuming a saved doc is still accurate.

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

Expo SDK **54** expects (Android target API 36, which Play requires since 31 August 2026):

| Package | Version |
|---|---|
| `expo` | `~54.0.x` |
| `react` | `19.1.0` |
| `react-native` | **`0.81.5`** |

Both apps **and** the workspace root must resolve the same `react-native`.

Check:

```bash
npm ls react-native react --depth=1
cd apps/client && npx expo-doctor
npx expo install --fix
```

`@react-native/virtualized-lists` and `@react-native/js-polyfills` must be **0.81.5**, never a newer minor.

If Metro cannot see those packages, install them at the **repo root**:

```bash
npm install react@19.1.0 react-native@0.81.5 \
  @react-native/js-polyfills@0.81.5 \
  @react-native/virtualized-lists@0.81.5
```

Things that are pinned on purpose and that `expo install --fix` must not change:

- **`react-native-reanimated` stays on 3.x** (rider). Reanimated 4 needs the New
  Architecture and both apps run with `newArchEnabled: false`. It is listed in
  `expo.install.exclude` in `apps/rider/package.json`.
- **`expo-asset` and `react-dom` are overridden at the root** (`overrides` in
  the root `package.json`). Their peers are declared as `*`, so npm otherwise
  hoists the newest major, which does not match SDK 54.
- **`babel-preset-expo` is a devDependency of each app.** npm does not hoist it
  out of `expo/node_modules` in this workspace, and Babel then cannot find it.
- **`expo-file-system` is imported from `expo-file-system/legacy`** (rider). The
  default export in SDK 54 is the new File/Directory API; the old functions
  throw at runtime.

---

## Metro (monorepo)

As of SDK 52+, Expo configures Metro for monorepos **automatically** — no manual `watchFolders`/`resolver` overrides needed. `apps/client/metro.config.js` and `apps/rider/metro.config.js` are now just:

```js
const { getDefaultConfig } = require('expo/metro-config');
const config = getDefaultConfig(__dirname);
module.exports = config;
```

This used to have a manual monorepo override (`config.watchFolders = [monorepoRoot]` + `resolver.nodeModulesPaths` + `resolver.disableHierarchicalLookup`) — that was correct advice for pre-SDK-52 projects, but `expo-doctor` correctly flags it as stale on SDK 53: `"watchFolders" does not contain all entries from Expo's defaults`. Removed per Expo's own current monorepo guide.

The client config also used to have a `resolver.extraNodeModules` mapping for `@react-native/virtualized-lists`, added specifically to fix the `Unable to resolve @react-native/virtualized-lists` error below. SDK 52+'s automatic config is supposed to handle this resolution correctly on its own — but since that error was real and previously encountered, **verify locally** (`npx expo start --dev-client --clear`, confirm the app actually loads) before trusting the simplified config for an EAS build. If that error resurfaces, the fix is to re-add just the `extraNodeModules` block, not the full legacy override.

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

## App updates: minimum version and Play in-app updates

Three layers, from lightest to strongest:

- **OTA (`eas update`):** JS-only fixes, applied silently on the next launch.
  An OTA reaches only installs whose runtime matches, and the runtime is the
  app version (`runtimeVersion.policy: appVersion`). Main is on 1.1.0, so
  1.0.0 installs only get OTAs published from a 1.0.0 branch, for example
  `hotfix/rider-1.0.0-remit-account`.
- **Optional store update** (`lib/storeUpdate.js`, `expo-in-app-updates`,
  Play Core): when Play has a newer version, the app shows Google's own
  update UI, at launch and when the app returns to the foreground, at most
  once a day per version once dismissed.
  - The client uses the **flexible** flow: it downloads in the background,
    then the library installs it and restarts the app.
  - The rider app uses the **immediate** flow, and only while the rider holds
    no jobs, so a restart never lands mid-delivery.
  - It works only on installs from Play. In dev builds, preview APKs and
    sideloads every call fails, which is treated as "no update".
  - The module is `require`d lazily, so an older dev client without its
    native side doesn't crash.
- **Required update** (portal 0101, `app_min_version(p_app)` →
  `lib/appVersion.js`, `components/UpdateRequiredGate.js`): below the
  portal's `app_versions.min_version` the app shows a blocking "Update
  required" screen. "Update now" starts Play's immediate update, else opens
  the store page. A rider holding a job is never blocked; the check runs
  again later. Raise `min_version` on the portal, with the new version
  already live on Play, before shipping a server change that old builds
  can't handle. `latest_version` exists on the table but the apps don't use
  it; Play decides when the optional update is offered.

## Brand and assets

Official colours (`packages/shared/src/theme.js`) and typography, confirmed against `NodeLink_Brand_Guideline.pdf` (repo root — the actual source of truth; this table is just a copy for quick reference):

| Token | Hex |
|---|---|
| green | `#008751` |
| blue | `#0066FF` |
| orange | `#FF6B00` |
| charcoal | `#1A1A1A` |
| white | `#FFFFFF` |
| lightGray | `#F5F5F5` |
| border | `#E0E0E0` |

Headings/logo: Inter Bold. Body/UI: Inter Regular. Both already set as `fonts.heading`/`fonts.body` in `theme.js`.

Screens import `colors` from `@nodelink/shared`. If buttons look unstyled, the theme file is stale (missing `green` / `charcoal`) or Metro cache is stale.

**Standing pattern, app-wide: `colors.canvas` (`#E6EDE8`, a soft green-tinted neutral) is the screen canvas, `colors.white` is for cards/inputs/rows sitting on top of it.** Went through two iterations: white canvas originally, then `colors.lightGray` (`#F5F5F5`, neutral gray) after white read as too flat, then `colors.canvas` after that — a green-tinted neutral reads as more "on brand" than plain gray. Worth naming plainly: `canvas` is **not** one of the three neutrals your brand guideline explicitly lists (White, Light Gray `#F5F5F5`, Medium Gray `#E0E0E0`) — it's a deliberate, informed extension of the palette (a tint of brand green), not an oversight, but flagged here so it doesn't look like a silent drift from the guideline if that comes up later. `lightGray` still exists and is still used for small internal highlights (e.g. `dropoff.js`'s active-row tint) — just not as the top-level screen background anymore. Exception: the splash screen (`_layout.js` → `styles.splash`) stays white deliberately — the guideline's "place logo on white or very light backgrounds" DO rule is specifically about logo placement, a different context than general screen chrome. Small secondary text (hints, captions) is 13px minimum, not 12 — 12px `colors.muted` on a light background read as too hard to read on-device.

Client assets (`apps/client/assets/`):

| File | Use |
|---|---|
| `icon.png` | Store / launcher (1024², full-bleed — this is fine for the flat icon field, only the adaptive version needs padding) |
| `adaptive-icon-padded.png` | Android adaptive foreground — `icon.png`'s artwork at ~65% of canvas, transparent margin. Wired up as of the icon/splash fix; `adaptive-icon.png` (the old edge-to-edge file) is superseded, still present but unused — don't point `app.json` back at it. |
| `splash-logo.png` | Stacked mark + "NODELINK" wordmark lockup (no tagline in the current logo) — used by the **custom JS splash screen** (`apps/client/app/_layout.js`), NOT the native OS splash config. See "Splash screen" below for why those are two different things now. |
| `logo-mark.png` | Documented as "in-app circular lockup," but currently byte-identical to `icon.png` — i.e. not actually a distinct asset yet. Open question for the brand guideline owner: is `icon.png` itself the official "secondary circular icon for app/WhatsApp profile" the guideline describes, or does a genuinely separate circular badge file exist that hasn't made it into this repo? |
| `brand.png` | Horizontal "NodeLink" wordmark (no tagline) |
| `logo-horizontal.png` | Horizontal wordmark **with** tagline ("We connect, we deliver") — used as the header image on sign-up |
| `rider.png` | Rider glyph (maps later) |
| `marker.png` | Dropoff pin (maps later) |

`app.json`:

- `icon` → `./assets/icon.png`
- `android.adaptiveIcon.foregroundImage` → `./assets/adaptive-icon-padded.png`
- `android.adaptiveIcon.backgroundColor` → `#F5F5F5` (smoke white — the rider app uses `#172033`, which is how the two launcher icons are told apart)
- Splash is configured via the `expo-splash-screen` plugin entry in `plugins`, not a top-level `splash` key — that legacy key stopped reliably working on Android as of SDK 52 (Android 12's own splash system takes over). Plugin config: `{ image: "./assets/adaptive-icon-padded.png", imageWidth: 200, backgroundColor: "#FFFFFF" }` — **icon only, no text.**

### Splash screen — why it's icon-only natively, and where the tagline actually lives

Android 12+'s native splash `image` is not a free-form banner — it's masked exactly like an adaptive icon: content must fit within an inner circle roughly **66% of the icon's total size**, per Android's own published spec. This is true no matter what image you point it at. A full "icon + NodeLink + tagline" lockup put in that slot gets its wordmark clipped off left and right by the mask — this actually happened once, which is how this constraint got confirmed rather than assumed.

So the OS splash config (`app.json`) intentionally uses `adaptive-icon-padded.png` — icon only, already safely padded for exactly this kind of masking, same file the Android launcher icon uses.

The full branded look (icon + "NodeLink" + "We connect, we deliver") comes from `apps/client/app/_layout.js` instead: it calls `SplashScreen.preventAutoHideAsync()` to hold the native splash up, renders a plain white-background screen with `splash-logo.png` centered, hides the native splash once that's painted (`onLayout`), and holds for `MIN_BRANDED_SPLASH_MS` (900ms) before handing off to the real navigator. This is the standard pattern for a rich branded splash on Android — not a workaround, the platform genuinely doesn't support text in the native slot.

Expo has **no** adaptive-icon padding key. Padding is baked into the PNG itself.

Icon / splash / adaptive changes need a **new native build** (`npx expo prebuild --clean --platform android && npx expo run:android`) — `app.json` changes alone don't propagate into an already-generated `android/` folder.

**Dev-client builds don't fully replicate the real splash screen** — this is stated directly in Expo's own docs (true since SDK 52's Android 12 splash changes), not something to debug further if it looks slightly off locally. The accurate test is a release/preview build (EAS).

Notification icon is not done. When needed: white silhouette on transparent 96², not the full-colour lockup.

`LogoMark` (the in-app component) uses `logo-mark.png` + `brand.png`. Do not paint "NodeLink" into the app icon — the guideline is explicit that the icon is the motorcycle/pin mark, not the wordmark.

---

## Client UI (what is implemented)

Flow:

1. Sign in (phone)
2. Verify OTP — real Supabase phone auth, delivered via Termii (see `supabase/README.md` → OTP delivery)
3. Home — Send a package / Receive a package / Track an order / Contact Node Agent (nearest-node contact + realtime chat with the node's agents) / Order history. "Pick up at a node" was removed 2026-09-17 (no such feature exists) — `pickup-at-node.js` is still in the tree, just unrouted from Home.
4. Pickup — real `MapView`, defaults to the customer's saved business address if one's set (else live location via `expo-location`), tap-to-drop-pin to override for just this order, real geofence check + rider count via `nearby_service_node()` (see "Service nodes / rider presence" below)
5. Dropoff — real `MapView`, address search / tap-to-pin / state-selection fallback, dashed straight-line preview to pickup, live distance-based price estimate
6. Confirm — real distance-based estimate, **Confirm and create order** now creates a real `orders` row via `create_order()`
7. Track — dropdown of the customer's orders (direct SELECT on `orders`, RLS-scoped, see "Orders" below), each shown as `reference · shortened dropoff` (`NL-XXXXXXXXXX · 92 Bimbo Akintola, Utako`) + a `MapView` plotting the selected order's pickup→dropoff route (real routed polyline via `places-proxy`'s `directions` action, straight dashed line as fallback) + the status stepper + a "Message your rider" button (rider chat, live — portal `0036`) + a "Call your rider" button (voice call — see "Voice calls"), both shown while the order is an active delivery with an `assigned_rider_id`; still a one-time fetch, no Realtime yet. **`orders.reference` (`NL-XXXXXXXXXX`, unique/not-null) exists as of portal migration 0035** — `maskOrderId()` is now a defensive fallback only. Auto-matched to a rider if one's checked in at the pickup node (see "Orders" → rider matching)

State for the send flow is `apps/client/lib/orderDraft.js` (in-memory only).

**Stack header** — the `(main)` stack uses a **custom header** (`components/StackHeader.js`, wired in `app/(main)/_layout.js` via `screenOptions.header`) instead of the native one. Reason: native-stack ignores `headerStyle.height`, and we want the title sitting lower than the OS default. `HEADER_TOP_MARGIN` (on top of the safe-area inset) is the single knob for how far down every header sits — canvas background, no shadow, bold charcoal title.

- **Chevron** (`‹`) pops one screen — plain `navigation.goBack()`, no confirm.
- **Close (`✕`) top-right** shows only when the current screen is more than one hop from Home (`navigation.getState().index >= 2`, or the stack's first route isn't `index`) — i.e. where the chevron would land mid-flow, not on Home. Tapping it opens a `ConfirmModal` ("Leave this screen? … Okay / Stay"); confirming calls `navigation.popToTop()` back to Home. On a screen one hop above Home the chevron already *is* the way home, so no `✕`.
- `components/ConfirmModal.js` — reusable blocking confirm (RN `<Modal>`, dim backdrop, white card, `Button` pair). Distinct from the toast (transient) and inline errors; caller owns `visible`.
- Screens with `headerShown: false` (Home) are unaffected. The chat `KeyboardAvoidingView` offset (`ChatThread.js`) is tuned to this header's height on iOS.

### Maps (`apps/client/app/(main)/pickup.js`)

Real `react-native-maps` + `expo-location`, confirmed rendering on-device. `expo-location` is pinned in `apps/client/package.json`, and a real Maps SDK for Android key is supplied through `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` (`.env` locally, the EAS environment for cloud builds), which `apps/client/app.config.js` writes into `android.config.googleMaps.apiKey` — it is not committed (restricted to this app's package name + SHA-1 fingerprint in Google Cloud Console — add the EAS build's fingerprint too if you switch off local `expo run:android` builds).

### Business address + customer rating (`clients.address`/`address_lat`/`address_lng`/`rating`)

Portal spec: "Client (customer) app — business address + rating," companion to
migration `0040_client_address_and_rating.sql` — **that migration is not yet
applied**, so none of this works against live data until it lands (adds the
four columns to `clients`, which is mobile-owned — see `supabase/README.md`
→ "Identity" — so this migration belongs in this repo's `supabase/migrations/`
once drafted/confirmed, not a portal-side one).

- **`address` (settable)** — `apps/client/app/(main)/edit-business-address.js`
  is a real `MapView` picker (tap-to-pin / "Use my location", same reverse-geocode
  pattern as `pickup.js`), reachable from a new "Business address" row on
  `profile.js`. Saves via a **direct `clients` table update** scoped to the
  caller's own row (`update({ address, address_lat, address_lng }).eq('id', ...)`)
  — per spec, this is the primary path; if it ever comes back 403/RLS-denied it
  means `clients_update_own` (or the table grant) hasn't been widened to cover
  the new columns yet, not a client bug. `profile.js` refetches on every focus
  (`useFocusEffect`) so a save is reflected immediately on `router.back()`.
- **Used as the default pickup point** — `pickup.js` loads the saved
  address/lat/lng up front and, if set, seeds the pin there instead of GPS
  (still overridable per order via tap-to-pin/"Use my location", same as
  before). `confirm-price.js` sends `draft.pickupLabel` (no longer
  `draft.nodeName || draft.pickupLabel`) as `create_order`'s `p_pickup_label`
  — i.e. the saved address text, not the service node's own name/address.
  `p_pickup_node_id` is unchanged: still whatever `nearby_service_node()`
  resolves for the active pickup point, saved-address-seeded or not — that
  RPC is unrelated to which node's own address gets shown/sent.
- Replaced the old GPS-based "Current address" row (live `expo-location`
  reverse-geocode, display-only, never persisted) on `profile.js` — the
  saved business address supersedes it as the one address concept shown
  there.
- **`rating` (read-only display)** — `components/RatingStars.js` (5-star
  `Icon` glyphs, `colors.orange`, plus the numeric value) shown on a new
  "Rating" row on `profile.js`. Still no editor and no write path — the
  portal writes `clients.rating` (rider-facing, `rider_available_orders().customer_rating`).
  Table-level `select` on `clients` isn't column-restricted the way
  `insert`/`update` are, so a plain `select('..., rating')` should work
  once migration 0040 lands; until then (or for any row with no rating yet)
  `profile.js` falls back to a hardcoded `DEFAULT_RATING = 2`, not real data.

### Dropoff + pricing (`apps/client/app/(main)/dropoff.js`)

A plain scrollable form, not a map screen — address search + suggestion
list (`apps/client/lib/placesProxy.js`, calling the `places-proxy` Edge
Function, NOT Google directly from the client) is the only way to set the
dropoff point here, converging on `applyDropoffPoint()`.

**Every option needs a precise dropoff address/pin — product decision,
2026-09-13.** State-level selection ("Don't know the exact address? Choose a
state instead," resolving to a state centroid via
`packages/shared/src/nigeriaStates.js`) used to be a fallback here; it moved
to `app/(main)/cargo.js`, which nothing links to any more (see "Standard is
NodeSend-only" under the delivery-options section below). Standard now goes
through Dropoff like the other options, with an exact address.

**"Receive a package" pre-fill (2026-09-17).** `draft.orderMode` (`'send'`
default, or `'receive'` — set by Home, `lib/orderDraft.js`) drives a
one-time effect here: when `'receive'`, dropoff address and receiver phone
default to the customer's own saved business address/phone (same
`clients.address*`/`phone` columns `pickup.js`/`confirm-price.js` already
read, just applied to the opposite field), still fully editable, and only
into fields still empty so a resumed draft or an in-flight user edit is
never clobbered. See "Receive a package" flow note below for the rest of
that feature.

Package-type picker (`PACKAGE_TYPES` in `dropoff.js`) offers **Dry / Wet / Fragile** — a single value, not a combination (`orders.package_type`, portal-validated; `fragile` added portal-side, no client-visible pricing effect — `quote_price` is weight/distance/duration only). The `friendlyError` match in `confirm-price.js` keys on `/package_type must be wet/` since the portal text became "wet, dry or fragile".

**Why a server-side proxy instead of calling Google directly (which is how this was first built):** Android's "Android apps" key restriction (package + SHA-1) only works for calls made through Google's native Play Services SDK, which attaches special identifying headers automatically. A plain HTTP call from JS — which is what any client-side Places-autocomplete library does, not specific to one library — never gets those headers attached, so Google sees an anonymous caller and blocks it: `Requests from this Android client application <empty> are blocked`. Confirmed against a real device, not theoretical. The only way to keep the real Places key genuinely restricted is to never ship it to the client at all — same reasoning, same pattern, as `send-sms-hook` for the Termii key. See `supabase/functions/places-proxy/index.ts` for the full writeup and setup steps.

One real difference from `send-sms-hook` worth knowing: `places-proxy` is deployed **with** default JWT verification (no `--no-verify-jwt`) — calls come directly from the app with a real user session, so Supabase's platform rejects unauthenticated requests before the function code even runs. `send-sms-hook` needed that flag because GoTrue calls it with its own signed payload, not a user JWT; this function has no such caller.

The map draws both pins (pickup blue, dropoff green) and a dashed straight-line `Polyline` between them once both exist, auto-fitting the camera to show both (`fitToCoordinates`). **That line is a straight geodesic distance, not a routed road distance** — labeled as such in the estimate card's copy. Drawing an actual road-following route the way Uber/Bolt do uses the **Google Routes API** (`computeRoutes`), already proxied through `places-proxy`'s `directions` action (originally added for `routeDuration.js`'s duration estimate — same call, now also returns `routes.polyline.encodedPolyline`, a Basic-tier field, no SKU bump). `track-order.js` decodes it (`apps/client/lib/polyline.js`, `getRoutePolyline()` in `placesProxy.js`) and draws it as a solid `Polyline`, falling back to a dashed straight geodesic line if directions fails. **Redeploy `places-proxy` after pulling the field-mask change** or the polyline comes back null and every route silently shows the straight-line fallback. Anything else routed still goes through this same proxy pattern, never direct-from-client.

Both paths compute distance from `draft.pickupLat/pickupLng` (haversine, `packages/shared/src/geo.js`) and price via `estimatePriceKobo()` (`packages/shared/src/pricing.js`) — a simple distance-tiered client-side estimate, explicitly not portal-owned yet (see "Not implemented yet"). One unverified assumption worth knowing about: the exact shape of `place.details.location` from the Places API (New) — code defensively handles both `{latitude, longitude}` and `{lat, lng}`, but hasn't been confirmed against a real API response yet.

**Dropoff validation, 2026-09-17: "See price" stays pressable, a toast
explains what's missing.** It used to be `disabled={!ready}` — silently
greyed out until every field was valid, with no indication why. Same call
the removed sign-up privacy-checkbox gate made (toast, not `disabled` — "a
silently-disabled button is worse UX than a live one that explains what's
missing when tapped," see "OTP auth" below): the button is now always
enabled (aside from `quoting`, a genuine transient in-flight state), and
`validationMessage()` returns the first blocking reason in the same
priority order the price-quote effect itself checks — dropoff point,
weight, package type, phone, delivery-option availability, then the quote
itself — shown via `showToast(message, { tone: 'error' })` on tap. The
over-25kg case is checked separately, ahead of this, and opens the cargo
modal instead (see "Cargo cap" under the delivery-options section below)
rather than falling into this toast path, since a plain "could not get a
price yet" message would be a dead end there.

### Receive a package (`apps/client/app/(main)/send-elsewhere.js`, `dropoff.js`, `app/(main)/index.js`) — 2026-09-17

Mirrors Bolt/Uber Connect/Glovo's model: one order shape either way (pickup
node + pickup contact, dropoff + receiver), Send vs. Receive is just which
side the app user is on and which fields get auto-filled. Built as pure
reuse of the existing third-party-pickup flow (`send-elsewhere.js`, see
below) rather than a new screen, since it already decouples "who's
physically at pickup" from "who's paying/initiating" — its own comment says
so directly: everything after that screen only ever cares about
`draft.pickup*`/`senderName`/`senderPhone` values, never how they got set.

- Home has a "Receive a package" row next to "Send a package." Both now
  explicitly set `draft.orderMode` (`'send'`/`'receive'`, `lib/orderDraft.js`)
  before navigating, so a stale mode from an abandoned flow can't leak into
  a new order. "Receive" jumps straight to `send-elsewhere.js` — no GPS
  pickup step, since the customer isn't physically at pickup by definition
  in this flow.
- `send-elsewhere.js` is mode-aware via a small `COPY` table (title/hint/
  contact-hint text only) — the state+node search and pickup-contact fields
  underneath are byte-for-byte the same regardless of mode.
- `dropoff.js` pre-fills for receive mode — see the note under "Dropoff +
  pricing" above.
- One hard architectural constraint that shaped this: NodeLink's rider
  model is node-based, not point-to-point — `pickup.js` enforces that a
  pickup point must be `within_geofence` of a service node, since
  `match_rider_to_order` only ever matches against riders checked in at the
  pickup node. So "receive package" here can't mean "fetch my package from
  anywhere" (true Uber-Connect-style anywhere-pickup) — the package has to
  already be at, or handed to someone at, a service node. No backend/schema
  changes were needed for this MVP as a result — `create_order` takes the
  same params either way.
- Stretch ideas flagged but not built: SMS/push to a non-app sender's phone
  number (no SMS gateway exists in this repo), a node-agent-facing
  "log this drop-off" flow. Both would need a portal request.

### Order history (`apps/client/app/(main)/order-history.js`, `apps/client/lib/orderFormatting.js`) — 2026-09-17

Previously a placeholder stub. Now queries `orders` (RLS-scoped to the
customer, same pattern as `track-order.js`) filtered to
`status IN ('delivered', 'cancelled', 'failed')`, newest first, capped at
50. Each row shows a status badge (**Completed** green/`delivered`,
**Failed**/**Cancelled** orange), the created date, the finished date, and
a "Took Xh Ym" duration between them (reusing `formatRbtDuration`). Tapping
a row deep-links into `track-order.js` (`params: { orderId }`), which
already renders a proper terminal-order view — no separate detail screen
was built.

**No dedicated `delivered_at`/`cancelled_at`/`failed_at` column exists on
`orders`** (checked every migration under `supabase/migrations/` — only
`created_at`/`updated_at`). `updated_at` (set by the `set_orders_updated_at`
trigger on every write) is used as the finished-at proxy instead — safe
here since nothing writes to an order once it's terminal (receiver-phone
edits and cancellation are both already gated to before-terminal states
elsewhere in this app). Worth a real per-status timestamp from the portal if
that assumption ever needs to be exact rather than "close enough."

`orderLabel()`/`formatCreated()` were extracted from `track-order.js` (which
had them as private helpers) into the new `lib/orderFormatting.js`, since
both screens needed identical formatting — `track-order.js` now imports
from there, zero behavior change there.

### Declared package value + GIT cover explainer (`apps/client/lib/packageValue.js`, `dropoff.js`)

New NodeLink policy (2026-09-14): customers must declare the value of any
package worth more than ₦50,000; packages over ₦100,000 will eventually
qualify for optional Goods-in-Transit (GIT) cover at checkout (target
1%–1.5% of declared value) — not built yet, so the app shows an
explanatory modal instead of a real purchase option. Without cover,
liability for loss/damage is capped at whichever is **higher**: a flat
₦20,000, or 5× the delivery fee (confirmed 2026-09-14).
`NodeLink_Customer_Risk_Policy.pdf` v1.0 §5 states a plain 1× instead —
per product decision, disregarded in favor of the figure decided directly
with product; see `lib/packageValue.js`'s comment and the portal request
doc for the full reconciliation. **Client-side only, by necessity,
not choice**: `create_order()`
has no parameter for this at all, and PostgREST hard-rejects an RPC call
carrying an unrecognized parameter name, so `draft.declaredValueNaira`
(`lib/orderDraft.js`) is never sent anywhere — full request drafted in
`supabase/PORTAL_REQUEST_declared_value_and_git_cover.md` (a real
`orders.declared_value_kobo` column + `create_order()` param, and whether
>₦50k enforcement should be server-side — still open).

On `dropoff.js`: an "Under ₦50,000 / Over ₦50,000 — declare value" toggle
(same chip-pair pattern as everything else on this screen) reveals a
plain naira `Field` when the customer says their package is worth more.
Its `onBlur` (same discrete, not-per-keystroke pattern as the weight
field's cargo-threshold check) opens a modal once the entered value
crosses ₦100,000, explaining GIT cover isn't purchasable yet and stating
the concrete cap for that order — `liabilityCapNaira()` in
`lib/packageValue.js` computes `max(LIABILITY_CAP_FLOOR_NAIRA,
LIABILITY_CAP_FEE_MULTIPLIER × delivery fee)` using `draft.quoteKobo` when
a quote already exists (falling back to describing the formula in words,
no number, if it doesn't yet — the quote effect's gate is weight/dropoff/
node only, not phone/type, so a quote is often already there by the time
the customer reaches this section, but not always). `lib/packageValue.js`
also holds `DECLARED_VALUE_THRESHOLD_NAIRA`/`GIT_COVER_THRESHOLD_NAIRA`
and a plain-naira formatter (`formatNaira()` — distinct from this app's
usual `naira(kobo)` helpers, since the customer types a naira figure
directly, not kobo).

**OTP is a related but separate, much bigger policy — its own request
doc, `supabase/PORTAL_REQUEST_otp_delivery_confirmation.md`, nothing built
here.** Delivery only, not pickup; mandatory on every delivery option
before an order can be marked delivered; may later be scoped down to
declared values over ₦50,000, but applies universally for now.
`NodeLink_Customer_Risk_Policy.pdf` v1.0 §3 separately states a pickup-OTP
requirement for high-value declared packages — per product decision,
disregarded, since it conflicts with the delivery-only decision made
directly with product. Genuinely nothing exists for delivery OTP
anywhere — no table, RPC, or rider-app UX, checked across this repo's
migrations and the entire portal doc history. Deliberately not stubbed
client-side either, unlike Cargo/the GIT modal: a fake OTP step with no
server-side verification would look like a real safety feature while
checking nothing, which is worse than not having it yet.

### Customer policy screen + per-order acknowledgement (`apps/client/app/(auth)/policy.js`, `lib/policyGate.js`, `confirm-price.js`)

Two separate gates, both sourced from `NodeLink_Customer_Risk_Policy.pdf`
v1.0 (September 2026) — extracted 2026-09-14, sections 1–6 (its Bolt-Send
comparison in §7 is internal competitive context, not a term customers
need to accept, so it's omitted from the in-app screen).

- **One-time, full-document, scroll-gated — not a checkbox.** Sits between
  login and Home: `app/index.js` (an existing session) and
  `app/(auth)/verify-otp.js` (a fresh sign-in) both resolve their next
  route through `resolvePostAuthRoute()` in `lib/policyGate.js`, which
  returns `/(auth)/policy` instead of `/(main)` until the current
  `POLICY_VERSION` has been accepted. `app/(auth)/policy.js` renders the
  full policy text and only enables "I Agree & Continue" once the
  `ScrollView` reports reaching the bottom (`onScroll` + a fallback
  `onContentSizeChange` check for the case the content already fits
  without scrolling) — deliberately not a checkbox, per product decision:
  a checkbox lets someone tick it without reading; a disabled button until
  scrolled to the end doesn't.
- **Persistence is a hybrid, not a straight column write, because of a
  real ordering problem**: `clients.phone` is `NOT NULL` with no default
  (`20260902100000_core_tables.sql`), and a brand-new signup has no
  `clients` row at all until their first `create_order()` call creates
  one with a real phone — so `acceptPolicy()` can't blindly `upsert`
  without risking a not-null violation on that first acceptance. It
  writes to `expo-secure-store` first (same storage mechanism
  `supabaseClient.js` already uses for the session — no new dependency;
  this is the actual gate `hasAcceptedPolicy()` checks, and always
  works), then best-effort `.update()`s (never inserts) the `clients` row
  if one exists — silently affecting zero rows otherwise, backfilled the
  next time `hasAcceptedPolicy()` runs after that row exists. **`clients`
  is mobile-owned** (`supabase/README.md` → "Identity"), so the two new
  nullable columns (`policy_version`, `policy_accepted_at`) are a migration
  in *this* repo (`20260914000000_clients_policy_acceptance.sql`, not yet
  applied — needs `supabase db push` or equivalent), not a portal request,
  unlike declared-value/GIT/OTP above.
- **Per-order re-affirmation is a checkbox, separately, on
  `confirm-price.js`** — adapted from the policy PDF's §8 ("Short in-app
  checkbox text"; the liability-cap figure inside it is built from
  `lib/packageValue.js`'s constants rather than the PDF's own wording, for
  the same reason as everywhere else the cap appears — see below), same
  visual checkbox pattern `sign-up.js` used to use for its now-removed
  privacy-policy consent row (see "OTP auth" below for why that was
  removed). Gates "Confirm and create order" (`disabled={!policyChecked}`); resets
  every visit since it's local screen state, not drawn from the draft — a
  fresh affirmation per order, not a one-time setting. **Not persisted to
  `create_order()`** — same "no portal column for it yet" story as
  declared value; this is a UI/UX policy control today, not an auditable
  per-order record.

**Three figures in the PDF were deliberately overridden, not adopted**,
since they conflicted with decisions already made directly with product
before the PDF surfaced (2026-09-14) — the PDF is a useful source for
everything else extracted onto the policy screen, but isn't treated as
overriding a prior product decision on these three:
1. **Liability cap multiplier** — PDF §5 says 1× the delivery fee; kept at
   5× (`LIABILITY_CAP_FEE_MULTIPLIER`, `lib/packageValue.js`) everywhere
   the cap is shown (GIT modal, policy screen §5, the checkbox text).
2. **Pickup OTP** — PDF §3 requires it for high-value declared packages;
   disregarded — OTP stays delivery-only, universal, per
   `supabase/PORTAL_REQUEST_otp_delivery_confirmation.md`.
3. **Weight cap** — PDF §1 states 50kg; `CARGO_WEIGHT_THRESHOLD_KG`
   (`lib/deliveryOptions.js`) stays 25kg, matching the portal's 2026-09-13
   engineering spec (which explicitly says the *business* lowered the
   automated-pricing cap from an original 50kg down to 25kg) — the policy
   screen's §1 text says 25kg too, not the PDF's 50kg.

### Delivery options, cargo pricing, dropoff zones (`apps/client/lib/deliveryOptions.js`, `components/DeliveryOptionSheet.js`, `pickup.js`, `dropoff.js`, `confirm-price.js`, `cargo.js`)

Two portal specs, same feature area:
1. "Client (customer) app — delivery options, Scheduled/RBT pricing, dropoff
   zones" (2026-09-12), companion to migrations `0042`-`0044` (applied).
2. "Client (customer) app — Same-day/Standard pricing, cargo weight on every
   option" (2026-09-13), companion to migration `0046` (**drafted, not
   confirmed applied — check with the portal before relying on this against
   production**).

Both are portal-owned; nothing to migrate on this repo's side beyond the
`reverse-geocode` proxy action below.

- **Option picking moved to a bottom sheet on Pickup, not a picker on
  Dropoff.** `components/DeliveryOptionSheet.js` (a `Modal` + row list,
  reused as-is) opens when "Confirm pickup" is tapped (`pickup.js`) —
  picking a row sets `draft.deliveryOption` and navigates on. It's also
  reachable from a "Change" link at the top of Dropoff (same component,
  reopened in place) if the customer wants to switch after arriving there.
  `DELIVERY_OPTIONS` in `lib/deliveryOptions.js` is the single source of
  the four rows; all four are enabled/selectable as of the second spec
  (`SAME_DAY`/`STANDARD` used to render disabled/"coming soon"). Omitting
  `p_delivery_option` on `create_order()` still defaults it to `'INSTANT'`
  server-side, so that path sends nothing new. **Every row states two
  facts explicitly, by product decision (2026-09-13)**: `hint` (a ballpark
  timing promise — Scheduled "2–6 hours", Same-day "3–9 hours", Standard
  "1–2 days"; Instant has none, it's ASAP) and `detail` (the weight/vehicle
  constraint — "Up to 25kg" for the three bike options, "By van / truck —
  any weight" for Standard). The hour/day ranges are
  expectation-setting copy shown before any specific trip is quoted, not a
  hard SLA — Scheduled's real per-trip promise is still the computed
  `rbt_mins`/`latest_arrival_at` shown later on Dropoff/Confirm, which can
  fall outside this range.
- **Standard is NodeSend-only, and bookable in the app (Release B,
  portal 0157/0158).** This replaces the 2026-09-13 "Standard is always a
  cargo trip → `cargo.js`" redirect and the 2026-09-17 "shown but disabled"
  row: `STANDARD.enabled` is `true` again and `cargoRedirectFor()` is gone.
  `create_order` refuses Standard on a Bike and `quote_delivery_options()`
  always returns `required_vehicle_type: 'NODESEND'` for it, so `dropoff.js`
  forces `vehicleType: 'NODESEND'` while it's selected (no fleet choice) and
  requires the package size (length / width / height in cm, `draft.package*Cm`,
  sent through `dimsArgs()` in `lib/interstate.js`). Three routes, decided by
  the Standard row of `quote_delivery_options()`:
  - **Inside a state:** `quote_standard_price()` (with the dimensions), then
    `confirm-price.js` → `create_order` like Same-day.
  - **In-state long haul** (`long_haul` on the row): priced by
    `quote_long_haul_price` (portal 0084 §2), which the app doesn't call yet,
    so Dropoff shows `STANDARD_NOT_BOOKABLE_MESSAGE` instead of a price.
  - **Another state** (`interstate`, portal 0158; 0164–0175, see
    `PORTAL_NOTE_interstate_standard.md`): `fetchInterstateQuote()` in
    `lib/interstate.js`, then `app/(main)/confirm-interstate.js` →
    `create_interstate_order` with `p_dims_source: 'manual'` (the origin host
    re-measures at intake later).
    - **Hosts:** a route joins one origin host to one destination host. The
      quote picks the destination host nearest the drop-off ("Delivered by
      <host>, <town>"), and the origin host nearest the sender: the
      collection address with first mile, else the pickup node. So toggling
      "Host collects from me" (`draft.firstMile`) is a new quote. An address
      no host covers comes back unavailable with the server's own sentence;
      show it as it is.
    - **First mile (0164)** is priced like a Scheduled trip from the
      collection address (the pickup point) to the origin host. The host's
      position only comes back in a quote, so `fetchInterstateQuote()`
      quotes, gets Google's drive address → host (`getRouteDuration`, cached
      per route), and quotes again with `p_collect_distance_m` /
      `p_collect_route_mins`. It returns that `drive`, and Confirm sends the
      same values as `p_first_mile_distance_m` / `p_first_mile_route_mins`
      (`firstMileDriveArgs()`); the server re-checks the price from them.
      When the quote has `first_mile_unavailable_reason`, Dropoff hides the
      option, shows the reason, and switches first mile off. With first
      mile the bus is the first after `first_mile_due_at` ("Collected by …;
      leaves …").
    - **Payment:** cash to the sending host at drop-off, or to its driver at
      collection ("Pay ₦X at <host>"). There is no card for interstate, so
      Track hides `PaymentCard` and the cash-on-delivery banner.
    - **Tracking:** orders have `matching_mode: 'host'`: no rider matching
      (`isHostHandled()`, skipped in `lib/pendingOrders.js`). Status is
      `created` → `in_transit` (loaded on the bus) → `delivered`, and never
      `assigned` / `picked_up`. Track replaces the rider parts (the courier
      card, live location polling, the trip stepper, the pickup photo and
      Rate rider) with `components/InterstateOrderCard.js`. The card reads
      `INTERSTATE_ORDER_COLUMNS` on its own every minute and shows the
      hosts' steps: `host_received_at`, `host_loaded_at` (+ `host_bus_note`),
      `host_arrived_at` and `host_delivered_at`.
    - **Delivery PIN:** it is texted to the receiver only when the parcel
      reaches the receiving host, and the receiver gives it to that host.
    - **Delivery limit:** an interstate order is late after
      `expected_arrival_at` + 2 days (`interstateDeliverBy()`).
    - **Bookings made at a host (0169):** walk-in orders have
      `pickup_node_id = NULL`, `booked_at_host_id` and `source = 'host'`, and
      `pickup_label` is "<host name>, <host address>". Nothing on Track or in
      the order list may assume a pickup node.
  The server marks Standard unavailable, with its own `reason`, while no
  NodeSend driver is active; the sheet shows that like any other closed
  option.
- **Dropoff's form is intentionally minimal, not one long form with every
  field for every option** — dropoff point, weight, package type, and
  receiver phone are the only inputs common to every option. Only Standard
  adds the package size (above); the bike options don't collect dimensions
  — see the cargo-cap bullet below for why that's an acceptable
  simplification, not an oversight. Scheduled additionally shows a
  computed promised-arrival readout; Same-day shows static promise text
  (`promiseTextFor()`: "Arrives today" — the RPC returns no ETA field).
  The package-description field is collapsed behind a "+ Add a note" link
  (`showDescription` state) rather than always shown, for the same
  keep-it-short reason.
- **Quoting branches by option** in `dropoff.js`'s single quote-debounce
  effect (Standard's three routes are above): `SAME_DAY` calls
  `quote_same_day_price(p_package_weight_kg)` — **no duration/distance call
  at all**, flat option base + cargo, no route timing involved; `SCHEDULED`
  calls `quote_scheduled_price(p_duration_seconds, p_package_weight_kg)`;
  `INSTANT` calls `quote_price(...)` unchanged. **The `p_package_weight_kg`
  on the Scheduled call is new and easy to miss** — the 2026-09-13 spec's
  breaking change: without it, `price_kobo` comes back as just the RBT base
  (cargo omitted), and `create_order()` then rejects the confirm for any
  package ≥3.5kg since it always recomputes cargo from the order's real
  `package_weight_kg`. The four-line diff that fixes this is the one part
  of this feature that isn't optional to get right.
- **Confirm — Scheduled is a frozen replay, Same-day re-quotes, Instant
  re-quotes (unchanged).** `confirm-price.js`'s `handleConfirm()` branches
  on `isScheduled` (reuse `draft.scheduledQuote.price_kobo` byte-for-byte,
  no re-quote — the quote is a snapshot; `create_order()` recomputes
  `rbt_base + cargo` server-side and rejects a mismatched `p_price_kobo`)
  vs `isFlatRate` (currently just `SAME_DAY` in practice — re-quote via
  `quote_same_day_price` right before `create_order`, same reasoning as
  Instant's existing re-quote: nothing about flat-rate + cargo pricing is
  time/availability-sensitive the way Instant's is, so there's no
  snapshot rule needed, just consistency). `isFlatRate` covers `STANDARD`
  too: it re-quotes with `quote_standard_price` (plus the dimensions) and
  sends `p_delivery_option: 'STANDARD'` with `p_vehicle_type: 'NODESEND'`.
  Instant sends no `p_delivery_option` at all, unchanged.
- **Cargo cap: strictly over 25kg (2026-09-17, was `>= 25`), an in-place
  modal on Dropoff, not a redirect.** `CARGO_WEIGHT_THRESHOLD_KG`
  (`lib/deliveryOptions.js`) — every quote/create RPC rejects a chargeable
  weight over 25kg (2026-09-13 spec §4); the backend cap is genuinely
  `>25kg` (25.0kg exactly still prices fine per its worked fixtures). Since
  the bike options collect no package dimensions, chargeable weight *is* the
  entered weight (dimensions only ever push it up via
  `max(actual, volumetric)`, never down), so gating client-side with a
  strict `>` on the raw entered value is a complete, accurate proxy for the
  real backend cap — no need to even call a quote RPC to know it'll fail.
  The earlier version of this comparison used `>= 25` as a deliberate
  simplification (a round line for the customer); reversed once it was
  flagged that it blocked a customer typing exactly 25kg from pricing the
  backend would have given them fine. `dropoff.js`'s weight `Field` takes
  an `onBlur` (added to `components/Field.js`, optional, default no-op)
  that now opens `cargoModalVisible` — a `Modal` in place, styled like the
  existing GIT-cover modal — rather than navigating to `/(main)/cargo`, so
  typing a heavy weight doesn't yank the customer off Dropoff; "See price"
  also checks `overCargoLimit` first and opens the same modal instead of
  running its normal validation-toast path (see "Dropoff validation" note
  below), since the quote effect never sets `draft.quoteKobo` at all once
  over the cap, and the generic "could not get a price yet" toast would
  otherwise be a dead end. The modal shows the manual-quote message and a
  "Contact node agent" link scoped to `draft.nodeId` (see the by-node-id
  `contact-agent.js` mode under "Service nodes / rider presence" below —
  same link the Confirm screen now shows for its own equivalent fallback
  error) plus a "Change weight" dismiss. Every `friendlyError`-style mapper in `dropoff.js`/
  `confirm-price.js` still catches the cap's rejection message too, purely
  as defense-in-depth for a re-quote-at-confirm race — in normal use the
  modal means it should never actually fire.
- **`cargo.js` is unreachable (Release B).** It was a stub that handed
  Standard (and, before 2026-09-17, the weight cap) to the node-agent
  contact flow, with the state-level dropoff picker. Nothing routes to it
  since Standard became bookable and the weight cap became an in-place
  modal; it is left in place, not deleted — remove it once Standard has
  been live for a while.
- **`orders.dropoff_zone`** (optional, every option) — a `reverse-geocode`
  action on `places-proxy` (classic Google **Geocoding** API, a different
  product from Places (New) used by the other actions — needs its own
  `GOOGLE_GEOCODING_SERVER_KEY` secret, see `supabase/README.md`) turns
  dropoff lat/lng into a `"Mpape, Abuja"`-style locality string (prefers
  `sublocality`/`neighborhood` over `locality`, since `dropoff_zone` is
  meant to be a neighbourhood, not a full address). `reverseGeocodeZone()`
  in `lib/placesProxy.js` wraps it; `dropoff.js` calls it in its own effect
  (independent of the price-quote effect and its weight/phone gating —
  it's just metadata) the moment a dropoff point is set, storing the result
  as `draft.dropoffZone`. `confirm-price.js` sends it as `p_dropoff_zone`
  only when non-null — nullable by design, a failed lookup just means the
  order doesn't get zone-based rider-matching priority or the
  under-served-zone incentive, never blocks order creation.
- **Not built this pass, by product decision**: package dimensions
  (L/W/H cm) input. All four quote RPCs and `create_order()` accept optional
  `p_length_cm`/`p_width_cm`/`p_height_cm` for volumetric pricing (bulky-but-
  light packages charged by volume, not scale weight) — every call in this
  app simply omits them, so every quote/order comes back with
  `dimensions_missing: true`, a normal supported path per the spec, not an
  error. Revisit if bulky-item pricing accuracy becomes a real pain point;
  seeded a first-pass AR/on-device-ML approach was independently scoped and
  rejected as far too heavy an investment for this — see conversation
  history around 2026-09-13 if that comes up again.

### Distance charge, opening hours and night rules (`apps/client/lib/routeDuration.js`, `lib/openingHours.js`, `dropoff.js`, `confirm-price.js`, `components/FindingRiderCard.js`, `components/ChooseRiderPanel.js`; rider `lib/openingHours.js`, `lib/orders.js`, `app/(main)/jobs.js`, `components/JobCard.js`) — 2026-10-08

Four portal notes, all live on production since 2026-10-08, copied into
`supabase/`:
1. `PORTAL_NOTE_distance_charge_scheduled_same_day_nodesend.md` (migration `0104`).
2. `PORTAL_NOTE_opening_hours_and_night_surge.md` (`0105`).
3. `PORTAL_NOTE_instant_arrival_and_night_acceptance.md` (`0106`).
4. `PORTAL_REPLY_opening_hours_status_and_reasons.md` (`0107`).

Every rate, included distance and clock time below is a server setting.
**Nothing here is hard-coded in the apps, and must not be.** Not yet run on
a device.

- **Scheduled and Same-day are no longer distance-free (0104).** Both add a
  per-km charge past the included km, and Nodesend adds a per-km vehicle
  charge on every option. `distanceQuoteArgs(draft)` in
  `lib/routeDuration.js` builds the four trip arguments
  (`p_pickup_node_id`, `p_dropoff_lat`, `p_dropoff_lng`,
  `p_distance_meters`) and is spread into `quote_scheduled_price` /
  `quote_same_day_price` on Dropoff and into the flat-rate re-quote on
  Confirm. `createOrderDistanceArg(draft)` sends the same
  `p_distance_meters` to `create_order()`, for Instant too. **The quote and
  `create_order()` must be given the same number**, or the server refuses
  the order for a price mismatch — that is why both come from
  `draft.routeDistanceMeters`, the single route lookup Dropoff already does.
  When that lookup failed the distance is left out of both and the server
  charges on the straight line × 1.3. This supersedes the older notes above
  that describe Same-day as flat-rate with no route input.
- **Night surge on Instant (0105).** `quote_price_details()` now carries
  `night_surge_kobo`; when it is above 0, Dropoff's estimate note and
  Confirm's price card say "Includes a night charge of ₦…". The total
  already includes it.
- **Confirm re-checks before creating the order.** `handleConfirm()` calls
  `quote_delivery_options()` again and stops with the server's `reason` if
  the chosen option has closed while the screen was open (not fatal if the
  check itself fails; `create_order()` applies the same rules). It also
  stops when the fresh Instant/Same-day price differs from the one on
  screen: it patches `draft.quoteKobo` (and `quoteDetails`) and asks the
  customer to confirm the new total, instead of charging a price they have
  not seen. Scheduled keeps its frozen quote and is not re-priced.
- **Show `reason` as it comes; never match on its text.** Which options can
  be chosen is the `available` column. Since 0106 Instant can come back
  unavailable before closing (order time + drive time must end before
  closing), so keep sending `p_duration_seconds` to
  `quote_delivery_options()` and never offer Instant on the price alone.
  `confirm-price.js`'s `friendlyError()` strips the `create_order:` prefix
  from refusals it does not recognise.
- **`lib/openingHours.js` (one copy per app).** `fetchOpeningHoursStatus()`
  wraps `opening_hours_status()`; `useOpeningHours(enabled)` fetches when
  the screen opens and again just after the next closing or opening passes,
  counted from the server's `server_time`, not the phone clock.
  `formatOpeningTime()` prints Lagos time. `closesAt`/`reopensAt` are null
  for the demo accounts and when the owner keeps NodeLink open all night;
  a failed call returns null and the screens behave as if open. The status
  describes Instant, Scheduled and Same-day only — Standard is never closed.
- **Customer waiting card while closed.** `FindingRiderCard` switches to
  "We're closed for the night", says when the order will be offered to
  riders again, and hides the search status, "Search again now" and the
  "Want it picked up sooner?" options (extra for the rider, choose a rider
  yourself) — product decision 2026-10-08, since neither can get the order
  picked up before reopening. The server re-offers waiting automatic orders
  at opening by itself; manual-matching orders are not re-offered.
- **Choosing a rider while closed.** `ChooseRiderPanel` replaces the rider
  list with the reopening time and stops polling it.
  `customer_choose_rider` refuses with hint `night_closed`;
  `mapChoiceError()` in `lib/riderChoice.js` now takes the whole error
  object and keys on that hint (code `night_closed`, server message shown).
- **Rider app.** `rider_accept_order` refuses in the closed hours with hint
  `night_closed`; `toAcceptError()` maps it to code `NIGHT_CLOSED` and shows
  the server's message. It is **not** a decline — none of the three accept
  paths (offer modal, Jobs tab, active job) sends `rider_reject_order` on a
  failed accept. Any other unrecognised refusal now also has its
  `rider_accept_order:` prefix stripped. `rider_available_orders()` still
  lists jobs left over at closing, so the Jobs tab passes `closedUntil` to
  `JobCard` for every job that is not Standard. **The claim button is left
  live on purpose**: the mark is a courtesy, a stale or wrong status must
  never block a rider, and the server decides.
- **Testing.** The demo accounts are exempt from every clock rule (the
  surge still applies to them), so the closed-hours screens can only be
  seen with a real account during the Lagos closed hours.

Same day, unrelated to the rules above: the Scheduled row's picker hint is
"2–6 hours" (was "3–6"), and the Play Store reviewer steps in
`supabase/PORTAL_REPLY_play_store_readiness.md` §4 were rewritten from the
real screen and button labels, with the demo drop-off now in Lagos. The demo
rider PIN stays out of the repo.

### Chat (`apps/client/lib/chat.js`, `components/ChatThread.js`)

Two conversations, one engine:

- **Customer ↔ node agent** — `node-chat.js`, reached from `contact-agent.js`
  → "Message the node agent" (`nodeId` + `nodeName`). **Live.**
- **Customer ↔ rider** — `rider-chat.js`, reached from `track-order.js` →
  "Message your rider" (shown while the order is an active delivery with an
  `assigned_rider_id`; passes `orderId`). **Live** as of portal migration
  `0036` — see below.

Shared design (`lib/chat.js`):

- Portal backend: `chat_threads` / `chat_messages`, RLS-gated, delivered over
  Supabase Realtime `postgres_changes`. Tables 401 for anon, RPCs `42501` —
  proper RLS, unlike `orders`.
- Identity is the existing customer session (`auth.uid()` = `clients.id`) —
  no new auth. Realtime needs the JWT on the socket: `useChatThread` calls
  `supabase.realtime.setAuth(session.access_token)` after `getSession()`
  because it isn't always picked up automatically.
- **Writes go through RPCs only** (`chat_messages` has no insert grant):
  `chat_send_message(p_thread_id, p_body)` (body 1–4000, server-validated),
  `chat_mark_read(p_thread_id)`. History is a direct `select` on
  `chat_messages`. Sending appends the returned row optimistically;
  `upsertMessage` dedupes by `id` when the realtime echo lands. `sender_role
  = 'customer'` renders as the outgoing bubble.
- `useChatThread(open)` does the orchestration (open → history → subscribe →
  send) and returns everything `ChatThread` needs — spread it:
  `<ChatThread {...chat} />`. The composer callback is keyed **`onSend`**
  (not `send`) precisely so the spread wires it. `ChatThread` is the
  presentational list + composer.
- Per-conversation differences are just the `open` function and the
  `starters` prop — prewritten opener lines shown as tappable pills on a
  fresh thread (empty, not loading/stub/error); tapping one sends it.
  `node-chat.js` / `rider-chat.js` each define their own `STARTERS`.
- Background: `components/ChatBackground.js` — a WhatsApp-style tiled doodle
  wallpaper (delivery motifs in faint brand green over `colors.canvas`), one
  `<Svg>` with a `<Pattern>` fill, absolutely behind the message list.
  **This is why `react-native-svg` (`15.11.2`, `expo install`ed) is a
  dependency** — a native module, so a dev-client rebuild is needed, not
  just a Metro reload. Parameterized (`baseColor`/`inkColor`/`inkOpacity`/
  `patternId`, all defaulting to the original chat look) so `CallOverlay.js`
  reuses the exact same motifs, re-tinted — a deep forest green
  (`CALL_BG = '#1F3D2C'`) with white ink, replacing the call screen's old
  flat `colors.charcoal`. Deliberately a step *lighter* than that but still
  far *darker* than chat's near-white canvas, so the call screen's existing
  white text/icon controls needed no contrast changes. Distinct
  `patternId` per screen (`nl-doodles` / `nl-doodles-call`) since
  `CallOverlay` can be mounted above a chat screen simultaneously (it
  renders above the router via `<CallProvider>`) — avoids two `<Pattern>`s
  sharing one id in the same tree.

**Node chat:** `chat_open_thread(p_node_id, p_order_id?)` — one thread per
(customer, node), a shared node inbox, any agent at that node can reply.
`chat_my_threads()` exists for a future "my conversations" list — unused.

**Rider chat — LIVE.** Portal migration `0036_rider_client_chat.sql` (applied
2026-09-10, verified — `chat_open_rider_thread` + the rewritten write RPCs all
resolve). It extends the node-agent chat tables with a second thread
`kind = 'rider'` (one per order, keyed on `order_id`, participants = the
order's customer + its `assigned_rider_id`) and a third `sender_role = 'rider'`.
The write RPCs (`chat_send_message` / `chat_mark_read` /
`chat_send_voice_message` / `chat_send_file_message`) and both storage buckets
were rewritten to resolve the rider role, so **the whole `lib/chat.js` engine
is reused verbatim** — the only rider-specific call is
`chat_open_rider_thread(p_order_id)`. It's gated to `ACTIVE_DELIVERY_STATUSES`
server-side (same gate as `call_ring` / `order_assigned_rider`), so
`openRiderThread` maps its raised errors via `friendlyRiderThreadError`, and
the "Message your rider" entry points only show for those statuses.
`RIDER_CHAT_ENABLED` (`lib/chat.js`) is `true`. `rider-chat.js` fetches the
rider name via `order_assigned_rider` for the incoming bubbles.

Full round-trip still needs the **rider app** to open/send as the `rider` role
(other team) — the client half is done and tested against the schema.

**Retention / read-only — portal migration `0037_order_comms_retention.sql`
(applied 2026-09-10).** After an order reaches a terminal status the rider
thread is **read-only for 7 days**, then `purge_expired_order_comms()` (daily
cron, pending pg_cron) deletes the thread + messages + `chat-voice` /
`chat-files` objects + the order's `calls` / `call_signals`. Client handling
(all built):

- **Live delivery** → "Message your rider" on Track, full read/write.
- **Finished, ≤ 7 days** → "View conversation with rider" on Track (passes
  `closed=1`). `openRiderThread(orderId, { closed: true })` returns the
  transcript; `useChatThread` skips `chat_mark_read` (it rejects with
  `this delivery is closed`); `ChatThread` shows a "conversation closed"
  banner and hides the composer. A `this delivery is closed` error from any
  send RPC also flips `closed` on (covers a mid-session status change).
- **After the purge** → `chat_open_rider_thread` raises
  `this conversation is no longer available`; `friendlyRiderThreadError`
  maps it and `ChatThread` renders the error state.
- Markers matched as substrings: `CLOSED_MARKER` / `PURGED_MARKER` in
  `lib/chat.js`.

Other 0036/0037 notes:

- **`chat_send_message` 4000-char cap** — restored in 0036 (`message too
  long (max 4000)`), matches the client's `MAX_BODY`.
- No new-message push (Realtime-only, like node chat and the 0033 voice
  path) — an `AFTER INSERT` trigger → Edge Function if wanted for launch.
- Rider reassignment repoints `rider_id`; old messages stay visible to the
  new rider (portal's documented tradeoff — fine, useful handoff context).
- Node-agent threads have a **separate lifetime** — not purged with the
  order.
- `chat_my_threads()` gained columns (`kind`, `rider_id`, `rider_name`,
  `order_reference`; `node_id`/`node_name` now nullable) — the client
  doesn't call it, no impact.

**Performance fixes, 2026-09-17.** A conversation got noticeably slower the
longer it ran (especially with photos), for a few compounding reasons, all
addressed:

1. `fetchHistory()` had no `.limit()` — it loaded the *entire* thread every
   time the screen opened. Now capped to the most recent 50 messages
   (`HISTORY_PAGE_SIZE`, `lib/chat.js`): descending + limit to actually get
   the newest N, then reversed back to chronological order. No "load earlier
   messages" affordance yet — a real gap for a very long-running thread, but
   the common case (a delivery's chat, a node conversation) stays well under
   the cap.
2. `ChatThread.js`'s `Bubble` wasn't memoized, and its `FlatList`'s
   `renderItem` was defined inline — so every re-render of `ChatThread`
   re-rendered every mounted bubble, including the async signed-URL work
   inside `VoiceBubble`/`FileBubble`. `ChatThread` re-renders on every
   composer keystroke, and — the big one — every ~200ms tick of
   `useVoiceRecorder`'s polled `elapsedMs` (`expo-audio`'s
   `useAudioRecorderState(recorder, 200)`, `lib/voiceNote.js`), meaning the
   whole message list re-rendered 5×/second while recording a voice note.
   Fixed by wrapping `Bubble` in `React.memo` and pulling the `FlatList` out
   into its own memoized `MessageList` component — since `messages`/
   `incomingLabel` are referentially stable across those re-renders, React
   now bails out of re-rendering the list entirely except when a message
   actually arrives or changes.
3. `upsertMessage()` and `FileBubble`'s eager on-mount image-loading are
   both now implicitly bounded by the same 50-message cap from (1); left
   as-is rather than adding extra complexity (viewport-based lazy loading,
   incremental re-sort) for uncertain marginal benefit at this history size.

### Voice calls (`apps/client/lib/calls.js`, `lib/rtc/*`, `lib/callController.js`, `lib/callContext.js`)

Live customer↔rider audio on an active order. **In-app WebRTC**, not phone
calls — media is a direct phone-to-phone Opus stream (~0.4 MB/min total, the
user's own mobile data), relayed through Cloudflare TURN only when NAT
traversal fails. **Recurring cost to NodeLink ≈ $0.** Signaling reuses the
exact Supabase Realtime + SECURITY DEFINER RPC pattern chat uses.

Backend is **portal-owned** — migration `0033_rider_client_calls.sql`
(`calls`, `call_signals`, `device_tokens`; `call_ring` / `call_accept` /
`call_decline` / `call_cancel` / `call_connected` / `call_hangup` /
`call_signal` RPCs; `register_device_token`; `expire_stale_calls` sweeper),
the `POST/GET /api/rtc/ice` TURN-credential route, and the `call-notify` edge
function. No feature flag in the app — it calls the RPCs directly.

**Architecture** (mirrors chat's layering):

- `packages/shared/src/calls.js` — **pure**, no imports. `callReducer` state
  machine, `CALL_STATUS` / `SIGNAL_KIND` / `CALL_PHASE`, `RING_TIMEOUT_MS`.
  The one piece the rider app will run verbatim.
- `apps/client/lib/calls.js` — RPC wrappers + RLS-scoped `fetchCall` /
  `fetchSignals` selects.
- `apps/client/lib/rtc/ice.js` — `getIceServers()`, GETs
  `EXPO_PUBLIC_RTC_ICE_URL` with the Supabase access token; falls back to
  public STUN (no relay) if unset/unreachable.
- `apps/client/lib/rtc/peer.js` — audio-only `RTCPeerConnection` wrapper,
  Opus SDP munge (`usedtx=1;maxaveragebitrate=24000`), `detectRelayUsed`
  via `getStats()`.
- `apps/client/lib/rtc/signaling.js` — the two per-call channels: `calls`
  row (UPDATE, source of truth) + `call_signals` (INSERT, backlog drained
  first, own-role rows ignored).
- `apps/client/lib/callController.js` — `useCallController()`, binds the
  reducer + peer + channels + 45s ring timers + `InCallManager` audio route.
  Outgoing ringback uses `ringback: '_DEFAULT_'`, not `'_DTMF_'` — the
  latter plays through Android's `ToneGenerator`
  (`TONE_CDMA_NETWORK_USA_RINGBACK`), an OS-level tone confirmed
  loud-then-fading on real devices (a decaying envelope baked into that
  specific tone definition, not an app bug — the native module calls
  `tg.startTone()` exactly once, no app-side loop). `'_DEFAULT_'` plays
  through a real looping `MediaPlayer` instead, same stable-volume
  mechanism the incoming side already uses (`startRingtone('_DEFAULT_')`).
  If a dedicated ringback *sound* (rather than the device's own ringtone
  melody looping) is ever wanted, the real fix is bundling a custom
  `incallmanager_ringback` audio asset and using `'_BUNDLE_'` — not going
  back to `'_DTMF_'`.
- `apps/client/lib/callContext.js` — `<CallProvider>` (mounted in
  `app/_layout.js` above the router) owns the app-wide incoming-call
  subscription (`calls` INSERT, `customer_id=eq.<uid>`) and renders
  `components/CallOverlay.js`. `components/CallButton.js` ("Call your rider")
  sits on `track-order.js`, shown for `assigned`/`picked_up`/`in_transit`
  orders with a rider.

**Native deps** (dev build required, same as when `react-native-svg` landed):
`react-native-webrtc` + `@config-plugins/react-native-webrtc`,
`react-native-incall-manager`. `app.json`: webrtc config plugin, Android
`MODIFY_AUDIO_SETTINGS`, iOS `UIBackgroundModes: ["audio"]`.

**SCOPE OF THIS PASS — foreground only, client side only.**

- A call connects only while **both apps are open**. The callee discovers an
  incoming call via the Realtime `calls` INSERT subscription — no wake from
  a killed/backgrounded phone.
- **Deferred follow-up** (spec §4.2–4.4): `react-native-callkeep`,
  `react-native-voip-push-notification`, `@react-native-firebase/messaging`,
  the `push.js` token-registration path, iOS PushKit + CallKit wiring, the
  Android data-only FCM + `displayIncomingCall` handler, and the
  APNs `.p8` / `FCM_SERVICE_ACCOUNT_JSON` secrets. Needs a fresh EAS build
  to test at all. `register_device_token` is wired (`kind: 'expo'`) but
  nothing calls it yet. **Portal request drafted 2026-09-14**:
  `supabase/PORTAL_REQUEST_call_push_notifications.md` — the backend half
  of this (real `apns_voip`/`fcm` token kinds, a confirmed working
  `call-notify`, credentials) has to land before any of the client-side
  native work above can actually wake a phone; nothing here is
  client-buildable in isolation.
- **Rider side not built** — the rider app has no finished auth session
  (see "Rider matching" → Still open). So there is currently **no way to
  place the other end of a real call**; the client half is written, compiles,
  and is ready to connect when the rider app can call `call_ring` /
  `call_signal` as the `rider` role. The shared reducer is the mirror point.

**Backend verified live** (2026-09-10, anon probe against `/rest/v1/rpc/*` —
each returned `42501 permission denied`, i.e. the function exists and is
`authenticated`-only): `call_ring(p_order_id)`, `call_accept(p_call_id)`,
`call_decline(p_call_id)`, `call_cancel(p_call_id)`,
`call_connected(p_call_id, p_relay_used)`, `call_hangup(p_call_id, p_reason)`,
`call_signal(p_call_id, p_kind, p_payload)`,
`register_device_token(p_token, p_platform, p_kind, p_app)`. Tables `calls` /
`call_signals` / `device_tokens` exist. **Param names in `lib/calls.js` match.**

**Open questions for the portal thread** (item 1 below is now a confirmed
blocker — no live call gets a TURN relay until it's fixed; the rest are
non-blocking):

1. **`/api/rtc/ice` is redirected to `/login` before it ever runs — root
   cause found, request sent (`supabase/PORTAL_REQUEST_rtc_ice_middleware_redirect.md`).**
   Not a method mismatch after all: `nodelink-portal/middleware.ts` gates
   nearly every route on the portal's own *cookie*-based session, and
   `/api/rtc/ice` isn't in its `PUBLIC_PATH_PREFIXES` allowlist — so a
   mobile request (bearer token, no portal cookie) gets 307-redirected to
   the HTML `/login` page before `route.ts`'s own (correct) bearer-token
   check ever runs. `fetch()` follows the redirect, then `res.json()` on
   that HTML page is exactly the `[rtc/ice] falling back to public STUN
   (no relay): JSON Parse error: Unexpected character: <` warning seen on
   every real call. Confirmed live: call rings, rider accepts, client
   shows connecting → "connected," but no audio either direction and the
   elapsed timer never starts (it only starts on `pc.connectionState ===
   'connected'`, `callController.js:240`, which a STUN-only, no-relay
   connection between two real devices generally can't reach). Fix is a
   one-line allowlist addition — see the request doc for the exact diff
   and a curl repro/verification. `route.ts` also only exports `POST` (no
   `GET`) — separately noted in the same doc, but needs no client change:
   `lib/rtc/ice.js` already retries `GET → POST` on a 405.
2. `call_ring` / `call_connected` return shape (row vs `table(...)`) — can't
   see it from an anon probe; `lib/calls.js` unwraps defensively either way.
3. Whether `register_device_token` accepts `kind='expo'` (vs only
   `fcm`/`apns_voip`) — matters for the deferred push work, not now.
4. Rider `auth_user_id` backfill — `call-notify` targets the rider push by
   `riders.auth_user_id`, often null per portal 0027. Confirm before relying
   on rider-side push in the follow-up.

**Rider identity for the call UI** — the portal shipped
`order_assigned_rider(p_order_id)` (migration 0034, verified live): array of
0/1 row with `rider_id`, `name` (nullable → fall back to "Your rider"),
`bike_make` / `bike_model` / `plate_number`, `service_node_id`, `status`.
Returns a row only while the order is `assigned`/`picked_up`/`in_transit`,
no phone number by design. Wired: `fetchAssignedRider()` in `lib/calls.js`,
loaded by `callController` on `startCall` / `onIncoming`, shown in
`CallOverlay` (name + "make model · plate"). Track Order does **not** show a
rider card yet — separate follow-up.

### Background/lock-screen incoming calls (`apps/client/index.js`, `lib/push.js`, `lib/callKeep.js`, `lib/incomingCallNotification.js`, `lib/callContext.js`, `lib/callController.js`)

Android only (2026-09-14 product decision — iOS needs PushKit/CallKit
entitlements and its own credentials, not started). This is the "deferred
follow-up" from the Voice calls section above, now built — a WhatsApp-style
incoming call: the app comes to the foreground, shows over the lock screen
or another app, and rings, even backgrounded or killed. Backend half:
`supabase/PORTAL_REQUEST_call_push_notifications.md` + the portal's reply
(`0047_call_notify_trigger.sql`) — `call_ring()` now fires `call-notify`
automatically via a DB trigger, no client-side call.

**Root cause this replaces**: the old incoming-call path was purely a
Supabase Realtime subscription, which only runs while the app's JS is
alive — confirmed dead code when backgrounded, not a "maybe." Also
explains "no incoming sound" turning out to be **two separate bugs**, not
one: `InCallManager.startRingtone()` silently no-ops if the phone's Ring
volume stream (not media volume) is at 0 (`android/.../InCallManagerModule.java`
line ~1068, `if (audioManager.getStreamVolume(STREAM_RING) == 0) return;`)
— a device setting, not a code fix; and separately, the whole ringtone call
was unreachable at all once backgrounded, which is what this section fixes.

**Three native libraries, not two** — checked directly against
`react-native-callkeep`'s own Android source before writing anything
against it, since its README undersold this: in "self-managed" mode (the
only realistic option for a non-telephony app — the alternative,
`ConnectionService`'s "managed" mode, is effectively restricted to actual
carrier/default-dialer apps), `VoiceConnectionService.onCreateIncomingConnection`
draws **no UI of its own at all**. It fires a `showIncomingCallUi` event and
the README says outright: "you must show an incoming call UI... a high
priority notification." So:

- **`@react-native-firebase/app` + `/messaging`** (`26.4.0`, pinned to what
  their own peer deps declare for `expo: '>=47.0.0'`) — receives the FCM
  data-only message in the background/killed state via
  `setBackgroundMessageHandler`, registered in the new root `index.js`
  (package.json's `"main"` changed from `"expo-router/entry"` to
  `"./index.js"`, which itself just does `import 'expo-router/entry'`
  after registering the handlers — both Firebase's and notifee's
  background handlers *must* be registered at this true top level, before
  the app itself registers, or a message/action that arrives while
  killed has nowhere to be caught).
- **`react-native-callkeep`** (`4.3.16`, matched via
  `@config-plugins/react-native-callkeep@11.0.0` — confirmed by
  downloading the actual npm tarball and reading its bundled README's
  compatibility table cross-referenced against real `peerDependencies`,
  since two different published versions of that README disagreed with
  each other; the `peerDependencies` field is what's authoritative, not
  the prose) — the Telecom/`ConnectionService` bookkeeping layer: Bluetooth
  answer/decline, audio focus, call log, volume-key mute. `lib/callKeep.js`
  wraps `RNCallKeep.setup({ android: { selfManaged: true } })` +
  `registerPhoneAccount()`, idempotent (`setupCallKeep()`, safe to call
  from multiple entry points). Deliberately **no** `foregroundService`
  option set — the library's own README warns this doubles up with a
  second sticky notification on top of the one below.
- **`@notifee/react-native`** (`^9.1.8`) — the piece that actually gets the
  app "onto the device header" per the ask: a high-`AndroidImportance`,
  `AndroidCategory.CALL` notification with a `fullScreenAction` is what
  Android will actually launch full-screen over the lock screen for (the
  same OS mechanism an alarm clock uses — not a trick, a notification
  category), built in `lib/incomingCallNotification.js`. Its default
  ringtone sound satisfies "any default sound is okay" (2026-09-14) — no
  custom NodeLink jingle, so no Android per-app-ringtone friction to deal
  with (`ConnectionService` leans toward the user's phone-wide ringtone by
  design; a custom one is real extra scope, skipped since it wasn't asked
  for).

**The single-funnel design** — every answer/decline path (the in-app
Accept/Decline buttons, a Bluetooth headset button, Android Auto, or the
notification's own Answer/Decline actions) ends up calling into
**CallKeep** (`RNCallKeep.answerIncomingCall()`/`rejectCall()`), never
around it. That's deliberate: it means there's exactly one place —
`callContext.js`'s `answerCall`/`endCall` `RNCallKeep.addEventListener`
handlers — responsible for actually driving accept/decline, regardless of
which of those four paths triggered it. Confirmed directly against
`VoiceConnection.java`'s `_onAnswer()` that calling `answerIncomingCall()`
programmatically **does** fire the same native `answerCall` event back to
JS (`sendCallRequestToActivity(ACTION_ANSWER_CALL, ...)`, guarded by an
`answered` boolean so it only ever fires once) — not a side-channel that
bypasses the funnel.

**Cold-start reconciliation — the actual hard part.** A call can be
answered before this app's JS has ever run in this session at all (killed,
woken only by the FCM background handler). `RNCallKeep.getInitialEvents()`
is CallKeep's own mechanism for this: it buffers `answerCall`/`endCall`
events that fire before any JS listener exists, and replays them once
`callContext.js` calls it (right after registering listeners, on mount).
But replaying the event alone isn't enough — the existing `callReducer`
(`packages/shared/src/calls.js`) has no phase for "accepted, but this
session never saw it ringing." `callController.js` gained
**`resumeCall(call)`** for this: the same two dispatches `accept()` already
uses (`INCOMING` then `ACCEPT_LOCAL`, jumping straight to `CONNECTING`),
skipping the ringtone/ring-timer since there was never an in-JS ringing
phase to show, and only calling `callAccept()` itself if the row is still
`ringing` (i.e. nothing already flipped it via the RPC-only fallback path
below) — safe to call speculatively. `callContext.js` also runs a
**catch-up query** (`calls` where `customer_id = uid` and status in
ringing/accepted/connected, most recent) on mount *and* on every
`AppState` transition to `active` — the general-purpose safety net
covering every gap the specific event-replay path might still miss (a
missed Realtime event, the app merely backgrounded—not killed—when
answered so Realtime never delivered the UPDATE, etc.), not just the
cold-start-from-killed case.

**The RPC-only fallback** — `resolveAndEnd()`/part of `resolveAndAnswer()`
in `callContext.js`: if an answer/end event arrives for a call this JS
session's `controller` has no local state for at all (declined from the
notification before the app ever opened, say), there's nothing to tear
down in the UI — it just calls `fetchCall()` to check the row's current
status and issues the matching RPC (`callDecline`/`callHangup`) directly,
bypassing the controller entirely. This is the one path that talks to
`lib/calls.js` without going through `useCallController()` at all, by
necessity — there's no mounted call state to route through yet.

**Permissions** — `lib/permissions.js`'s existing "ask once from Home"
bundle gained `notifee.requestPermission()` (covers Android 13+'s
`POST_NOTIFICATIONS` in one cross-platform call, rather than a separate
`PermissionsAndroid` request just for this). `app.json`'s Android
`permissions` array gained `POST_NOTIFICATIONS`, `USE_FULL_SCREEN_INTENT`,
`WAKE_LOCK`, and `READ_CALL_LOG` (the last one specifically because
`react-native-callkeep`'s README calls out self-managed mode as requiring
it — the `@config-plugins/react-native-callkeep` plugin does *not* add it
automatically, only `BIND_TELECOM_CONNECTION_SERVICE`/`FOREGROUND_SERVICE`/
`READ_PHONE_STATE`/`CALL_PHONE`, confirmed by reading the plugin's actual
compiled source, not assumed from its docs).

**`google-services.json`** — placed at `apps/client/google-services.json`
(one Firebase project, "NodeLink", covers both `ng.nodelink.client` and
`ng.nodelink.rider` in a single file — the Android Gradle plugin picks the
right entry by package name at build time), referenced via `app.json`'s
new `android.googleServicesFile`. Removed from `.gitignore` — it was
leftover Expo-scaffold boilerplate grouped with genuinely sensitive files
(`*.jks`/`*.p12`/`*.key`/`*.mobileprovision`), but the file itself carries
no privileged credentials (same risk category as the Maps API key already
committed in `app.json`) — confirmed by reading its actual contents before
deciding, not assumed from the filename. **The real secret**
(`FCM_SERVICE_ACCOUNT_JSON`, needed by the portal's `call-notify`) is
correctly kept out of this repo entirely — it's a Supabase secret on the
portal's project, not a file here, and the key file itself went directly
to the portal team to set it there — never committed anywhere in either
repo. EAS Secrets came up as a wrong destination for it mid-conversation
(EAS Secrets are a build-time mechanism for this *app*, not reachable by a
Supabase Edge Function at all, and worse, risk the credential ending up
inside a built client binary) — worth confirming nothing was actually left
sitting in EAS Secrets from that, since the fix here was giving the file to
the portal directly, not necessarily removing an EAS entry that may have
already been created.

**What's still needed before this actually works end to end** (all
credential/ops work, not code — see the portal request doc):

1. Apple/Firebase credentials for the portal's `call-notify` secrets —
   `google-services.json` is in place client-side, but
   `FCM_SERVICE_ACCOUNT_JSON` etc. still need setting on the portal's
   Supabase project.
2. A fresh native build — none of this is testable in Expo Go or an
   existing dev-client build; three new native modules were added
   (`npx expo run:android` after `npm install`, or a new EAS dev-client
   build).
3. A real device — `ConnectionService`/notifee full-screen intents don't
   meaningfully test on most emulators.

**Not attempted**: iOS (PushKit/CallKit, its own credentials, its own
build) — explicitly deprioritized (2026-09-14); a custom ringtone (default
system sound was confirmed sufficient); anything on the rider app side —
per the rider team, calling already exists there, just without push, and
will need the equivalent client-side wiring (its own
`react-native-callkeep`/Firebase messaging integration) once this backend
piece is confirmed working, not duplicated here.

**Fixed (2026-09-16): `CallProvider`/`CallOverlay` weren't mounted during
the branded splash.** `app/_layout.js` used to `return` the branded splash
View early, before `<CallProvider>` (and everything else it wraps) ever
rendered — so answering a call from a cold start (tapping "Answer" on the
notification, or its full-screen intent, both of which cold-launch the app
via `launchActivity: 'default'`) meant sitting through the ~1.4s branded
splash *and* the router resolving its first real route (auth check → policy
gate → Home) before the call UI could even mount, let alone show. Fixed by
hoisting `OrderDraftProvider`/`ToastProvider`/`CallProvider` above the
`showBrandedSplash` conditional, so they mount immediately at launch and
`CallOverlay` (already a proper `absoluteFillObject`/`zIndex: 1000` overlay)
can paint over the splash screen itself the instant a call is detected,
before any navigation happens. The splash view and the real `<Stack>` router
are now just two alternate children inside `CallProvider` rather than gating
whether it exists at all.

### Delivery PIN verification (`apps/client/lib/deliveryPin.js`, `supabase/functions/send-delivery-pin`, `track-order.js`)

Portal spec: "Client app — order delivery PIN verification" (2026-09-14,
migration `0048_order_delivery_pin.sql`, live). A 6-digit code proving the
right person received the package — the rider app verifies it
(`rider_complete_delivery`, not this app's concern at all), this app's job
is only generating and delivering it to the receiver by SMS.

**Two calls, not one — the portal's RPC only generates, it never sends.**
Their doc is explicit: *"Your app generates it and sends it to the
receiver by SMS... The portal never sends the SMS."* So:

1. `supabase.rpc('generate_delivery_pin', { p_order_id })` — the portal
   RPC. Enforces `orders.customer_id = auth.uid()` itself; returns the
   plaintext PIN exactly once (not retrievable again — if this call's
   return value isn't captured, it's gone). Rejects on a terminal order
   (`delivered`/`failed`/`cancelled`).
2. `supabase/functions/send-delivery-pin` (new, this repo, `apps/client`'s
   own Supabase project) — actually sends it. **Reuses `send-sms-hook`'s
   existing `TERMII_API_KEY`/`TERMII_SENDER_ID` secrets** — no new
   credentials needed, since the portal deliberately left SMS delivery to
   whatever the mobile side already has (which is Termii, same provider,
   same account). Unlike `send-sms-hook` (a GoTrue Auth Hook, only ever
   called BY Supabase Auth with its own signed payload), this one is
   invoked directly by the client with a real user session — same JWT-
   verified posture as `places-proxy`. It independently re-checks
   `orders.customer_id` against the caller's *own* verified identity
   (`supabase.auth.getUser(token)`) before sending anything — doesn't
   trust `order_id` just because the request is authenticated, since an
   authenticated user could otherwise pass someone else's order and spam
   their receiver's phone.

`lib/deliveryPin.js`'s `sendDeliveryPin(orderId)` chains both calls and
returns `{ ok, error }`.

**Trigger point: `in_transit`, by product decision (2026-09-14) — not any
of the three timings the portal doc itself suggested** (right after
creation / when a rider is assigned / on-demand button). Implemented in
`track-order.js`: an effect watching `selected.status === 'in_transit'`
fires `sendDeliveryPin()` automatically the first time an order reaches
that status.

**Auto-fires once, not every time — this needed real state, since the
portal RPC has no "was one already sent" check.** `generate_delivery_pin`
is explicitly *not* idempotent — the doc frames every call as a fresh
generate-and-resend, which invalidates whatever code came before it and
resets the rider's wrong-attempt counter. Calling it on every screen visit
(re-opening Track, switching orders in the picker and back) would silently
invalidate a code the receiver might already be holding, and cost a wasted
SMS each time. `hasSentDeliveryPin()`/`markDeliveryPinSent()`
(`lib/deliveryPin.js`, `expo-secure-store`, keyed per order id — same
storage mechanism used for policy acceptance) gate the auto-fire to once
per order per device. **Not server-tracked** — the portal doc gives no way
to check server-side whether a PIN already exists for an order, so a
reinstall or a second device won't know one was already sent and could
fire again; acceptable since "Resend code" is always available as an
explicit fallback either way, and a stray extra send is a minor
inconvenience (a fresh valid code), not a bug.

**Per-order UI state, not a single flat value** — `track-order.js` keys
`pinStatusByOrder`/`pinErrorByOrder` by order id, not one shared
`pinStatus` variable, because the customer can switch between multiple
active orders in the existing order picker; a flat value would show
whichever order was *last* touched, on whatever order is *currently*
selected. Shown only while `status === 'in_transit'` — a small card above
the status stepper: "sending…" while in flight, an error + "Try again" on
failure, or the success text + an explicit "Resend code" link once sent
(clicking it re-fires `sendDeliveryPin()` directly, no confirmation
dialog — matches this app's general preference for a clearly-labelled
direct action over a modal, e.g. Confirm-price's own Cancel button).

### Orders (`supabase/migrations/20260904000000_orders_and_create_order.sql`)

Real table, real RPC, schema designed jointly with the portal thread specifically to avoid another guessing incident. Ran via the portal thread's SQL Editor, not this repo's `supabase db push` — if a future `db push` complains about it already existing, that's why; reconcile with `supabase migration repair`, don't just re-run it.

**Notable, and different from the rest of this project's access model:** `orders` gets a **direct `grant select` to `authenticated`**, not RPC-only. RLS still scopes it (`customer_id = auth.uid()` for customers, `assigned_rider_id = current_rider_id()` for riders — **not** `auth.uid()` directly, since `riders.id` is independently generated on the portal side, unlike `clients.id`). This is why `track-order.js` can do a plain `supabase.from('orders').select(...)` again.

**Portal migration `0035` (applied 2026-09-10, run from the Supabase SQL editor):** dropped the stale rider-era anon policies (`riders_can_read_open_and_assigned_orders`, `riders_can_update_orders`, `"Riders can unassign orders"`) and **`revoke … on orders from anon`** — so the anon/publishable key now gets `permission denied for table orders` (verified). Remaining policies are exactly `"Customers see their own orders"` (SELECT `customer_id = auth.uid()`) and `"Riders see orders assigned to them"` (SELECT `assigned_rider_id = current_rider_id()`); all writes stay on the RPCs. Also **restored `orders.reference`** (`NL-XXXXXXXXXX`, `unique not null`, existing rows backfilled, default on insert) — `track-order.js` reads it as the human-facing id.

`create_order(...)` is the only insert path (`SECURITY DEFINER`, no other insert/update policy exists). What it actually does: validates the session, upserts `clients` as a fallback if the post-OTP upsert was somehow missed (`otpAuth.js` does this properly now — see below), validates the pickup node is real and `active`, validates price > 0, inserts, returns the full row (`returns orders`, not a `table(...)` — unwrapped defensively client-side anyway, `Array.isArray(data) ? data[0] : data`, same caution as `nearby_service_node`).

**Rider matching — `match_rider_to_order(p_order_id)`, now PORTAL-OWNED as of portal migration `0027`.** It started mobile-owned (`20260904010000_match_rider_to_order.sql`, race fix `20260904040000_fix_match_rider_to_order_race.sql` — both now **historical, superseded, not authoritative**; the live function is the portal's). The client still calls it exactly the same way — right after `create_order` succeeds (`confirm-price.js`), best-effort, unwrapped defensively (`Array.isArray(data) ? data[0] : data`).

New semantics under portal `0027` (this is the "premature check-out" fix — see `supabase/PORTAL_REQUEST_rider_accept_reject.md`):

- **No `rider_node_presence` write at match time.** The matched rider stays `checked_in` and on-site. Check-out (`dispatched` + `checked_out_at`) now happens on the `picked_up` transition, via a rider-side RPC.
- **No-raise when nobody's available.** Previously raised `no riders currently checked in at this node`; now it just returns the order unchanged (`status` stays `created`, unassigned). `confirm-price.js` already handled the old error path as non-fatal, so no client change was needed.
- **Auto-match excludes** riders already holding a live order (`assigned`/`picked_up`/`in_transit`) **and** riders who rejected *this* order — the latter via `order_rider_rejections`, a portal-owned ledger written by `rider_reject_order`. A rejecter can still take the job **manually** from the rider app if it's still open (`rider_accept_order` ignores the ledger); otherwise they see it's taken.
- `assigned` now means "offered, awaiting the rider." `orders.confirmed_by_rider_at` (already on the table) is set when the rider accepts — no separate `matched` status was added.

**Still open (not client-blocking):**
1. **Rider app** — needs its auth-session + new-RPC wiring (`rider_accept_order` / `rider_reject_order` / `rider_mark_picked_up` + the offer read path) before accept/reject works end-to-end. Portal spec: `2026-09-08_rider_app_requirements.md` (portal-side doc).
2. **`pg_cron`** — enable it, then the portal uncomments the `cron.schedule` line in `0027` for offer-expiry auto-reject.
3. ~~**`orders` RLS cleanup**~~ — done in portal `0035` (see the paragraph above). The rider app must be on an authed session + the `rider_*` RPCs (no bare anon key) — this is now mandatory, not optional.

**Rider-match retry polling, added 2026-09-16 (`track-order.js`).** Before
this, `match_rider_to_order` was only ever called once — right after
`create_order` succeeds — so an order created while no rider was checked in
at the pickup node stayed `created`/unassigned forever, even after a rider
checked in later, since nothing re-ran the match. `track-order.js` now polls
`match_rider_to_order` every 20s (`ORDER_MATCH_POLL_MS`, same cadence as the
existing rider-GPS poll) while the selected order's status is `created`, and
updates local state if it comes back matched — safe to call repeatedly given
the no-raise/no-op semantics above. This only helps while the customer has
the Track screen open on that order; there's no background/push mechanism
or realtime order-status subscription in this app, so an order left
unattended still won't auto-match. The real fix — sweeping pending orders
from inside `rider_self_check_in` itself, or a `pg_cron` sweep once that's
enabled (see item 2 above) — is asked for in
`supabase/PORTAL_REQUEST_match_on_rider_checkin.md` (draft, not yet sent).

**Extra for the rider + choose your rider, added 2026-09-26 (portal `0081`/`0082`).**
Spec: the portal's "Mobile spec: extra for rider + choose your rider" doc (2026-09-25).
- `confirm-price.js` always sends `p_price_boost_kobo` (0 when none) — that
  selects the `create_order` version that takes `p_matching_mode`.
  `p_price_kobo` is the **total** (quote + extra); the server checks
  `total − extra` against the quote as before. Extra is whole naira, capped at
  `floor(quote × 100% / 100) × 100` kobo — the app doesn't read
  `pricing_config`, so it assumes `max_price_boost_pct` = 100 (`lib/riderChoice.js`).
- Manual orders skip `match_rider_to_order` (a no-op for them), both after
  create and in the Track screen's retry poll. The Track screen shows
  `components/ChooseRiderPanel.js` while a manual order is `created`, or
  `assigned` with no `accepted_by_rider_at`. `assigned → created` means the
  pick declined or the offer expired. Switching to automatic is one way.
- Rider app: `normalizeOrder` carries `price_boost_kobo` / `matching_mode`
  from `rider_available_orders()`. The offer modal and `JobCard` show
  "+₦N extra from customer" and "The customer chose you". The modal also shows
  "No penalty if you decline". The extra is already in
  `estimated_rider_earning_kobo`, so the earning is unchanged.
- `rider_order_history()` returns two extra outcomes for customer picks,
  `declined_customer_pick` and `ignored_customer_pick`, both penalty-free.
  `trips.js` lists them in the Declined / Ignored tabs, tagged
  "CUSTOMER'S PICK · NO PENALTY". Older builds see them as unknown values and
  drop them from those tabs.

`price_kobo` — confirmed kobo, matching `estimatePriceKobo()`'s output, no unit conversion needed between what the app computes and what gets stored.

`clients` row creation: `otpAuth.js`'s `verifyOtp()` upserts it directly right after a successful OTP check (RLS permits this — `clients.id = auth.uid()` exactly, confirmed correct by the portal thread independently). `create_order`'s `p_customer_phone` param is a fallback only, for the rare case that upsert didn't happen for some reason — not the primary path.

### Service nodes / rider presence — mobile does NOT own this data

`service_nodes` and `riders` are real, **portal-owned** tables — not mobile's to create, alter, or drop. An earlier version of this repo's migrations wrongly guessed minimal versions of both and dropped the real ones in the process, twice. That's fixed structurally: mobile migrations only ever create/alter `clients`.

**Service node lookup — real as of `MOBILE_GEOFENCE_DISPLAY_GUIDE.md` / portal migration `0016_mobile_geofence_display.sql`.** Two read-only, `SECURITY DEFINER` RPCs, `authenticated`-only:

- `nearby_service_node(p_lat, p_lng)` — nearest active node to a point, with `distance_meters`, `within_geofence`, `rider_count`, and (portal migration `0026`) `city` + `contact_phone` (`contact_phone` nullable) already computed server-side. Same "fold it into the existing working RPC rather than ship a new one" call as `rider_count` — see the incident note in "Errors we already hit". `pickup.js` calls it on every point pick (GPS fix or map tap); `contact-agent.js` calls it once, in its default GPS mode (no `nodeId` route param — reached from Home), for the node name / city / phone. Returns a single row or none — read-only, does not check anyone in.
- `get_service_node_geofence(p_node_id)` — redraw a known node's circle without a fresh nearest-node search (e.g. once a rider is already checked in and you have their `node_id` from presence data), also returns `rider_count`. Not used for that yet (no screen needs it until rider presence is wired for the rider app specifically) — but as of 2026-09-17 it's the reason `contact-agent.js` has a **second, by-node-id mode**: reached with `nodeId`/`nodeName` route params (from `cargo.js`'s and `confirm-price.js`'s "Contact node agent" links, both shown when a package is over the 25kg auto-pricing cap — see "Cargo cap" above) it skips GPS entirely and targets that *specific* pickup node, rather than whichever node happens to be nearest the customer right now (which could easily be a different one). **Not given the contact fields** (`contact_phone`/`city`) though — same gap `nearby_service_node` had before portal migration `0026` added them there. Flagged as a maybe-later follow-up in `supabase/PORTAL_REQUEST_node_agent_contact.md` §1 originally; now actually needed, so a new section was added to that doc asking for it. Until it lands, the by-id mode renders with `contact_phone` always `null` (falls into the existing "no contact number on file" state, Call hidden) — Message still works fully today since it only needs `nodeId`/`nodeName`, both already known client-side wherever this mode is entered from.

Both expose columns that already existed on `service_nodes` (`latitude`, `longitude`, `geofence_radius_meters`) — no schema changes were needed on the portal side, just a safe read path around the project's zero-RLS-policy default-deny.

**Rider presence is still not available to mobile.** `rider_self_check_in(lat, lng)` and `rider_location_ping(lat, lng)` exist on the portal side (a rider checking themselves in only succeeds if actually within the node; node-agent-assisted check-in requires the agent themselves be within the node too) — but mobile has no read path for presence data yet, and does not run its own presence system. An earlier `node_riders` table + `clock_into_node`/`clock_out` RPCs attempted exactly that, including inserting directly into `riders`, which the portal has stated must never happen from any code. Both were retired via `supabase/migrations/20260902110000_retire_guessed_schema.sql`. Until there's a read path (equivalent to the geofence guide above, but for presence), the pickup screen has no rider-count figure at all — it shows real distance-to-node instead.

### Connectivity bar (`apps/client/components/NetworkStatusBar.js`)

Moniepoint-style bottom bar, mounted once in `app/_layout.js` (a sibling of `<Stack>`, same "renders itself as an overlay from inside a context provider" pattern as `CallOverlay`/`ToastProvider` — no wrapping `View` needed since a `Context.Provider` adds no layout node, so its `position: 'absolute', bottom: 0` resolves against the full-screen root either way). Uses `@react-native-community/netinfo` (`npx expo install`ed, SDK 53-compatible, native module — needs the usual dev-client rebuild, same as `react-native-maps`/`react-native-webrtc`, no Expo config plugin required).

Behavior: silent on a healthy launch (never shown just because the app opened fine). Turns solid red ("No internet connection") the moment `NetInfo` reports `isConnected === false` or `isInternetReachable === false`, and stays up for as long as that's true. On the transition back to online — and only if this session was actually offline first — flips to green ("Back online") for 2s, then slides off on its own. Plain `Animated` API, no new dependency for the animation itself, same approach as the splash bounce/toast.

### Runtime permissions (`apps/client/lib/permissions.js`)

All of location, camera, photo library, and microphone are requested **once, up front, from Home** (`app/(main)/index.js`'s mount `useEffect` calls `requestAppPermissions()`) — not lazily by whichever screen first needs one. A permission dialog popping up mid-flow (tapping "Use my location" on Pickup, hitting record on a voice note, opening the camera from chat) reads as the app breaking, not asking.

Every other call site now only *checks* status (`Location.getForegroundPermissionsAsync()`, `ImagePicker.getCameraPermissionsAsync()`/`getMediaLibraryPermissionsAsync()`, `expo-audio`'s `getRecordingPermissionsAsync()`) and never calls the matching `request*Async` itself — `pickup.js`, `edit-business-address.js`, `contact-agent.js`, `lib/attachment.js`, `lib/voiceNote.js`. If a screen finds the permission still isn't granted (denied at Home, or Home hasn't run yet on this launch for some reason), it shows its existing inline message rather than prompting again.

One mic permission covers both voice notes (`expo-audio`) and voice calls (`react-native-webrtc`'s `getUserMedia({ audio: true })` in `lib/rtc/peer.js`) — same OS-level microphone grant either way, so there's no separate "call" permission to request, and `peer.js` itself never calls a permission API at all; it just relies on whatever the OS already decided. There's also no video permission to request — calls are audio-only (`video: false`, see `peer.js`), and photo/video *capture* goes through the camera permission above (`ImagePicker`), not a separate one.

Safe to call `requestAppPermissions()` every time Home mounts: once the user has answered a given permission, the OS no-ops a repeat request (returns the existing status, no dialog) — this never re-prompts someone who already said no.

### Toast notifications (`apps/client/lib/toast.js`)

App-wide, mounted once in `app/_layout.js` (`<ToastProvider>`, inside `OrderDraftProvider`, wrapping the `Stack`) — any screen calls `useToast().showToast(message, { tone, duration })`. Plain `Animated` API, no new dependency, same approach as the splash bounce/glow.

**When to use a toast vs. inline error text — this is the actual standing rule, not just this one screen's choice:** a toast is for "you tried to do X but Y needs to happen first" nudges — transient, non-blocking, doesn't need to persist once read (sign-up's now-removed privacy-checkbox gate, see below, was the original example this rule came from). Inline text stays inline for anything tied to a specific field or a real failure that should stay visible until resolved (network errors, RPC failures) — those still render as `<Text style={styles.error}>` near what they're about, not a toast. Don't convert every existing inline error to a toast; the two serve different purposes.

### OTP auth (`apps/client/lib/otpAuth.js`)

Sign-up's UI has gone through two design passes now — currently: logo header (`assets/logo-horizontal.png`, the real wordmark+tagline lockup), title/subtitle, a single form card (phone field, Send OTP). The earlier hero-card-with-feature-list version was replaced, not layered on top of. **No privacy/policy checkbox here anymore** — it used to have one (gated in the handler with a toast, not `disabled`, per earlier direct feedback that a silently-disabled button is worse UX than a live one that explains what's missing when tapped), but `app/(auth)/policy.js`'s full-read gate (see "Customer policy screen" above) now sits between OTP verification and Home and covers policy acceptance, so this screen's own separate consent step was redundant and removed (2026-09-14).

`sendOtp(phone)` calls `supabase.auth.signInWithOtp({ phone })`; `verifyOtp(phone, token)` calls `supabase.auth.verifyOtp({ phone, token, type: 'sms' })`. Supabase generates and checks the code — delivery happens via the `send-sms-hook` Edge Function, which forwards to Termii. Neither screen nor `otpAuth.js` ever sees a Termii key.

The `__DEV__` bypass buttons (`apps/client/lib/devAuth.js` — Skip OTP / Console login) that used to sit on this screen are gone now that real OTP delivery is confirmed working end-to-end — removed, not just hidden, once dev-only bypasses stopped being needed for local iteration.

### Session persistence (`apps/client/app/index.js`, `lib/supabaseClient.js`)

The Supabase client has always persisted sessions to `expo-secure-store` (`persistSession: true`), but until now `app/index.js` unconditionally redirected to `/(auth)/sign-up` on every launch regardless of whether a valid session existed — meaning session persistence had no effect on the actual login flow, and every app open re-sent an OTP SMS. Fixed: `app/index.js` now calls `supabase.auth.getSession()` (which resolves only after SecureStore restore/refresh completes) and redirects to `/(main)` or `/(auth)/sign-up` based on the result, showing a brief spinner while checking.

`supabaseClient.js` also now wires the `AppState`-driven `startAutoRefresh()`/`stopAutoRefresh()` pattern Supabase's own docs call for on React Native — without it, the auto-refresh timer stalls while backgrounded and a reopened app can find its access token already expired with no refresh in flight, which (before the fix above even mattered) could otherwise force a re-OTP despite a still-valid refresh token.

---

## Not implemented yet

- ~~Rider presence on the client.~~ Done — `nearby_service_node()`/`get_service_node_geofence()` now return `rider_count` directly (portal-added, see incident note below). Pickup shows "N riders waiting for packages" alongside distance-to-node.
- Rider matching/assignment — ~~done~~, see "Orders" above (`match_rider_to_order`, portal-owned as of portal `0027`). Still simple FIFO, not smart matching — fine for now.
- ~~Rider presence read RPC.~~ Done, though not the way first attempted — see incident note below.
- Pricing is a simple client-side distance-tiered estimate (`packages/shared/src/pricing.js`), not portal-owned — same category of thing as the old `service_nodes` guess, flagged explicitly so it doesn't quietly become permanent. Replace with a real `quote_price()`-style RPC once the portal owns rates.
- Realtime track — one-time fetch only, not a subscription
- Order status transitions — matching (`created → assigned`) is live and portal `0027` fixed the premature check-out. The rest (`picked_up` / `in_transit` / `delivered`, and the rider accept/reject RPCs) are blocked on the rider app — see `supabase/PORTAL_REQUEST_rider_accept_reject.md` "Still open". A client-created order still can't progress past `assigned` yet.
- Rider product UI — blocked on a presence read path, same as above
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

### `Error requesting API token. StatusCode=INVALID_ARGUMENT` (Maps tiles blank, everything else works)

Map wouldn't render — blank tan background, just the Google attribution logo, no error banner — while the geofence RPC, distance, and node name all worked fine (this is server-data logic, unrelated to the Maps *tiles* key). Confirmed via `adb logcat | grep -i "google maps"`.

Ruled out, in order, each with actual evidence, not assumption: the key in `app.json` wasn't the placeholder; "Maps SDK for Android" was checked in the key's API restrictions; the API was enabled project-wide with real successful requests logged on the Cloud Console dashboard; the SHA-1 fingerprint checked against `~/.android/debug.keystore` matched what was registered.

That last check was the trap: **the SHA-1 that actually matters is `apps/client/android/app/debug.keystore`, not `~/.android/debug.keystore`.** `android/app/build.gradle`'s `signingConfigs.debug` block uses `storeFile file('debug.keystore')` — a relative path Gradle resolves to the project-local file, not the global default. Comparing against `~/.android/debug.keystore` kept "matching" because it was being compared against itself, never against the file actually signing the installed APK.

Diagnostic recipe if this happens again:
```bash
grep -rn "signingConfig\|storeFile" apps/client/android/app/build.gradle
keytool -list -v -keystore apps/client/android/app/debug.keystore -alias androiddebugkey -storepass android -keypass android | grep "SHA1:"
```
Register *that* SHA-1 in Cloud Console's Android app restrictions, alongside (not replacing) the EAS-managed keystore's fingerprint — a key can and should have multiple package+fingerprint rows, one per signing source (local debug, EAS).

Unresolved: whether `apps/client/android/app/debug.keystore` is regenerated with a new random key on every `npx expo prebuild --clean`, which would mean this fingerprint needs re-registering after each one. Find out by re-running the SHA-1 check after the next `prebuild --clean` and diffing against what's currently registered — don't assume either way.

Also worth remembering when debugging this class of issue: temporarily setting the key's Application restriction to "None" is a legitimate way to isolate "is this a restriction-config problem at all" from "is something else entirely wrong" — just re-restrict immediately after the test, don't leave a real key unrestricted longer than the test itself takes.

### `permission denied for function` on a brand-new RPC, despite everything checking out

`count_riders_at_node(uuid)` — a plain read-only `SECURITY DEFINER` function, `select count(*) from rider_node_presence where node_id = ... and status = 'checked_in'` — failed every single call through the app with `permission denied for function count_riders_at_node` (`42501`). Ruled out, each with actual evidence, not assumption, in order:

- Placeholder/wrong key, wrong function — no, grants confirmed via `information_schema.routine_privileges`: `authenticated` had `EXECUTE`, identical in shape to a working function (`nearby_service_node`)
- Stale PostgREST cache — `NOTIFY pgrst, 'reload schema'`, tried repeatedly, no change
- Stale cache surviving even that — full project restart via Dashboard → Settings → General, no change
- Wrong owner/signature/security-definer status — checked via `pg_proc`/`pg_roles` directly, identical to the working function in every column
- `search_path` not set — it was: `set search_path = public`, present from the first version, confirmed by re-reading the actual file rather than trusting a plausible-sounding theory
- Genuine Postgres-level permission problem — disproven directly: `set role authenticated; select count_riders_at_node(...)` in the SQL Editor **succeeded**, returned a correct count

So: proven to work at the database level, proven to fail through the API layer, cause never identified. Not resolved — **sidestepped**. The portal added the same `rider_count` value directly onto `nearby_service_node()`'s and `get_service_node_geofence()`'s existing return instead (both proven working end-to-end already), and the standalone function was dropped (`20260904030000_retire_count_riders_at_node.sql`). Worth knowing if a *new* RPC ever mysteriously fails the same way: this isn't necessarily a config mistake on either side — something about this project's PostgREST layer and freshly-created functions doesn't behave the way the documentation says it should, for reasons neither side found. If it happens again, don't spend too long chasing it — check whether folding the logic into an existing, working RPC is faster than debugging the new one.

### Migrating against tables that don't belong to this repo

Twice: a mobile migration did `create table if not exists` / `drop table` on `clients` (correctly, after checking `information_schema` first), then wrongly did the same on `riders` and `service_nodes` — real, portal-owned tables with 30+ columns and live data, not empty shells. `if not exists` silently no-ops if the table's already there in some other shape, which is how the first symptom (`column "id" does not exist` on a policy) showed up — it doesn't protect you from schema mismatch, only from an error on the `create table` line itself. Rule going forward: mobile migrations only create/alter tables listed as mobile-owned in this file (`clients`). Everything else — `service_nodes`, `riders`, and anything else portal-owned — is read only through an RPC the portal side provides, never a foreign key, `create table`, or `drop table` from mobile's migrations.

---

## Suggested order from here

1. ~~Commit the running client UI + lockfile on `client/send-flow-ui`, PR into `development`.~~ Done.
2. ~~`client/otp-auth` — real OTP via Supabase + Termii Send SMS Hook.~~ Done — keep Skip OTP for UI work, dashboard email login now works via `EXPO_PUBLIC_DEV_EMAIL`.
3. ~~Get a real Google Maps API key into `apps/client/app.json`, rebuild.~~ Done, confirmed rendering on-device.
4. ~~Get a read path for real service node data from the portal side.~~ Done — `nearby_service_node()` / `get_service_node_geofence()`, pickup screen wired to the former.
5. Get a read path for rider presence data from the portal side — real check-in data exists now, still need the RPC to read it (see brief in the retirement migration's follow-up, or just ask the portal thread directly).
6. ~~Settle whether `orders` is mobile-owned or portal-owned.~~ Done — mobile-owned. ~~Rebuild `create_order`, Confirm, and Track.~~ Done — real table, real RPC, both screens reconnected.
7. ~~Rider matching/assignment.~~ Done — `match_rider_to_order()`, simple FIFO. Started mobile-owned, **moved to portal in portal `0027`** (premature-check-out fix + rejection ledger + no-raise). `supabase/PORTAL_REQUEST_rider_accept_reject.md` tracks what's left (rider app, `pg_cron`, `orders` RLS).
8. ~~Dropoff map/geocoding.~~ Done — real map, address search (proxied through `places-proxy`), tap-to-pin, state-selection fallback, straight-line distance estimate.
9. Rider home on `rider/…` — blocked on the same presence read path as #5.
10. ~~Get a read path for a service node's contact info from the portal side.~~ Done — portal migration `0026` added `city` + `contact_phone` to `nearby_service_node()`; "Contact Node Agent" (`contact-agent.js`) is wired to it. ~~`orders` RLS gap / order reference~~ — both closed in portal `0035` (anon revoked from `orders`, `orders.reference` restored).
11. Preview builds last.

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
