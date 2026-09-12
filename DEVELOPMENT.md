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
| `splash-logo.png` | Full "NodeLink" lockup with tagline — used by the **custom JS splash screen** (`apps/client/app/_layout.js`), NOT the native OS splash config. See "Splash screen" below for why those are two different things now. |
| `logo-mark.png` | Documented as "in-app circular lockup," but currently byte-identical to `icon.png` — i.e. not actually a distinct asset yet. Open question for the brand guideline owner: is `icon.png` itself the official "secondary circular icon for app/WhatsApp profile" the guideline describes, or does a genuinely separate circular badge file exist that hasn't made it into this repo? |
| `brand.png` | Horizontal "NodeLink" wordmark (no tagline) |
| `logo-horizontal.png` | Horizontal wordmark **with** tagline ("We connect, we deliver") — used as the header image on sign-up |
| `rider.png` | Rider glyph (maps later) |
| `marker.png` | Dropoff pin (maps later) |

`app.json`:

- `icon` → `./assets/icon.png`
- `android.adaptiveIcon.foregroundImage` → `./assets/adaptive-icon-padded.png`
- `android.adaptiveIcon.backgroundColor` → `#008751`
- Splash is configured via the `expo-splash-screen` plugin entry in `plugins`, not a top-level `splash` key — that legacy key stopped reliably working on Android as of SDK 52 (Android 12's own splash system takes over). Plugin config: `{ image: "./assets/adaptive-icon-padded.png", imageWidth: 200, backgroundColor: "#FFFFFF" }` — **icon only, no text.**

### Splash screen — why it's icon-only natively, and where the tagline actually lives

Android 12+'s native splash `image` is not a free-form banner — it's masked exactly like an adaptive icon: content must fit within an inner circle roughly **66% of the icon's total size**, per Android's own published spec. This is true no matter what image you point it at. A full "icon + NodeLink + tagline" lockup put in that slot gets its wordmark clipped off left and right by the mask — this actually happened once, which is how this constraint got confirmed rather than assumed.

So the OS splash config (`app.json`) intentionally uses `adaptive-icon-padded.png` — icon only, already safely padded for exactly this kind of masking, same file the Android launcher icon uses.

The full branded look (icon + "NodeLink" + "We connect, we deliver") comes from `apps/client/app/_layout.js` instead: it calls `SplashScreen.preventAutoHideAsync()` to hold the native splash up, renders a plain white-background screen with `splash-logo.png` centered, hides the native splash once that's painted (`onLayout`), and holds for `MIN_BRANDED_SPLASH_MS` (900ms) before handing off to the real navigator. This is the standard pattern for a rich branded splash on Android — not a workaround, the platform genuinely doesn't support text in the native slot.

Expo has **no** adaptive-icon padding key. Padding is baked into the PNG itself.

Icon / splash / adaptive changes need a **new native build** (`npx expo prebuild --clean && npx expo run:android`) — `app.json` changes alone don't propagate into an already-generated `android/` folder.

**Dev-client builds don't fully replicate the real splash screen** — this is stated directly in Expo's own docs (true since SDK 52's Android 12 splash changes), not something to debug further if it looks slightly off locally. The accurate test is a release/preview build (EAS).

Notification icon is not done. When needed: white silhouette on transparent 96², not the full-colour lockup.

`LogoMark` (the in-app component) uses `logo-mark.png` + `brand.png`. Do not paint "NodeLink" into the app icon — the guideline is explicit that the icon is the motorcycle/pin mark, not the wordmark.

---

## Client UI (what is implemented)

Flow:

1. Sign in (phone)
2. Verify OTP — real Supabase phone auth, delivered via Termii (see `supabase/README.md` → OTP delivery)
3. Home — Send a package / Track an order / Pick up at a node / Contact Node Agent (nearest-node contact + realtime chat with the node's agents) / Order history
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

Real `react-native-maps` + `expo-location`, confirmed rendering on-device. `expo-location` is pinned in `apps/client/package.json`, and a real Maps SDK for Android key is set in `apps/client/app.json` → `android.config.googleMaps.apiKey` (restricted to this app's package name + SHA-1 fingerprint in Google Cloud Console — add the EAS build's fingerprint too if you switch off local `expo run:android` builds).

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

Now a real map screen, same visual structure as Pickup (map on top, sheet below) — this used to be the biggest UX inconsistency in the app (rich map on Pickup, bare text fields on Dropoff) and isn't anymore.

Three ways to set the dropoff point, all converging on the same `applyDropoffPoint()` — interstate is NOT a different fulfillment type here (a NodeLink rider does the whole trip regardless of distance, per product decision), just a longer instance of the same trip:

- **Address search** (default) — custom search field + suggestion list (`apps/client/lib/placesProxy.js`), calling the `places-proxy` Edge Function, NOT Google directly from the client.
- **Tap the map** — same reverse-geocode pattern as `pickup.js`, no service-node/geofence concept here since any point is valid for dropoff.
- **State selection** (`packages/shared/src/nigeriaStates.js`) — fallback for when the sender doesn't know the exact address, which comes up more with distant recipients but isn't exclusive to interstate. Resolves to a state centroid, clearly labeled "(approximate — no exact address)" so it's never confused with a real pin.

Package-type picker (`PACKAGE_TYPES` in `dropoff.js`) offers **Dry / Wet / Fragile** — a single value, not a combination (`orders.package_type`, portal-validated; `fragile` added portal-side, no client-visible pricing effect — `quote_price` is weight/distance/duration only). The `friendlyError` match in `confirm-price.js` keys on `/package_type must be wet/` since the portal text became "wet, dry or fragile".

**Why a server-side proxy instead of calling Google directly (which is how this was first built):** Android's "Android apps" key restriction (package + SHA-1) only works for calls made through Google's native Play Services SDK, which attaches special identifying headers automatically. A plain HTTP call from JS — which is what any client-side Places-autocomplete library does, not specific to one library — never gets those headers attached, so Google sees an anonymous caller and blocks it: `Requests from this Android client application <empty> are blocked`. Confirmed against a real device, not theoretical. The only way to keep the real Places key genuinely restricted is to never ship it to the client at all — same reasoning, same pattern, as `send-sms-hook` for the Termii key. See `supabase/functions/places-proxy/index.ts` for the full writeup and setup steps.

One real difference from `send-sms-hook` worth knowing: `places-proxy` is deployed **with** default JWT verification (no `--no-verify-jwt`) — calls come directly from the app with a real user session, so Supabase's platform rejects unauthenticated requests before the function code even runs. `send-sms-hook` needed that flag because GoTrue calls it with its own signed payload, not a user JWT; this function has no such caller.

The map draws both pins (pickup blue, dropoff green) and a dashed straight-line `Polyline` between them once both exist, auto-fitting the camera to show both (`fitToCoordinates`). **That line is a straight geodesic distance, not a routed road distance** — labeled as such in the estimate card's copy. Drawing an actual road-following route the way Uber/Bolt do uses the **Google Routes API** (`computeRoutes`), already proxied through `places-proxy`'s `directions` action (originally added for `routeDuration.js`'s duration estimate — same call, now also returns `routes.polyline.encodedPolyline`, a Basic-tier field, no SKU bump). `track-order.js` decodes it (`apps/client/lib/polyline.js`, `getRoutePolyline()` in `placesProxy.js`) and draws it as a solid `Polyline`, falling back to a dashed straight geodesic line if directions fails. **Redeploy `places-proxy` after pulling the field-mask change** or the polyline comes back null and every route silently shows the straight-line fallback. Anything else routed still goes through this same proxy pattern, never direct-from-client.

Both paths compute distance from `draft.pickupLat/pickupLng` (haversine, `packages/shared/src/geo.js`) and price via `estimatePriceKobo()` (`packages/shared/src/pricing.js`) — a simple distance-tiered client-side estimate, explicitly not portal-owned yet (see "Not implemented yet"). One unverified assumption worth knowing about: the exact shape of `place.details.location` from the Places API (New) — code defensively handles both `{latitude, longitude}` and `{lat, lng}`, but hasn't been confirmed against a real API response yet.

### Delivery options, Scheduled pricing, dropoff zones (`apps/client/lib/deliveryOptions.js`, `dropoff.js`, `confirm-price.js`)

Portal spec: "Client (customer) app — delivery options, Scheduled/RBT pricing,
dropoff zones," companion to portal migrations `0042`-`0044` (applied
2026-09-12, portal-owned — nothing to migrate on this repo's side beyond the
`reverse-geocode` proxy action below).

- **`orders.delivery_option`** — `DELIVERY_OPTIONS` in `lib/deliveryOptions.js`
  drives a chip picker on `dropoff.js` (`draft.deliveryOption`, defaults to
  `'INSTANT'`). Only `INSTANT`/`SCHEDULED` are enabled; `SAME_DAY`/`STANDARD`
  render disabled ("coming soon") — `create_order()` rejects them
  server-side, so the picker just never lets them be selected rather than
  relying on that rejection. Omitting `p_delivery_option` on `create_order()`
  defaults it to `'INSTANT'` server-side, so the Instant path sends nothing
  new at all — genuinely untouched, per spec.
- **Scheduled quote** — `dropoff.js`'s existing quote-debounce effect now
  branches on `draft.deliveryOption`: `SCHEDULED` calls `quote_scheduled_price(p_duration_seconds)`
  instead of `quote_price(...)` (same `estimateDurationSeconds()` call feeds
  both). The full row (`route_mins`, `band`, `rbt_mins`, `price_kobo`,
  `latest_arrival_at`) is stored as `draft.scheduledQuote`; `draft.quoteKobo`
  mirrors `price_kobo` so the existing price display keeps working
  unmodified. A route over 120 minutes makes the RPC raise — caught and
  shown as "Scheduled isn't available for this trip… try Instant" (exact
  portal error wording isn't pinned down, so `friendlyScheduledQuoteError()`
  matches loosely on `120|too long|too far|exceeds`, not exact text).
  **Instant is a stand-in fallback, not the intended one** — confirmed with
  the user (2026-09-12) that once Same-day is actually priced, this message
  should suggest Same-day instead (that's the real fallback for a >120-min
  route); Instant is only suggested today because it's the only one that
  currently works.
  `formatRbtDuration()`/`formatLagosClockTime()` (`lib/deliveryOptions.js`)
  render the promised window as both "2 hrs 36 mins" and a Lagos clock time,
  shown on both the Dropoff estimate card and the Confirm screen.
- **Confirm is a frozen replay, not a re-quote, for Scheduled** —
  `confirm-price.js`'s existing re-quote-on-confirm (`quote_price` called
  again right before `create_order`, since Instant pricing is explicitly
  ephemeral) only runs for Instant now. For Scheduled, `handleConfirm()`
  reuses `draft.scheduledQuote` byte-for-byte — no re-quote, per spec (the
  quote is a snapshot; `create_order()` recomputes `rbt_mins * 2000`
  server-side and rejects a mismatched `p_price_kobo`, so passing back
  anything other than the exact quoted value would just fail the order).
  `p_rbt_route_mins`/`p_rbt_band`/`p_rbt_mins`/`p_rbt_latest_arrival_at` are
  sent alongside, all four required together and frozen on the order
  forever once created.
- **`orders.dropoff_zone`** (optional, both delivery options) — a new
  `reverse-geocode` action on `places-proxy` (classic Google **Geocoding**
  API, a different product from Places (New) used by the other actions —
  needs its own `GOOGLE_GEOCODING_SERVER_KEY` secret, see
  `supabase/README.md`) turns dropoff lat/lng into a `"Mpape, Abuja"`-style
  locality string (prefers `sublocality`/`neighborhood` over `locality`,
  since `dropoff_zone` is meant to be a neighbourhood, not a full address).
  `reverseGeocodeZone()` in `lib/placesProxy.js` wraps it; `dropoff.js` calls
  it in its own effect (independent of the price-quote effect and its
  weight/phone gating — it's just metadata) the moment a dropoff point is
  set, storing the result as `draft.dropoffZone`. `confirm-price.js` sends
  it as `p_dropoff_zone` only when non-null — nullable by design, a failed
  lookup just means the order doesn't get zone-based rider-matching
  priority or the under-served-zone incentive, never blocks order creation.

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
  just a Metro reload.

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
  nothing calls it yet.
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

`price_kobo` — confirmed kobo, matching `estimatePriceKobo()`'s output, no unit conversion needed between what the app computes and what gets stored.

`clients` row creation: `otpAuth.js`'s `verifyOtp()` upserts it directly right after a successful OTP check (RLS permits this — `clients.id = auth.uid()` exactly, confirmed correct by the portal thread independently). `create_order`'s `p_customer_phone` param is a fallback only, for the rare case that upsert didn't happen for some reason — not the primary path.

### Service nodes / rider presence — mobile does NOT own this data

`service_nodes` and `riders` are real, **portal-owned** tables — not mobile's to create, alter, or drop. An earlier version of this repo's migrations wrongly guessed minimal versions of both and dropped the real ones in the process, twice. That's fixed structurally: mobile migrations only ever create/alter `clients`.

**Service node lookup — real as of `MOBILE_GEOFENCE_DISPLAY_GUIDE.md` / portal migration `0016_mobile_geofence_display.sql`.** Two read-only, `SECURITY DEFINER` RPCs, `authenticated`-only:

- `nearby_service_node(p_lat, p_lng)` — nearest active node to a point, with `distance_meters`, `within_geofence`, `rider_count`, and (portal migration `0026`) `city` + `contact_phone` (`contact_phone` nullable) already computed server-side. Same "fold it into the existing working RPC rather than ship a new one" call as `rider_count` — see the incident note in "Errors we already hit". `pickup.js` calls it on every point pick (GPS fix or map tap); `contact-agent.js` calls it once for the node name / city / phone. Returns a single row or none — read-only, does not check anyone in. `get_service_node_geofence` was **not** given the contact fields — if a by-node-id contact lookup is ever needed, that's a follow-up ask (`supabase/PORTAL_REQUEST_node_agent_contact.md`).
- `get_service_node_geofence(p_node_id)` — redraw a known node's circle without a fresh nearest-node search (e.g. once a rider is already checked in and you have their `node_id` from presence data), also returns `rider_count`. Not used by the client app yet — no screen needs it until rider presence is wired for the rider app specifically.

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

**When to use a toast vs. inline error text — this is the actual standing rule, not just this one screen's choice:** a toast is for "you tried to do X but Y needs to happen first" nudges — transient, non-blocking, doesn't need to persist once read (the privacy-checkbox gate on sign-up is the first example). Inline text stays inline for anything tied to a specific field or a real failure that should stay visible until resolved (network errors, RPC failures) — those still render as `<Text style={styles.error}>` near what they're about, not a toast. Don't convert every existing inline error to a toast; the two serve different purposes.

### OTP auth (`apps/client/lib/otpAuth.js`)

Sign-up's UI has gone through two design passes now — currently: logo header (`assets/logo-horizontal.png`, the real wordmark+tagline lockup), title/subtitle, a single form card (phone field, Send OTP, privacy-policy consent checkbox linking to `https://www.nodelink.ng/privacy`). The earlier hero-card-with-feature-list version was replaced, not layered on top of. **Send OTP is enabled on phone validity alone — the privacy-checkbox gate happens inside the handler, not via `disabled`**: tapping it without agreeing shows a toast ("Please agree to the Privacy Policy to continue") instead of the button just sitting greyed out with no explanation. This was a deliberate correction from the first version (which disabled the button outright) — per direct feedback, silently-disabled buttons are worse UX than a live button that explains what's missing when tapped.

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
