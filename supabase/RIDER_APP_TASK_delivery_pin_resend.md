# Rider app task — delivery-PIN resend button

For the rider team, not the portal — `apps/rider` in this monorepo is a
UI-only skeleton (no backend wiring), so this can't be built here. Handing
this off as a self-contained spec since the real rider app lives on a
different system/team.

Status: **backend live** — migration `0049` is applied (confirmed as part
of later work, see `PORTAL_REQUEST_delivery_pin_server_trigger.md`). See
`supabase/PORTAL_REQUEST_delivery_pin_server_trigger.md` for the full
context — short version: the customer gets a 6-digit verification code by
SMS once the rider marks an order `picked_up` (auto-sent server-side now,
no rider-app change needed for that part). This task is the resend path:
if the receiver claims they never got it and the rider has arrived, the
rider needs a way to ask for a fresh one — without ever seeing the code
themselves.

## The RPC

```sql
select rider_request_pin_resend(p_order_id);  -- returns boolean, never the PIN
```

- Call it with the rider's own authenticated Supabase session — the same
  one already used for `rider_mark_picked_up()` etc. No anon key, no
  service role.
- Server-side, it checks the caller is that order's `assigned_rider_id`,
  requires the order to be `picked_up` or `in_transit`, and rate-limits to
  one resend per 60 seconds (based on when the PIN was last generated).
- The response is a plain boolean. **The PIN is never in the response, in
  any form** — don't build any code path that expects to parse, log, or
  display a code from this call. If a future response ever contains
  something that looks like a PIN, that's a portal-side regression to flag
  immediately, not something to surface in the UI.

## Suggested UI

- A "Resend code" action on the active-delivery screen, visible only while
  the order is `picked_up`/`in_transit` and assigned to the signed-in
  rider (mirror whatever gate you already use to show pickup/delivery
  actions).
- On tap: call the RPC. On `true`, show a brief confirmation ("Code
  resent to the receiver") — don't claim success before the call resolves.
- On error: show a generic failure message, and specifically detect the
  rate-limit case so it reads as "try again in a bit" rather than a hard
  failure. **Resolved** — exact error strings, confirmed directly from the
  live function definition (`0054_customer_update_receiver_phone.sql`,
  which refactored this function's internals but not its error text):
  - `rider_request_pin_resend: no authenticated rider session`
  - `rider_request_pin_resend: order not found`
  - `rider_request_pin_resend: order is not assigned to you`
  - `rider_request_pin_resend: order is <status>, not eligible for a PIN resend`
  - `rider_request_pin_resend: a code was just sent — wait a moment before requesting another`
    — this is the rate-limit case; match on it specifically for the
    "try again in a bit" UI, generic failure for the other four.
- Consider disabling the button for ~60s after a successful tap client-side
  too, as a UX nicety — the server enforces the real limit regardless, so
  this is just to avoid an obviously-doomed second tap, not a security
  control.

## Testing while building

You can exercise the RPC directly against the dev/staging DB before wiring
any UI:

```sql
select rider_request_pin_resend('<a real order id, picked_up or in_transit, assigned to your test rider>');
```

Confirm: returns `true` on a valid call, rejects for an order not assigned
to the calling rider, rejects for a `created`/`assigned`/`delivered` order,
and rejects on a second call within 60 seconds of the first.
