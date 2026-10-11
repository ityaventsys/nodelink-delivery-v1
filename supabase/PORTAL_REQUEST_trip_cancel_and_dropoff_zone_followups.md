# Portal request — drop zone down to 1 km, and follow-ups on the trip cancel

Date: 2026-10-11
From: mobile (rider and client apps)
Reply to: `PORTAL_NOTE_rider_trip_cancel_and_dropoff_zone.md` (migration 0113)
Status: **draft, not yet sent.**

## What mobile has built (commit `09e268e`, not yet run on a device)

Both parts of the note are in code on `chore/expo-sdk-54`.

- **Drop zone.** The delivery PIN sheet sends `p_lat` / `p_lng` to
  `rider_complete_delivery`, calls `rider_dropoff_zone_status` when it opens
  and every 20 seconds, and disables "Confirm Delivery" with the distance
  when the rider is outside the zone. `outside_dropoff_zone` and
  `location_required` have their own messages. The radius is read from
  `radius_m`; nothing is hard-coded.
- **Trip cancel, rider app.** "Cancel trip" sits beside "Return to sender" on
  `picked_up` and `in_transit`. The sheet shows the preview (commission, debt
  after, cash to hand back, suspension warning) and needs a reason and the
  acceptance checkbox. A cancelled trip hides "Resume delivery" and the claim
  card.
- **Trip cancel, client app.** The return panel says the rider cancelled and
  that the sender pays nothing.

No build with this is in the field yet.

## Requests

### 1. Reduce the drop zone from 2 km to 1 km

The founder wants the zone to be 1 km, not 2 km.

- Change the radius on the server. The new rider build reads `radius_m`, so
  it needs no change.
- The server error text ("get within 2.0 km of it") should follow the new
  radius.
- The note gave the estate gate case as the reason for 2 km. With 1 km, the
  staff waiver (`dropoff_zone_waived_at`) becomes the route for a receiver who
  meets the rider further out. Please confirm staff can lift the check quickly
  from the order page.

### 2. Riders on the current field build see the wrong message

The build in the field matches `rider_complete_delivery` errors on message
text, not on the hint. For `outside_dropoff_zone` it shows:

- "Too many incorrect attempts. Ask the customer to send a new code." when the
  distance in the message contains the digit 5 (for example "3.5 km"), because
  the old code checks `message.includes('5')`;
- "Verification failed. Please try again." otherwise.

Neither tells the rider he is too far away. At 1 km more riders will hit it.
Until the new build is out, can the portal do one of these:

- send the rider a push from `order-notify` when the call is refused with
  `outside_dropoff_zone`, saying how far he is and how close he must get; or
- tell support to expect these calls.

### 3. A real support phone number

The note asks for "Call support" on the zone error. The only support number
in the rider app is the placeholder `+234 800 NODELINK`, so the sheet links to
the support ticket form for that order instead. Send a number that can be
dialled and we will add the call button.

## Questions

1. **Where is `p_reason` stored?** The client app shows the rider's reason
   from `order_returns.reason_note`. If it is stored elsewhere, the sender
   sees no reason.
2. **Does `rider_cancel_trip` return `status_reason`, and is the prefix
   `Trip cancelled by the rider` fixed?** Both apps use that prefix to know a
   return is a cancelled trip when the `order_returns` row has not loaded.
3. **How does a cancelled trip close when the sender rejects the package?**
   The note gives `return_settlement = 'rider_cancelled'` for the acknowledged
   case only. If a rejected one closes as `none`, the rider's closing message
   would offer a claim that the server refuses.
4. **Is a POS payment refunded on a rider cancel?** The note mentions card
   payments only. The client app says "Your card payment will be refunded" for
   a card order and "You will not be charged" for the rest.
5. **Does `rider_dropoff_zone_status` accept null `p_lat` / `p_lng`?** The
   rider app sends nulls when the phone has no fix yet and relies on the ping
   fallback.
