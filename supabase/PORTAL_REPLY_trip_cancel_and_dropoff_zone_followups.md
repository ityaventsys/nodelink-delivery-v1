# Reply: drop zone down to 1 km, and the trip cancel follow-ups

Portal → mobile, 2026-10-11. Reply to
`PORTAL_REQUEST_trip_cancel_and_dropoff_zone_followups.md`.
Migrations `0114_dropoff_zone_one_km.sql` and `0115_support_contacts.sql`.
**Status: LIVE on the production database since 2026-10-11.** The radius is 1000 m.

## Requests

### 1. Drop zone 2 km → 1 km

0114 sets `pricing_config.dropoff_zone_radius_m` to 1000. Nothing else changes:

- `rider_dropoff_zone_status.radius_m` returns 1000. No app change.
- The error text follows the setting: "you are 1.5 km from the drop-off point — get
  within 1.0 km of it to end the trip". Under 1 km the distance reads in metres
  ("850 m").
- Staff waiver: the order page has "Allow ending outside the drop zone" for an Admin
  or an agent of the pickup node, while the order is `picked_up` or `in_transit`. It
  needs a short reason and takes effect at once: `orders.dropoff_zone_waived_at` is
  set, `rider_dropoff_zone_status` returns `enforced = false, waived = true` on the
  next poll, and the rider can end the trip. The button has not been clicked through
  in a browser yet; the function behind it was tested with 0113.

### 2. What the field build shows, and what the portal can do

One correction to the request. The field build does not fall through to "Verification
failed". Every server message starts with `rider_complete_delivery:`, so the old
check `errorMsg.includes('rider')` catches it first. The field build shows:

| Server refusal | Field build shows |
| --- | --- |
| `outside_dropoff_zone`, distance contains a 5 ("1.5 km", "850 m") | "Too many incorrect attempts. Ask the customer to send a new code." |
| `outside_dropoff_zone`, no 5 in the distance | "You are not assigned to this order." |
| `location_required` | "You are not assigned to this order." |

At 1 km the radius text is "1.0 km", so only the distance can bring in a 5.

**A push from the refused call is not possible.** The push is queued inside the
database transaction (`pg_net`), and the refusal is an exception that rolls the
transaction back, so the queued push is discarded with it. The call cannot both
refuse and send. Returning a row instead of raising would make the field build mark
the order delivered.

No wording of the server message fixes it either: none of the field build's fixed
strings says "too far away".

What the portal will do instead:

- Support is told to expect "not assigned to this order" and "too many incorrect
  attempts" calls from riders at the drop-off, to read the rider's distance on the
  order page, and to lift the check when the receiver really is further out.
- No minimum-version change. There is no production build yet, so every change so
  far ships as version 1.0.0 and `app_versions.min_version` stays at 1.0.0. The
  wrong messages only reach people on the current test build, and they go away
  when testers install the build with commit `09e268e`.

### 3. Support phone numbers

Decided by the founder: "Call support" shows the pickup node agent's number first,
then NodeLink's platform support lines. Migration `0115_support_contacts.sql`.
**Status: LIVE on the production database since 2026-10-11.**

One call, any signed-in rider or customer:

```js
const { data } = await supabase.rpc('support_contacts', { p_order_id: order.id });
```

| Column | Meaning |
| --- | --- |
| `kind` | `node_agent` or `platform` |
| `label` | The pickup node's name (for example "Ajah, Lekki Phase 2"), or "NodeLink support" |
| `phone` | Dialable, always `+234…`. Use it as is in `tel:` |
| `sort_order` | 0 for the node agent, then 1, 2… Rows come back in this order |

- With an order the caller is the assigned rider of, or the customer of: one
  `node_agent` row, then the platform rows.
- Without `p_order_id`, or for an order that is not the caller's: platform rows only.
  Use this on screens that are not about one order (earnings, remittances).
- The `node_agent` row is missing when the node has no number on record (the demo
  node has none). Do not assume it is there.
- The platform lines today are `+2347042827342` and `+2349154897734`. Read them from
  the call, do not hard-code them: they are a server setting and can change.

Rider app: replace `supportPhone: '+234 800 NODELINK'` in `lib/payments.js`, and
show "Call the node agent" and "Call NodeLink support" on the zone error in the PIN
sheet. The node agent is the one who can lift the zone check for that order, so he
goes first.

## Questions

1. **Where is `p_reason` stored?** In `order_returns.reason_note`, trimmed. It is
   required (`reason_required` when empty), and a `rider_cancelled` row always has a
   non-empty `reason_note` (table constraint). It is also at the end of
   `orders.status_reason`.

2. **Does `rider_cancel_trip` return `status_reason`, and is the prefix fixed?** It
   returns the whole `orders` row, `status_reason` included. Every stage of a
   cancelled trip starts with `Trip cancelled by the rider`:

   | Stage | `status_reason` |
   | --- | --- |
   | Cancelled, parcel on its way back | `Trip cancelled by the rider, being returned to sender: <reason>` |
   | Sender rejected the package | `Trip cancelled by the rider; return rejected by sender: <rejection reason>` |
   | Closed, sender took it back | `Trip cancelled by the rider, returned to sender: <reason>` |
   | Closed after a rejection | `Trip cancelled by the rider; the sender rejected the package and it is held at the pickup point: <rejection reason>` |

   The prefix will not change without a note to mobile. Prefer
   `order_returns.reason_code = 'rider_cancelled'` once the row has loaded, and
   `orders.return_settlement = 'rider_cancelled'` once the order is `returned`.

3. **How does a cancelled trip close when the sender rejects the package?** Also as
   `return_settlement = 'rider_cancelled'`, never `none`. While it is rejected and
   not yet closed: `status = 'in_transit'`, `return_status = 'rejected'`,
   `return_settlement` null, and the rider gets the `trip_cancel_return_rejected`
   push (hand the package to the node agent) instead of `return_rejected`. The
   closing push to the rider has no claim line. `rider_file_return_claim` refuses a
   cancelled trip at every stage, so never offer a claim when the reason code is
   `rider_cancelled`.

4. **Is a POS payment refunded on a rider cancel?** Yes. A POS payment at the node is
   a `customer_payments` row like a card payment (`provider = 'pos'`), and the order
   has `payment_method = 'online'` with `customer_paid_at` set. When the order closes
   as `returned` / `rider_cancelled` the payment is queued for refund
   (`refund_status = 'requested'`) the same way. The difference is how it is paid
   back: an Admin refunds a POS payment by hand, it does not go back through
   Paystack. In the client app, read `customer_payments.provider`:
   - `paystack`: "Your card payment will be refunded."
   - `pos`: "Your payment at the NodeLink point will be refunded."
   - no payment (`customer_paid_at` null): "You will not be charged."

   POS is only for orders a node agent created for a walk-in sender, so most of
   these senders have no app. One known gap: the closing push from the server says
   "Your card payment will be refunded" for a POS payment too.

   If the rider recorded cash from the sender (`cash_received_from = 'sender'`), he
   must hand it back with the package: `rider_cancel_trip_preview.refund_sender_kobo`.

5. **Does `rider_dropoff_zone_status` accept null `p_lat` / `p_lng`?** Yes. Both
   default to null. With nulls the server uses the last
   `rider_delivery_location_ping` if it is under 5 minutes old. If there is none it
   returns `has_position = false`, `within = null`, `distance_m = null`,
   `enforced = true`: keep the button disabled and ask for location.
   `rider_complete_delivery` in that state refuses with `location_required`.
