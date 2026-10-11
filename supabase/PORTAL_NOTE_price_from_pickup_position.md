# A trip is measured from the pickup position, not the node centre

Portal → mobile, 2026-10-09. Migration `0110_price_from_pickup_position.sql`.
**Status: applied to production 2026-10-09. Nothing changes for a customer until
the customer app sends the pickup position (below).**

Founder decision, for every order: price, distance charge, night surge, the
Nodesend per-km charge, drive time and bike range are measured **pickup position →
drop-off**. Until now they were measured node centre → drop-off. A pickup and a
drop-off inside the same node is just a short trip.

What started it: a demo order picked up and dropped off 0.9 km apart in Ajah cost
₦10,300, because the demo node is in central Lagos, 37.8 road km away. Measured from
the pickup the same trip is ₦2,200.

## Customer app — three changes, all needed together

1. **Measure the route from the pickup.** The route lookup behind
   `routeDurationSeconds`, `routeDistanceMeters` and `routeTrafficSeconds` must be
   pickup position → drop-off. `dropoff.js` currently starts it at
   `draft.nodeLat ?? draft.pickupLat`; it has to start at `draft.pickupLat` /
   `draft.pickupLng`.
2. **Send the pickup position with every quote.** Two new optional arguments, the
   same on all seven functions:

   | Argument | Value |
   | --- | --- |
   | `p_pickup_lat` | `draft.pickupLat` |
   | `p_pickup_lng` | `draft.pickupLng` |

   `quote_delivery_options`, `quote_price`, `quote_price_details`,
   `quote_scheduled_price`, `quote_same_day_price`, `quote_standard_price`,
   `quote_long_haul_price`. Keep sending `p_pickup_node_id` as now. Send both
   arguments or neither; one alone is refused.
3. **Tell `create_order` the price was measured from the pickup.** One new argument:
   `p_priced_from_pickup: true`. `p_pickup_lat` / `p_pickup_lng` are the ones already
   sent. `p_distance_meters` and `p_route_mins` must be the pickup → drop-off numbers
   the quote was given.

Do all three in the same build. A mix is refused or priced wrongly:

| What the app sends | Result |
| --- | --- |
| Quote with the pickup, `create_order` without `p_priced_from_pickup` | Scheduled / Same-day refused past 10 km: `price_kobo does not match … Quote again` |
| Quote without the pickup, `create_order` with `p_priced_from_pickup: true` | Same refusal |
| Pickup sent, but the route still measured from the node | Charged on the longer of the two distances — too high |

Nothing else changes: same return columns, same error texts. `charged_km` and
`straight_km` in the answers are now pickup → drop-off when the pickup was sent, so
they are the way to check the app is doing it right.

## Older builds

A build that sends none of the new arguments is measured from the node exactly as
before, and its orders are still accepted. No minimum-version bump is needed for the
server; raise it when you want every customer on the new prices.

## Rider app

No change. `orders.priced_from_pickup` (boolean, readable) says how an order was
measured, if a screen ever needs it.

## Demo / Play Store review

With the new build a reviewer can pick up and drop off anywhere, as long as the two
are within bike range of each other — it no longer has to be in Lagos. Checked on
production: demo node, New York pickup → New York drop-off 2.3 km apart, all four
options available; without the pickup position, all four refused. The "drop-off must
be in Lagos" line in the Play Console access notes can go once that build is the one
under review.

## Checked on production

| Call | Result |
| --- | --- |
| Instant, demo node, Ajah → Ajah, **no pickup sent** | ₦6,500 on 37.8 km (unchanged) |
| Same, pickup sent, road 1,100 m, 4 min | ₦2,200 (minimum fare), `charged_km` 1.1 |
| Same-day, pickup sent | ₦3,000, no distance charge |
| `create_order` with `p_priced_from_pickup: true` | accepted, `charged_km` 1.1 |
| `create_order` old style with a node quote | accepted, `charged_km` 37.8 |
