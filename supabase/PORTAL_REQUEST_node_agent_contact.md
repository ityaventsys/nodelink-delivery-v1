# Portal request — service node contact read path (+ an `orders` RLS question)

Status: **§1 resolved** (portal migration `0026`) — screen built against it.
**§2 and §3 resolved** (portal migration `0035`, applied 2026-09-10 — `orders`
anon leak closed, `orders.reference` restored). **New ask below ("§1 follow-up
— now needed")**: the by-node-id contact lookup §1 flagged as a maybe-later
follow-up is now actually needed, draft not yet sent.

---

## §1 follow-up — now needed (draft, not yet sent)

Raised 2026-09-17. `contact-agent.js` now has a second entry mode: contact
the *specific* pickup node an order is actually at (surfaced from `cargo.js`
and `confirm-price.js`, both reached when a package is over the 25kg
auto-pricing cap — the message there used to just say "contact your nearest
service node," which sent the customer off to look one up themselves even
though the app already knows exactly which node the package is at). The new
link passes `nodeId`/`nodeName` straight through instead.

Problem: there's still no by-node-id RPC that returns `contact_phone`/`city`
— exactly the gap §1 originally flagged ("if a screen ever needs the contact
number for a node it already has the id of... that's the same small
addition — ask the portal then"). `get_service_node_geofence(p_node_id)`
returns geofence circle data + `rider_count`, not contact fields.

**Ask:** add `contact_phone` and `city` to `get_service_node_geofence`'s
return — the same two columns already added to `nearby_service_node()` in
migration `0026`, just folded into the by-id function instead of the
by-location one this time.

**Client-side today, without this:** the by-node-id contact screen already
works for messaging (`node-chat`, needs only `nodeId`/`nodeName`, both
already known client-side) — it just can't show a phone number or enable
the Call button for a specific node yet, falling into the same "no contact
number on file" state a node with none would show. Not blocking, just less
useful than the nearest-node path until this lands.

---

Raised while building two client-app features:

1. **Contact Node Agent** — a home-screen action letting a customer reach an
   agent at their nearest service node. **Now built**
   (`apps/client/app/(main)/contact-agent.js`) against the extended
   `nearby_service_node()`.
2. **Track Order** — map + order dropdown (`apps/client/app/(main)/track-order.js`).
   Done; the order-reference question is §3.

---

## 1. Service node contact read path — RESOLVED (portal migration `0026`)

Portal extended the **existing** `nearby_service_node(p_lat, p_lng)` RPC
(same move as `rider_count`) rather than adding a new function.
`SECURITY DEFINER`, no table grants, callable with the key the app already
uses. Returns an array of 0 or 1 row.

### Response shape

| field | type | Contact screen use |
| --- | --- | --- |
| `node_id` | uuid | keep for reference |
| `node_name` | text | the node name, e.g. "UTC, Area 10 Garki" |
| `city` | text | e.g. "Abuja Municipal Area" |
| `contact_phone` | text \| null | the number to call |
| `distance_meters` | number | "1.2 km away" |
| `within_geofence` | bool | already used (pickup.js) |
| `rider_count` | int | already used (pickup.js) |
| `latitude`, `longitude`, `geofence_radius_meters` | — | already used (pickup.js) |

### Client handling (done in `contact-agent.js`)

- `contact_phone` can be **null** — node may have no number on file. Screen
  shows "No contact number on file for this node yet." and hides the call
  button in that case.
- **No agent-name field** in the schema — there is no per-person column.
  UI labels it generically ("Your service node" / "Node agent").
- **No WhatsApp field** — one phone number only. If WhatsApp-as-separate is
  wanted later, that's a new portal column + a separate request.
- **Empty array** = no active node with coordinates near the user. Screen
  shows "No active service node found near you yet." with a retry.

### Not extended — possible follow-up

`get_service_node_geofence(p_node_id)` (the by-node-id path) was **not**
given the contact fields. If a screen ever needs the contact number for a
node it already has the id of (e.g. an order's `pickup_node_id`) rather than
the nearest node, that's the same small addition — ask the portal then.

---

## 2. `orders` RLS — RESOLVED (portal migration `0035`, applied 2026-09-10)

Portal `0035` dropped the stale rider-era anon policies
(`riders_can_read_open_and_assigned_orders`, `riders_can_update_orders`,
`"Riders can unassign orders"`) and `revoke … on orders from anon`. Verified:
the publishable key now gets `permission denied for table orders`. Keeper
policies are `"Customers see their own orders"` + `"Riders see orders
assigned to them"`. Original report kept below for history.

---

Hitting `/rest/v1/orders` with only the publishable key and **no user JWT**
currently returns **all** orders (tested 2026-09-08 — 2 rows, unauthenticated).

The migration mobile has (`20260904000000_orders_and_create_order.sql`)
defines:

```sql
create policy "Customers see their own orders"
on orders for select
using (customer_id = auth.uid());
```

…but it isn't filtering. Was the policy dropped, or RLS disabled, on the
portal side? Not blocking mobile today (a signed-in client only cares about
its own orders), but it is a cross-customer read of receiver phone numbers,
dropoff addresses, and prices.

---

## 3. Order reference — RESOLVED (portal migration `0035`)

`orders.reference` (`NL-XXXXXXXXXX`, `unique not null`, existing rows
backfilled, default on insert) restored in `0035`. `track-order.js` reads it
as the human-facing id; `maskOrderId()` is now a defensive fallback only.

---

## Follow-up

- [x] Contact read path — `nearby_service_node()` extended with `city` +
      `contact_phone` (portal migration `0026`). `contact-agent.js` built against it.
- [ ] `get_service_node_geofence(p_node_id)` contact fields — now actually
      needed, see "§1 follow-up — now needed" above (2026-09-17).
- [x] `orders` RLS — fixed in portal `0035` (anon revoked, stale rider
      policies dropped). Verified: publishable key gets `permission denied`.
- [x] Order reference — `orders.reference` restored in portal `0035`;
      `track-order.js` switched to it.
