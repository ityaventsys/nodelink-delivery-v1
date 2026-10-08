# Distance charge on Scheduled and Same-day, per-km charge on Nodesend

Portal → mobile, 2026-10-08. Migration `0104_distance_charge_scheduled_same_day_nodesend.sql`.
**Status: LIVE on the production database since 2026-10-08.** The Nodesend rate
is set to ₦50 per km.

## What changes

| Option | Price before | Price after |
| --- | --- | --- |
| Instant | base + km + minutes | unchanged for a bike |
| Scheduled | ₦20 × promised minutes | + **₦60 per km after the first 10 km** |
| Same-day | flat ₦3,000 | + **₦60 per km after the first 10 km** |
| Standard | flat ₦6,000 | unchanged |
| Nodesend, any option | same as a bike (plus its weight card) | + a **per-km vehicle charge** from the first km |

All of it plus the weight charge, as before. The rates and the included km are
settings (`/pricing`), so never hard-code them. The Nodesend rate is ₦50 per km
today. A distance charge is rounded up to the next ₦100.

The km are measured exactly as for Instant since 0092: the road distance you
send, never less than the straight line from the node; if you send none, the
straight line × 1.3.

Example, Ajah node → Computer Village, 45.9 km by road, 66 min, bike, 1 kg:
Scheduled ₦3,960 → **₦6,160**; Same-day ₦3,000 → **₦5,200**.

## What the client app must send

Four new optional arguments, the same on all three quote functions, and one on
`create_order`. Use the route you already fetch for the Instant quote.

```ts
const distanceArgs = {
  p_pickup_node_id: nodeId,
  p_dropoff_lat: dropoff.lat,
  p_dropoff_lng: dropoff.lng,
  p_distance_meters: route.distanceMeters,   // road metres; omit if the lookup failed
}

await supabase.rpc("quote_scheduled_price", {
  p_duration_seconds, p_package_weight_kg, p_length_cm, p_width_cm, p_height_cm,
  p_vehicle_type, ...distanceArgs,
})
await supabase.rpc("quote_same_day_price", {
  p_package_weight_kg, p_length_cm, p_width_cm, p_height_cm, p_vehicle_type, ...distanceArgs,
})
await supabase.rpc("quote_standard_price", { /* same as Same-day */ })

await supabase.rpc("create_order", {
  /* everything you send today */
  p_distance_meters: route.distanceMeters,   // the SAME number the quote got
})
```

Always name `p_vehicle_type` in the quote calls (a call with only the weight is
ambiguous between two versions of the function; that was already so).

New columns on all three quote results (old columns unchanged):

| Column | Meaning |
| --- | --- |
| `distance_basis` | `road` (you sent a distance), `straight_line` (you didn't: an estimate), `none` (no node/drop-off sent: no distance charged) |
| `charged_km` | km the price is charged on |
| `distance_charge_kobo` | the option's distance charge (0 for Standard) |
| `vehicle_distance_kobo` | Nodesend's per-km charge (0 for a bike) |

`price_kobo` already includes both. On Same-day, `option_base_kobo` is now
3,000 + the distance charge. On Scheduled, `rbt_base_kobo` is still the time
part only.

Instant: `quote_price` returns the new total by itself. `quote_price_details`
has one more column, `vehicle_distance_kobo`. Keep sending `p_distance_meters`
to both the Instant quote and `create_order`.

## What happens if the app is not updated

- A Scheduled or Same-day order **within 10 km** by bike: works as today.
- **Beyond 10 km**, or any non-Instant Nodesend order once a Nodesend rate is
  set: the old quote call returns the old price (`distance_basis = none`) and
  `create_order` refuses it:
  `create_order: price_kobo does not match the Same-day quote (expected … ). Quote again`
  or, from the older `create_order` versions,
  `create_order: price does not include the distance charge for this trip (NGN … for about … km). Update the app and quote again`.
- If the quote was given a distance and `create_order` was not (or a different
  one), the prices differ and the order is refused the same way. Send the same
  number to both.

## On the order

`orders.option_base_kobo` includes the option's distance charge;
`orders.modifiers_kobo` (always 0 until now) is the Nodesend per-km charge;
new readable columns `orders.quoted_distance_m` and `orders.charged_km`.
`price_kobo = option_base_kobo + cargo_surcharge_kobo + modifiers_kobo + price_boost_kobo`
still holds. Commission and the rider's share are worked out as before
(20% of everything except the customer's extra), so `estimated_rider_earning_kobo`
on offers rises with the price and needs no change in the rider app.
