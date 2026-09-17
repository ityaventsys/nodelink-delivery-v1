# Supabase (phase 1)

## CLI workflow

The Supabase CLI is installed separately from the Node workspace. Run these commands from the repository root:

```bash
npm run supabase:version
npm run supabase:status
npm run supabase:start
npm run supabase:stop
npm run supabase:migration -- add_rider_presence_policy
npm run supabase:db:push
npm run supabase:db:pull
npm run supabase:types
```

The local project configuration is `supabase/config.toml`. Link it to the remote project before using `db push`, `db pull`, or `types` against production:

```bash
supabase link --project-ref YOUR_PROJECT_REF
```

Never commit database passwords, service-role keys, or generated `.temp` files.

Do this before wiring real auth or maps.

Same project for client and rider.

**Status:** `clients` (order/account identity) is the only table mobile
migrations create. `service_nodes` and `riders` are real, portal-owned
tables with live data — mobile never creates, alters, or drops either.
An earlier version of `migrations/` wrongly guessed minimal versions of
both and dropped the real ones twice in the process; that's retired via
`20260902110000_retire_guessed_schema.sql`, along with `orders`,
`node_riders`, and the RPCs that depended on them (`find_service_node`,
`node_has_riders`, `create_order`, `clock_into_node`, `clock_out`) — all
built against either guessed columns or a wrong model of rider presence
(the portal already has `rider_self_check_in(lat, lng)` /
`rider_location_ping(lat, lng)`, which mobile has no business duplicating).
See DEVELOPMENT.md → "Service nodes / rider presence" for the full story
and current state (client-side mock, pending a real read path from the
portal side).

## Must exist

1. Phone provider enabled under Authentication -> Providers, plus the
   **Send SMS Hook** pointed at `functions/send-sms-hook` (delivers via
   Termii — see below). Termii isn't one of Supabase's built-in SMS
   providers, so delivery has to go through this hook rather than a
   dashboard provider dropdown.
2. RLS on every table mobile touches. Today that's just `clients`, scoped
   to the caller's own row.
3. Not mobile's to build — ask the portal side for either a read path or
   explicit instructions before writing anything against these:
   - Real node lookup / geofence check (replaces the current client-side
     `STUB_SERVICE_NODES` mock)
   - Rider presence (`rider_self_check_in` / `rider_location_ping` already
     exist on the portal side)
   - `orders` — mobile-owned (confirmed). Real table + `create_order()` RPC now live, see `20260904000000_orders_and_create_order.sql` and DEVELOPMENT.md → "Orders." Rider matching/assignment still open — do not build against that part yet.

## Identity

`clients` is order/account identity for the customer side only, one row
per `auth.uid()`, RLS-scoped to the caller's own row.

Rider identity (`riders`, linked via a separate `auth_user_id` column —
NOT its primary key) is portal-owned. A `riders` row is only ever created
by `approve_rider_application()` after full human-reviewed onboarding —
never by any mobile code, never keyed by `auth.uid()` directly. See
DEVELOPMENT.md for the incident that made this distinction load-bearing.

## Migrations

Append-only files in `migrations/`. Never edit a file that already ran on
shared staging — retire something by adding a new migration that undoes
it (see `20260902110000_retire_guessed_schema.sql`), not by editing the
original.

## OTP delivery (Termii via Send SMS Hook)

Supabase generates and verifies the OTP itself; the hook only delivers it.
Client stays on plain `supabase.auth.signInWithOtp({ phone })` /
`verifyOtp({ phone, token, type: 'sms' })` — no custom session logic, no
Termii key anywhere in the app.

```bash
npx supabase functions deploy send-sms-hook --no-verify-jwt
npx supabase secrets set TERMII_API_KEY=... TERMII_SENDER_ID=NodeLink
```

Then in the dashboard: Authentication -> Hooks -> Send SMS hook -> HTTPS,
point it at the deployed function URL, click "Generate secret", and:

```bash
npx supabase secrets set SEND_SMS_HOOK_SECRET=v1,whsec_<generated>
```

Local dev needs the same hook wired in `supabase/config.toml`:

```toml
[auth.hook.send_sms]
enabled = true
uri = "http://host.docker.internal:54321/functions/v1/send-sms-hook"
secret = "env(SEND_SMS_HOOK_SECRET)"
```

## Places search proxy (Google Places API (New))

Same reasoning as the Send SMS Hook: the real Google Places key lives only
here, never in the app. Unlike `send-sms-hook`, this one deploys **with**
default JWT verification — calls come straight from the app with a real
user session, not from another Supabase service with its own signed
payload, so there's no `--no-verify-jwt` flag here.

```bash
npx supabase functions deploy places-proxy
npx supabase secrets set GOOGLE_PLACES_SERVER_KEY=...
npx supabase secrets set GOOGLE_ROUTES_SERVER_KEY=...
npx supabase secrets set GOOGLE_GEOCODING_SERVER_KEY=...
```

Each key should be restricted (Cloud Console) to just the one API it's
for — "Places API (New)", "Routes API", "Geocoding API" respectively —
under API restrictions. Application restrictions (IP addresses — Edge
Functions run from a known, stable egress range) are worth setting if
practical, but the API restriction is the one that actually limits what a
leaked key could do.

Client calls it via `apps/client/lib/placesProxy.js`
(`autocompletePlaces()` / `getPlaceDetails()` / `getRouteDuration()` /
`reverseGeocodeZone()`), which wraps
`supabase.functions.invoke('places-proxy', ...)` — never a direct call to
Google from the client. `reverseGeocodeZone()` (action `reverse-geocode`,
classic Geocoding API) is best-effort/optional — used for `orders.dropoff_zone`,
see `DEVELOPMENT.md` → "Delivery options, Scheduled pricing, dropoff zones".

## Delivery-PIN SMS (`send-delivery-pin`, reuses the Termii setup above)

The portal's `generate_delivery_pin(p_order_id)` RPC (migration `0048`,
their side) only generates the 6-digit code and hands it back once,
plaintext — by their own design, they never send SMS. This function is
the client's own delivery half, and deliberately reuses the *same*
Termii secrets `send-sms-hook` already has rather than needing new ones.

```bash
npx supabase functions deploy send-delivery-pin
```

No new secrets — `TERMII_API_KEY`/`TERMII_SENDER_ID` from the OTP setup
above already cover this. Deployed **with** default JWT verification, same
reasoning as `places-proxy`: the app calls it directly with a real
customer session.

Client flow lives in `apps/client/lib/deliveryPin.js`
(`sendDeliveryPin(orderId)`): call `generate_delivery_pin` first, then
`supabase.functions.invoke('send-delivery-pin', { body: { order_id, pin } })`
with the plaintext PIN it just got back. This function independently
re-checks order ownership (`orders.customer_id` against the caller's own
verified session) before sending anything — it doesn't trust the
`order_id` blindly just because the caller is authenticated. See
`DEVELOPMENT.md` → "Delivery PIN verification" for the auto-send-once /
manual-resend UI this feeds (`track-order.js`).
