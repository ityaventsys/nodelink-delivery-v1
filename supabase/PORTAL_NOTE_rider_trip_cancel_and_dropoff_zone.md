# Rider cancels a started trip, and ending a trip only inside the drop zone

Portal → mobile, 2026-10-11. Migration `0113_rider_trip_cancel_and_dropoff_zone.sql`.
**Status: applied to production 2026-10-11, and `order-notify` is deployed. The drop zone
is enforced now for every rider build. The trip cancel appears when the rider app ships
the button.**

Two founder rules:

1. A rider may cancel a trip he has started, but only if he accepts to be charged
   NodeLink's commission for it.
2. A rider can only enter the PIN and end a trip when he is inside the drop zone
   around the drop-off point. The zone is wide (2 km) because some estates do not let
   bikes in after 6 pm and the receiver comes out to the gate.

---

## 1. Rider cancels a started trip

### The rule

- Allowed while the order is `picked_up` or `in_transit` and no return is under way.
- The rider must tick/confirm that he accepts the commission charge. The amount is
  charged immediately to his cash balance (what he owes NodeLink). It is the same
  commission NodeLink would have earned on the delivery.
- He takes the package back to the sender. The order behaves exactly like a return
  (0094): it stays `in_transit` with `return_status = 'in_progress'`, and the return
  row has `reason_code = 'rider_cancelled'`.
- The sender confirms in the client app with the existing `customer_acknowledge_return`
  (or staff do it in the portal). The order closes as `returned` with
  `return_settlement = 'rider_cancelled'`.
- Money: the customer pays nothing, the rider earns nothing. A card payment is queued
  for refund. If the rider had recorded that the sender paid him in cash, he must hand
  that cash back.
- No strike. It cannot be undone: `rider_withdraw_return` refuses
  (hint `trip_cancelled_by_rider`), and so does `rider_file_return_claim`.

### Rider app

**Step 1 — show the charge before he confirms**

```js
const { data, error } = await supabase.rpc('rider_cancel_trip_preview', { p_order_id: order.id });
const p = data?.[0];
```

| Column | Meaning |
| --- | --- |
| `allowed` | `false` = do not offer the cancel |
| `blocked_reason` | `not_started` (order is not picked up yet) or `return_exists` |
| `commission_kobo` | What he will be charged |
| `price_kobo` | The order price |
| `refund_sender_kobo` | Cash the sender already gave him, which he must hand back (0 if none) |
| `cash_debt_after_kobo` | His cash balance after the charge |
| `cash_debt_limit_kobo` | The limit at which a rider is suspended from new jobs |
| `will_suspend` | `true` = this charge takes him to the limit; warn him |

**Step 2 — confirm screen**

Suggested text:

> Cancel this trip?
> You will be charged NodeLink's commission of ₦{commission}. It is added to what you
> owe NodeLink. You will not be paid for this trip, and you must take the package back
> to the sender.

Add, when `refund_sender_kobo > 0`: "Give the sender back the ₦{refund} they paid you."
Add, when `will_suspend`: "This takes you to your cash limit. You will not get new
jobs until you pay NodeLink."

A reason is required (free text, or your reason picker joined into one string), plus
a checkbox "I accept to pay the commission".

**Step 3 — cancel**

```js
const { data, error } = await supabase.rpc('rider_cancel_trip', {
  p_order_id: order.id,
  p_reason: reason,
  p_accept_commission: true,   // only when he ticked the box
  p_lat: coords?.latitude ?? null,
  p_lng: coords?.longitude ?? null,
});
```

Returns the order row, now `in_transit` + `return_status: 'in_progress'`. From here the
existing "Returning to sender" screen applies, with two differences:

- hide "Receiver turned up? Resume delivery" (it will be refused);
- say "You cancelled this trip" instead of the receiver-side reason.

To know it is a cancelled trip after a restart: `order_returns.reason_code ===
'rider_cancelled'` for the open return (the rider can read his own rows;
`commission_charged_kobo` is on the same row), or `orders.status_reason` starting with
`Trip cancelled by the rider`.

Errors (match on `error.hint`):

| Hint | Meaning |
| --- | --- |
| `commission_consent_required` | `p_accept_commission` was not true |
| `reason_required` | Empty reason |
| `not_started` | Order is not `picked_up` / `in_transit` |
| `return_exists` | A return is already under way |

Where to put the button: on the `picked_up` and `in_transit` states of
`app/active-job.js`, next to "Return to sender". Keep both: "Return to sender" is for
a problem on the receiver's side (the sender then pays for the trip); "Cancel trip" is
the rider's own choice (he pays the commission).

### Client app

- New push, `data.type = 'order_trip_cancelled'`: "Your rider cancelled the trip. The
  rider is bringing NL-… back to you. His reason: …. You will not pay for this
  delivery."
- The order shows as a return in progress, as today. When
  `order_returns.reason_code === 'rider_cancelled'`, word it as "Your rider cancelled
  this trip and is bringing the package back. You will not be charged." and do not
  show "pay the rider in cash".
- "I have received my package back" calls `customer_acknowledge_return` as today.
  `customer_reject_return` also still works (the package then goes to the node).
- After closing: `status = 'returned'`, `return_settlement = 'rider_cancelled'` =
  nothing to pay.

---

## 2. Ending a trip only inside the drop zone

### The rule

`rider_complete_delivery` now refuses when the rider is more than 2 km (straight line)
from the order's drop-off point. The check comes before the PIN check, so a rider who
is too far away does not use up PIN tries.

Not checked when: the order is a demo order, the order has no drop-off position, or
staff lifted the check for that order in the portal (`orders.dropoff_zone_waived_at`
is set — for a wrong map pin or a moved meeting point).

### Rider app

**Send the position when ending the trip** (`components/DeliveryOtpModal.js`):

```js
const { data, error } = await supabase.rpc('rider_complete_delivery', {
  p_order_id: order.id,
  p_pin: pin,
  p_lat: coords?.latitude ?? null,
  p_lng: coords?.longitude ?? null,
});
```

`p_lat` / `p_lng` are new and optional. If they are left out the server uses the
rider's last `rider_delivery_location_ping` when it is under 5 minutes old, so the
build that is in the field today keeps working as long as it is pinging.

New errors (match on `error.hint`):

| Hint | Message | What to do |
| --- | --- | --- |
| `outside_dropoff_zone` | "you are 3.4 km from the drop-off point — get within 2.0 km of it to end the trip" | Show it. Offer "Call support" so staff can lift the check if the pin is wrong |
| `location_required` | "your location is needed to end the trip — turn on location and try again" | Ask for location, retry |

**Enable the "End trip" button only inside the zone** (optional but better):

```js
const { data } = await supabase.rpc('rider_dropoff_zone_status', {
  p_order_id: order.id,
  p_lat: coords.latitude,
  p_lng: coords.longitude,
});
const z = data?.[0];
```

| Column | Meaning |
| --- | --- |
| `enforced` | `false` = no check for this order (demo, no drop-off position, or lifted by staff) |
| `within` | Inside the zone. `null` when `has_position` is false |
| `distance_m` | Straight-line metres to the drop-off point |
| `radius_m` | The zone radius (2000). Read it from here, do not hard-code it |
| `has_position` | A position was sent, or a fresh ping exists |
| `waived` | Staff lifted the check for this order |

Allow "End trip" when `!enforced || within`. Otherwise show "You are {distance} from
the drop-off point. Get within {radius} to end the trip." Call it when the rider opens
the PIN sheet and every 15–30 s while it is open; there is no need to call it during
the whole trip. `orders` is in realtime, so a change of `dropoff_zone_waived_at`
arrives on the existing subscription: re-check then.

The trip distance at the moment of delivery is stored in `orders.delivered_distance_m`
(staff see it on the order page).

---

## What is live now

1. The drop zone is enforced for every rider build. A build that does not send its
   position is checked against its last delivery ping.
2. The trip cancel is ready on the server; it appears when the rider app ships the
   button.
