# Portal request — record that the rider got the cash, and what happens when they didn't

Date: 2026-10-08
From: mobile (rider app)
Status: **draft, not yet sent.**

## Context

On a cash order nothing records that cash actually changed hands. The rider
enters the receiver's PIN, `rider_complete_delivery` marks the order
`delivered`, and the commission is posted to the rider's cash-debt ledger
(0041/0077). Delivery is treated as proof of payment.

Two things happen in the field that this doesn't cover:

1. **The sender pays the rider up front**, at pickup, instead of the receiver
   paying at the door. Today that looks identical to any other cash trip, so
   nobody (staff, sender, receiver) can see who paid.
2. **The receiver gives the PIN and then doesn't pay, or pays short.** The
   order completes, the rider owes commission on money they never received,
   and there is no record that anything went wrong.

Cash is the default payment method since 0077, so this is most orders.

## What mobile has built (2026-10-08, not yet run on a device)

A device-only stopgap in the rider app:

- On a cash order with no `customer_paid_at`, the active-job card and the
  delivery PIN sheet show "Have you received the ₦X?" with two answers:
  **Sender paid me** / **Receiver paid me**.
- It can be ticked at any point in the trip (so a sender paying at pickup is
  covered) and un-ticked.
- **Confirm Delivery stays disabled until one is ticked.**

The answer is stored on the phone only (`apps/rider/lib/cashReceived.js`). It
makes the rider stop and think; it is not something NodeLink can see, and a
reinstall loses it. The asks below are what turns it into a record.

## Ask 1 — an RPC to record who paid

```sql
rider_mark_cash_received(p_order_id uuid, p_paid_by text)  -- 'sender' | 'receiver'
rider_unmark_cash_received(p_order_id uuid)                -- rider ticked it by mistake
```

- Caller must be the order's assigned rider (`current_rider_id()`).
- Order must be a cash order with no `customer_paid_at`.
- Allowed from `assigned` through `in_transit` — it has to work **before
  pickup is marked**, because that is when a sender pays up front.
- Stores `cash_received_at`, `cash_received_from` on the order (or wherever
  suits you), and returns them in the rider's order reads so the app can show
  the server's answer instead of its own.

We asked for separate RPCs rather than a new parameter on
`rider_complete_delivery` because you told us in the remittance reply that
another overload makes existing calls ambiguous in PostgREST.

**Then, once a rider build that calls these is the minimum supported
version:** have `rider_complete_delivery` refuse a cash order with no
`cash_received_at`, with a message we can match on (for example
`cash not confirmed`). Until then please leave it accepting them, or riders
on the current build can't complete cash deliveries.

## Ask 2 — tell the customer who the rider says paid

If the rider marks **sender paid**, the receiver should not be asked for
money at the door, and the sender should be able to dispute it if it isn't
true. Could the customer-side order reads (and the tracking link) expose
`cash_received_from`, and could the sender get a notification along the lines
of "Your rider confirmed you paid ₦X in cash"? We will show it in the client
app's track-order screen once the field is there.

## Ask 3 — a non-payment outcome

What should a rider do when the receiver won't pay? Today the only route is
**Return to Sender** (`return_status`), which works when the rider still has
the parcel. Two cases need a decision from you:

- **Parcel still with the rider.** We think Return to Sender is right, with a
  new return reason `receiver_refused_to_pay`. Can you add that reason value
  (tell us the exact string), and confirm the sender then pays the fee on
  return as with other returns?
- **Parcel already handed over** (receiver gave the PIN, took the parcel,
  didn't pay or paid short). The order is `delivered` and the debt is posted.
  We'd like:

  ```sql
  rider_report_cash_shortfall(p_order_id uuid, p_received_kobo bigint, p_note text)
  ```

  callable by the assigned rider within some window after delivery, opening a
  case staff can review, with the commission for that order held out of the
  rider's debt (or reversed) while it is open. Whether the rider is ever let
  off, and what stops this being abused, is your call. We only need the
  status values so the app can show the rider where their report stands.

## Questions

1. Are the RPC names and the `'sender'` / `'receiver'` values fine, or do you
   want others?
2. Is there a third payer we should offer? (For example a third-party pickup
   contact on a third-party pickup order.)
3. Should a partial amount be recordable at Ask 1 (rider received ₦X of ₦Y),
   or is it all-or-nothing with shortfalls going through Ask 3?
4. For orders paid by card or POS (`customer_paid_at` set) the app shows no
   cash prompt at all. Confirm that is right for POS.
