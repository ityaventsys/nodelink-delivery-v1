# Customer app: Standard is NodeSend-only, and interstate Standard (0157, 0158)

**For the next release.** The server side is live once 0157 and 0158 are applied. Old builds keep working; they just
can't book Standard until the app changes below ship.

## What changed on the server

1. **Standard is NodeSend-only.** `create_order` refuses Standard with `vehicle_type = 'BIKE'`
   ("Standard delivery is by NodeSend (van or car) only"). Inside a state, Standard is also refused while no NodeSend
   driver is active (today: none).
2. **`quote_delivery_options` has two new columns:** `interstate` (boolean) and `dropoff_state` (text). For
   `STANDARD`, `required_vehicle_type` is now always `NODESEND`. `available` / `reason` say whether the route is open
   ("No NodeSend vehicles yet…", "Standard delivery from Lagos to Oyo isn't available yet", …).
3. **Interstate** = drop-off in another state than the pickup node (an address inside an active node's circle counts
   as that node's state). Interstate Standard can't be booked with `create_order` any more; use the two new RPCs.

## Interstate booking

```
quote_standard_interstate(p_pickup_node_id, p_dropoff_lat, p_dropoff_lng,
                          p_package_weight_kg, p_length_cm, p_width_cm, p_height_cm,
                          p_first_mile boolean default false)
```

Returns one row: `price_kobo`, the parts (`first_mile_kobo`, `origin_handling_kobo`, `line_haul_kobo`,
`destination_fee_kobo`), `chargeable_kg`, `origin_state`, `dropoff_state`, `next_departure_at`, `expected_arrival_at`,
`cutoff_mins`, `carrier_name`, `first_mile_fee_kobo` (what first mile would add), the origin host
(`origin_host_name/address/phone/hours/park/lat/lng`) and the destination host (`destination_host_name/city`).
Length, width and height are **required** (price is on chargeable kg = max(weight, L×W×H÷5000)).

```
create_interstate_order(p_pickup_node_id, p_dropoff_label, p_dropoff_lat, p_dropoff_lng, p_receiver_phone,
                        p_price_kobo, p_package_weight_kg, p_package_type, p_length_cm, p_width_cm, p_height_cm,
                        p_first_mile, p_dims_source,            -- 'camera' or 'manual'
                        p_pickup_label, p_pickup_lat, p_pickup_lng,  -- required with first mile: where the host's driver collects (same state)
                        p_package_description, p_package_photo_url, p_customer_phone,
                        p_sender_name, p_sender_phone, p_dropoff_zone)
```

- `p_price_kobo` must equal the quote (no extra for a rider: there is no rider).
- Without first mile, the order's pickup is the origin host; show its address, phone, opening hours and the cut-off
  before `next_departure_at`.
- The order has `interstate = true`, `matching_mode = 'host'` and is never offered to riders. New readable columns:
  `interstate, route_id, origin_state, dropoff_state, first_mile, dims_source, first_mile_kobo, origin_handling_kobo,
  line_haul_kobo, destination_fee_kobo, next_departure_at, expected_arrival_at, verified_*` (host measurement, later),
  `size_adjustment_kobo`.
- Payment: recorded as cash for now, paid at the origin host before it leaves (still being decided).

## App work

- Standard: no vehicle choice; show "By van / truck".
- Standard asks for the size, measured with the camera (WebXR on Android Chrome, printed marker elsewhere) or typed;
  send `p_dims_source` accordingly.
- Interstate: drop at host vs "Host collects from me" (+ `first_mile_fee_kobo`), host details, departure and ETA.
- Tracking states for host handling come with increment 2.

## Update 2026-11-01 (0164): first mile priced like Scheduled, bus chosen from the collection time

First mile is no longer a flat route fee. It is the **Scheduled delivery price** of the trip from the sender's
collection address to the origin host, and the parcel takes the first bus whose cut-off is after the Scheduled
"arrives by" time. Build to this version; nothing on interstate has shipped yet, so there is no old build to keep.

**Quote** — four new optional parameters on `quote_standard_interstate`:

```
p_collect_lat, p_collect_lng   -- the sender's collection address (send whenever you have it, to show the offer)
p_collect_distance_m           -- Google road distance from that address to the origin host (metres)
p_collect_route_mins           -- Google drive minutes, same route
```

The origin host's position is in the first quote (`origin_host_lat` / `origin_host_lng`): quote once without
the drive, route address → host with Google, quote again with it. Without the drive, minutes are estimated from
straight-line km (the price may then be higher or lower than with Google's figures).

New / changed return columns:
- `first_mile_fee_kobo` — first-mile price **from this address** (null when no address was sent or first mile
  can't be offered). Show "Host collects from me for ₦X".
- `first_mile_unavailable_reason` — why it can't be offered (address outside the origin state, or a drive over
  120 minutes). Hide the option and show the text.
- `first_mile_route_mins`, `first_mile_due_at` — the drive and the time the collected parcel is due at the host.
- With `p_first_mile = true`, `next_departure_at` / `expected_arrival_at` are counted from `first_mile_due_at`, so
  a late booking shows tomorrow's bus. Say "Collected by <due time>; leaves <departure>".
- `p_first_mile = true` without a collection address is refused ("First mile needs the address…").

Night: a collection that can't finish before the 10pm closing starts at 4am — its due time and bus move to the
next day; it is not refused.

**Booking** — `create_interstate_order` gains `p_first_mile_distance_m`, `p_first_mile_route_mins` (send the same
values the quote got; the price is re-checked from them, a mismatch returns "the price changed … Quote again").
The collection address stays `p_pickup_label` / `p_pickup_lat` / `p_pickup_lng`.

New readable order columns: `first_mile_distance_m`, `first_mile_route_mins`, `first_mile_due_at`.

## Update 2026-11-01 (0165–0175): several hosts per state, host bookings, host tracking, delivery limit

All live and deployed (portal deployed 2026-11-01). **Customer app only; the rider app needs nothing**:
interstate orders are never offered to riders. No interstate screen has shipped yet, so build straight to
this. The two RPC signatures above are unchanged by this update.

### 1. Several hosts in one state; routes run one way between two hosts

- A route now joins **one origin host to one destination host, one direction**. A state can have several
  destination hosts (Gboko, Makurdi, Otukpo in Benue). The quote sends the parcel to the open destination host
  **nearest the drop-off** and returns it in `destination_host_name` / `destination_host_city`: show
  "Delivered by <host>, <town>".
- A host may deliver only within a distance (`routes.delivery_radius_km`). An address no host covers can't book
  Standard: `quote_delivery_options` returns `available = false` with a reason such as
  *"No partner host delivers to that part of Benue yet: the nearest is Gboko, 69 km away (delivers within
  40 km)"*, and `quote_standard_interstate` raises the same text. Show it as it is.
- **Origin host.** When several hosts in the sender's state serve that destination, the one nearest the sender
  is used: the collection address when `p_first_mile = true`, otherwise the pickup node. (0172: only the
  collection address of a first-mile quote counts, so the quote matches what `create_interstate_order` books.)
  **When the customer switches "Host collects from me" on or off, quote again with the matching `p_first_mile`
  and use that quote's price and host.** Today Lagos has one sending host, so the price won't change yet, but
  don't rely on that.

### 2. Orders booked at a host (walk-ins), with no pickup node

Senders outside Lagos have no node, so the partner host books for them from a private web link. Such an order:

- has **`pickup_node_id = NULL`**, `booked_at_host_id` = the host, `source = 'host'`, `interstate = true`, and
  `pickup_label` = "<host name>, <host address>";
- belongs to the sender's account (made from their phone number if new), so **it appears in the sender's order
  list and detail. Nothing there may assume a pickup node** (node name, node map pin, node agent contact).
  Use `pickup_label` and the origin host instead;
- texts the sender (reference, route, price paid to the host, bus time, tracking link) and the receiver (who is
  sending, from which town, expected day, tracking link) at booking. The app needn't do anything for that.

New readable column: `booked_at_host_id`.

### 3. Tracking: the hosts' steps, and the delivery PIN

The hosts mark each step from their link. New readable columns (granted to `authenticated`):

| Column | Set when |
|---|---|
| `host_received_at` | The sending host has the parcel (set at booking for host bookings) |
| `host_loaded_at`, `host_bus_note` | Loaded on the bus (note = bus or waybill number, optional) |
| `host_arrived_at` | Off the bus at the receiving host |
| `host_delivered_at` | Delivered to the receiver (with the PIN) |

**Order status for interstate: `created` → `in_transit` (when loaded) → `delivered`.** It never goes through
`assigned` or `picked_up`, and the rider fields stay empty: don't show "finding a rider" or a rider card.
Suggested timeline: Booked → At <origin host> → On the bus (<note>) → At <destination host> → Delivered,
using the timestamps above and `expected_arrival_at` for the ETA.

**Delivery PIN:** generated and texted to the receiver **when the parcel reaches the receiving host**
(`host_arrived_at`), not at pickup. The receiver gives it to the host at the door (6 digits, 5 wrong tries,
then the host sends a new one). If the app shows or re-sends the PIN, offer it only once `host_arrived_at` is
set, and say "give this PIN to <destination host> when they bring your parcel".

The host can record the size they measured: `verified_weight_kg`, `verified_length_cm`, `verified_width_cm`,
`verified_height_cm`, `verified_chargeable_kg`, `verified_at` (read-only; nothing is charged from it yet).

### 4. Payment

Cash, paid to the **sending host**: when the sender drops the parcel there (or to the host's driver when
collected). Say "Pay ₦X at <origin host>". Card payment for interstate is not open.

### 5. Delivery limit

An interstate parcel is late after **`expected_arrival_at` + 2 days** (booking + 2 days when the route has no
bus time set). If the app shows a "deliver by" time, use that, not Standard's 2 days from booking.

### 6. Removed

`routes.first_mile_fee` is dropped (unused since 0164). First mile is only ever `first_mile_fee_kobo` from the quote.
