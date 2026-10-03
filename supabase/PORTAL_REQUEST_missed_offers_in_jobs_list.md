# Portal request — keep a missed offer claimable from the rider's Jobs list

Date: 2026-10-03
From: mobile (rider app)
Status: **answered — portal `0089`, live 2026-10-03** (reply:
`nodelink-portal/supabase/docs/2026-10-03_reply_missed_offers_and_offer_push.md`).
One follow-up ask is open — see the end of this file.

## Problem

1. An order is offered to a rider (`status = 'assigned'`, `assigned_rider_id = rider`).
2. The rider doesn't answer — phone in a pocket, app closed, no network.
3. The offer expires (0067) and the order goes back to `created`, unassigned.
4. From then on `rider_available_orders()` no longer returns that order to
   that rider, so the rider's Jobs tab shows "no jobs" while an open order
   sits at their node. If no other rider is checked in, nobody can take it.

As far as mobile can tell from the docs (not verified against the live
function), step 4 is the "has not rejected" filter: expiry is recorded in
`order_rider_rejections` like a decline, and the read path excludes those
rows. `rider_accept_order` itself ignores the ledger, so only the listing is
in the way.

## Ask

In `rider_available_orders()`, for unassigned `created` orders at the rider's
checked-in node:

- **Keep listing** orders whose offer to this rider merely **expired**
  (outcome `ignored` / `ignored_customer_pick`).
- Keep hiding orders the rider **explicitly declined** — unless you'd rather
  list those too; mobile has no preference.
- Add one column so the app can label the row: `missed_offer boolean`
  (true when this rider previously let an offer for this order expire).

No change wanted to auto-match: it should still skip a rider who ignored the
order. This is only about the rider being able to see and manually claim it.

## What mobile did meanwhile

`apps/rider/lib/missedOffers.js` keeps offers that lapsed **while the app was
running** and lists them on the Jobs tab with a "Missed offer" badge; Claim
calls `rider_accept_order` as usual, and a `already taken` / `no longer
available` error removes the card. Limits of that workaround:

- An offer made while the app wasn't running never reaches the phone, so it
  can't be listed — the main case this request exists for.
- The app can't read the order after withdrawal (RLS), so a card can be stale
  until the rider taps Claim; entries are dropped after 30 minutes.

The app already reads `missed_offer` from the RPC row for the badge, so once
the column ships no app release is needed for the label; the local list can
then be removed.

## Please confirm

- Whether the exclusion in step 4 is what the live function does.
- Whether `rider_accept_order` accepts a `created` order from a rider with an
  `ignored` row for it (the workaround depends on this).

## Follow-up after the reply (2026-10-03)

Done in the rider app in response to 0089:

- `lib/missedOffers.js` removed; the Jobs tab shows the server's rows, badged
  from `missed_offer`.
- Tapping an `order_offer` push opens the Jobs tab (live offer → the popup is
  on top anyway; lapsed → the missed offer is listed there).
- A foreground `order_offer` push shows no banner/sound (the popup is ringing).
- The Expo push token is no longer fetched or registered — FCM token only.
- Account → "Keep job alerts working" walks the rider to the battery
  optimisation screen.
- The local `order-offer-<orderId>` notification is kept as a fallback for
  when the push doesn't arrive; not yet checked on a device that the push and
  the local one replace each other.

**Answered — portal `0090` `unregister_device_token` (drafted, not applied as
of the reply).** Both apps now call it before `signOut()`, best-effort, so
nothing breaks before it is applied. Original ask: deleting this device's token on logout.
`device_tokens` is revoked from `authenticated` (0033) and only
`register_device_token` exists, so the app has no way to remove a row. Ask:
`unregister_device_token(p_token text)` — deletes the caller's row for that
token (no-op when absent). The rider app will call it from `session.clear()`.
