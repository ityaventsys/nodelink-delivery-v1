# Rider job card: show the trip distance and time

Portal → mobile, 2026-10-09. Migration `0111_rider_job_card_trip_distance_and_time.sql`.
**Status: applied to production 2026-10-09. The numbers are there; the card does not
show them until the rider app is updated.**

Founder ask: the card that shows a rider a new order must show how far the trip is
(km) and about how long it takes.

## What the server now returns

`rider_available_orders()` has three new columns, at the end. Same call, no new
arguments. They are on every row: offers and the rider's own jobs.

| Column | Type | Meaning |
| --- | --- | --- |
| `trip_km` | numeric, 1 decimal | Road km, pickup → drop-off |
| `trip_mins` | integer | Drive minutes, pickup → drop-off |
| `trip_estimated` | boolean | `false` = the route the customer was quoted on (measured by Google). `true` = estimated by the server from the straight line |

`distance_meters` (straight line, pickup → drop-off) is unchanged. Use `trip_km` on
the card instead of it: `distance_meters` is shorter than the road.

Any of the three can be null on an order with no drop-off position. Show nothing
then.

## Rider app

1. `lib/orders.js`, where the `rider_available_orders()` row is mapped (next to
   `distance_meters`): carry the three columns through.

   ```js
   trip_km: row.trip_km != null ? Number(row.trip_km) : null,
   trip_mins: row.trip_mins != null ? Number(row.trip_mins) : null,
   trip_estimated: row.trip_estimated === true,
   ```

2. `components/OrderAlertModal.js` (the new-order card) and the list on
   `app/(main)/jobs.js`: show one line, for example above the route box.

   | `trip_estimated` | Line |
   | --- | --- |
   | `false` | `3.4 km · 12 min` |
   | `true` | `About 3.4 km · about 12 min` |

   60 minutes or more: `1 h 05 min`.

Do not call Google from the card for this. The card rings for 2 minutes and is
polled every 5 seconds; the server already has the numbers.

## Why some are estimates

Until the customer app sends the pickup position (`PORTAL_NOTE_price_from_pickup_position.md`),
an order's quoted distance and time start at the node centre, not at the pickup. Those
would mislead the rider, so the server estimates the trip from the real pickup
position instead: straight line × 1.3, at 40 km/h (both are pricing settings). Once
the customer app is updated, new orders come back with `trip_estimated = false`.

An order made at a node's counter has the node as its pickup, so its quoted numbers
are already right and it is not an estimate.

## Not included

The rider's own distance to the pickup. The app has the rider's GPS and the pickup
position (`pickup_lat`, `pickup_lng`) and can work that out itself if the card should
show it too.

## Checked on production

The demo order from 2026-10-08 (Ajah → Ajah, 0.9 km apart, quoted on 37.8 km from the
node): `trip_km` 1.1, `trip_mins` 2, `trip_estimated` true.
