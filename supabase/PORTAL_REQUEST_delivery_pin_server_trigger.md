# Portal request — trigger delivery-PIN generation server-side, not from either mobile app

Status: **portal replied 2026-09-15** with migration `0049_delivery_pin_server_trigger.sql`
(drafted, **not yet applied** — waiting on the client's secret, seeded below).
Reply: `nodelink-portal/supabase/docs/2026-09-15_reply_delivery_pin_server_trigger.md`.
Related but separate: the `function get_random_byte(integer) does not exist`
error reported against `generate_delivery_pin` on an order that was already
`in_transit` before `0048` shipped — being investigated directly with the
portal over chat, not tracked here. This doc is about *where the call
happens*, not that bug.

---

## Portal reply — migration `0049` (drafted, not yet applied)

- **§1 trigger moment: `picked_up`, not `in_transit`.** No code path has
  ever set `in_transit` (confirmed by the portal, not assumed); the
  founder confirmed `picked_up` is fine for now. **Client-side: confirmed
  acceptable** — the rider app already calls `rider_mark_picked_up()` for
  its own pickup step, so this fires off the rider's existing action with
  no new rider-app code and, critically, without the PIN ever passing
  through the rider app.
- **§2 server-to-server call:** `pg_net` POST from the portal's DB
  (fire-and-forget — PIN is still generated/stored even if the SMS leg
  no-ops) to this repo's `send-delivery-pin`, authenticated with a shared
  secret in an `x-pin-secret` header instead of a customer session.
  **Done and deployed.** `supabase/functions/send-delivery-pin/index.ts`
  now accepts either a customer bearer token (unchanged path) or a
  matching `x-pin-secret` header (new trusted-server path, skips the
  `customer_id` ownership check since the portal already verified the
  caller before reaching us). `DELIVERY_PIN_SEND_SECRET` is set on the
  shared project (`kkwixixyzoywomnlbijm`) and the function is redeployed
  with the check live. **Value shared with the portal directly, never
  committed to this file** — same reasoning the portal gave for not
  putting it in a migration.
- **§3 manual button stays permanently**, not just as a stopgap — portal
  confirmed it's the intended fallback path for whenever the auto-trigger's
  SMS leg fails, unchanged behavior/error text. No client action.
- **§4 `rider_request_pin_resend(p_order_id)` — built.** Verifies
  `assigned_rider_id`, requires `picked_up`/`in_transit` status,
  rate-limited to one generate per 60s, returns only `true`. Rider-app +
  portal work, nothing for this repo to build.

Open item back to the portal: secret is set and deployed on our side —
share it with them directly, then they apply `0049` and seed the vault
secret on their side.

**Also needed for the rider team** (spec'd separately in
`supabase/RIDER_APP_TASK_delivery_pin_resend.md`, since `apps/rider` here
is just a skeleton and the real build happens on the rider team's own
system): the exact error strings/codes `rider_request_pin_resend` raises
for (a) caller isn't the assigned rider, (b) order isn't `picked_up`/
`in_transit`, (c) rate-limited (<60s since last generate) — the rider app
needs to tell "try again in a bit" apart from a hard failure.

---

## Background

`generate_delivery_pin(p_order_id)` (portal migration `0048`, see
`supabase/README.md` → "Delivery-PIN SMS") only generates the 6-digit code
and hands it back once, plaintext — by the portal's own design, sending is
left to whichever app calls it. Today that's this client app's own
`send-delivery-pin` edge function (reuses `send-sms-hook`'s Termii setup).

Until 2026-09-15, `apps/client/app/(main)/track-order.js` called
`generate_delivery_pin` **automatically** the first time the tracking
screen mounted with `status === 'in_transit'` (via `sendDeliveryPin()` in
`apps/client/lib/deliveryPin.js`, gated by `hasSentDeliveryPin()`/
`markDeliveryPinSent()` to fire at most once per device). That auto-fire
has been stripped client-side (see "What we changed" below), but the
underlying design question — who should trigger this, and when — stands.

## Why neither mobile app should be the trigger

- **The customer/client app is the wrong trigger.** It only fires if and
  when the customer happens to have the tracking screen open after the
  rider goes `in_transit`. If they never open the app, the receiver never
  gets a code. It also means a portal-side bug in `generate_delivery_pin`
  surfaces as a failure on an unrelated customer-facing screen instead of
  in the backend where it belongs — which is exactly what happened with
  the `get_random_byte` error above.
- **The rider app must never trigger this either**, even though "rider
  starts the trip" is the right *event* to key off of. `generate_delivery_pin`
  returns the plaintext PIN to its caller — if the rider's own app ever
  received it, the rider could learn the code before delivery, defeating
  the entire point of asking the receiver for it.

## What we're asking for

Move the trigger to a portal-owned mechanism — a DB trigger on `orders`
(or folded into whichever RPC already flips `orders.status` to
`in_transit`, if one exists) that calls `generate_delivery_pin` itself the
moment that transition happens. No mobile app in the loop for the
*generation* step, from either side.

Sending still has to land wherever the SMS actually goes out. Portal's
call between:

1. **Portal makes a server-to-server call** (e.g. `pg_net`) to this
   client's `send-delivery-pin` edge function, passing `order_id` + the
   plaintext PIN. That function currently authenticates by trusting the
   *caller's own customer session* (checks `orders.customer_id` against the
   bearer token's `auth.uid()`) — a server-triggered call has no customer
   session, so we'd add a separate service-role/shared-secret auth path
   alongside the existing one (not instead of it — the manual "Resend
   code" button, kept client-side either way, still needs the customer-JWT
   path).
2. **Portal takes over sending entirely** — contradicts the portal's
   stated "we don't send SMS" position from the original `0048` doc, so
   we're assuming (1) unless that's changed.

## What we changed client-side already (mobile-owned, no portal input needed)

`track-order.js` no longer auto-fires `generate_delivery_pin` on screen
mount. The PIN card now always shows once `status === 'in_transit'`, with
an explicit **"Send verification code"** button when none has been sent
yet, and **"Resend code"** after (unchanged otherwise). This is a
stopgap: it stops a portal-side bug from being triggered by a silent
screen-mount effect and stops the code being sent+invalidated on a
schedule the customer doesn't control, but it does **not** fix the
reliability problem — sending still depends on the customer opening the
app and tapping the button. The real fix is the server-side trigger above.

## Rider-initiated resend

Separate ask, same shape as above: the rider, on arrival, needs a way to
trigger a resend if the receiver claims they never got a code — without
ever seeing the code themselves. If the rider learned the PIN, they could
just complete delivery without the receiver actually confirming anything,
which defeats the feature.

`generate_delivery_pin` can't be the endpoint the rider app calls for this
— it hands the plaintext PIN back to its caller, so calling it from the
rider app would leak the code to the rider even if the rider-app UI never
displays it.

We'd need a distinct, portal-owned RPC — e.g.
`rider_request_pin_resend(p_order_id)` — that:

- verifies the caller is the order's `assigned_rider_id` (not just any
  authenticated rider),
- internally does the same regenerate-and-send as today's flow, and
- returns only `ok` / an error to the rider — **never the PIN itself**.
- is rate-limited, so a rider repeatedly tapping it can't spam the
  receiver with SMS.

This is rider-app + portal work; nothing for this client repo to build,
but flagging it now since it's the same underlying trigger/send mechanism
as the section above — worth designing both together rather than bolting
this on afterward.

## Open questions for the portal

1. Can you add the `orders`-status trigger described above, or fold this
   into an existing status-transition RPC if one already handles
   `in_transit`?
2. Are you willing to make an outbound call to our edge function per (1)?
   If so we'll add the service-role/shared-secret auth path to
   `send-delivery-pin` and send you the URL + header shape.
3. If neither lands soon, we'll keep the manual button as the long-term
   behavior rather than re-adding an automatic client-side trigger — let
   us know either way so the code comments stop calling it a stopgap.
4. Can you add `rider_request_pin_resend(p_order_id)` per above, gated to
   the assigned rider and never returning the PIN value? This is
   independent of §1–3 and can ship on its own timeline.
