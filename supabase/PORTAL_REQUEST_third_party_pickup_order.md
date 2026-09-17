# Portal request — third-party pickup order (customer not present at pickup)

Status: **live** — migration `0051_third_party_pickup_order.sql` applied
2026-09-15. Reply:
`nodelink-portal/supabase/docs/2026-09-15_reply_third_party_pickup_order.md`.
Client-side build described below was written against this exact contract
and needs no further changes now that it's applied.

## The feature

A customer can currently only create an order by standing at (or near) the
pickup service node — `pickup.js` finds a node via `nearby_service_node`
against the device's own GPS point, and only accepts a point that falls
`within_geofence`.

New case: the customer has a package sitting at a service node they are
**not** physically at (someone else dropped it off, or they're arranging
pickup on a third party's behalf) and wants to send a rider there to
collect and deliver it. Confirmed UX:

1. A new entry point on the pickup screen (e.g. "Send from elsewhere")
   opens a new screen.
2. Customer searches for the pickup node **by state + a text query** (node
   name/address) — not by their own location, since they're not there.
   *(Product decision: no new `zone` field on `service_nodes` — search
   against what's already on the table, `state` + name/address text.)*
3. Selected node shows current rider availability, **informational only**
   — does not block proceeding. *(Product decision: matches
   `match_rider_to_order`'s existing no-raise behavior — an order with no
   rider currently available just sits `created`/unassigned until one is,
   same as any normal order today. No new restriction.)*
4. From there, dropoff address/zone, delivery-option selection, and
   pricing/confirmation proceed exactly as today.

## Already reusable — checked, not assumed

Read through `pickup.js` → `dropoff.js` → `confirm-price.js` → `create_order`:
nothing downstream of node selection touches the customer's own GPS or
assumes they're physically present. `dropoff.js`/`confirm-price.js` operate
purely on `draft.pickup*`/`draft.dropoff*` values; `quote_price` /
`quote_same_day_price` / `quote_scheduled_price` / `create_order` all take
plain coordinates. **`create_order` itself only validates that
`p_pickup_node_id` is an active `service_nodes` row (no check against the
caller's location at all)** — the "must be within geofence" rule is purely
a client-side UX check in `pickup.js` today, not server-enforced. So this
whole feature is: a new way to *populate* the pickup fields in the order
draft, not a new order-creation path.

## What we need from the portal

### 1. Node search by state + text

No RPC exists for this today (`nearby_service_node` is nearest-to-a-point
only). Requesting something like:

```sql
search_service_nodes(p_state text, p_query text default null)
  returns table (id uuid, name text, address text, state text,
                 lat double precision, lng double precision,
                 rider_count int)
```

Suggest folding rider availability (`rider_count`) directly into this
result set rather than the client making a second `get_service_node_geofence`
call per node in a list — your call on whether that's a cheap join or not
worth it, but a searchable list is the use case, so N+1 calls per result
would be worth avoiding if easy.

### 2. Confirm `get_service_node_geofence`'s `rider_count`

`DEVELOPMENT.md` references `get_service_node_geofence(p_node_id)` being
extended with `rider_count` at some point, but we can't find that function's
actual definition in any checked-out migration (same "created directly
against the DB" pattern as a couple other functions) — can't verify it's
still there byte-for-byte. If §1 folds `rider_count` into the search RPC
directly, this may be moot; flagging in case it isn't.

### 3. Pickup-side contact — new gap, not just a search problem

`orders` has `receiver_phone` for the dropoff side but **nothing for the
pickup side** — today that's fine because the customer placing the order
is also the one physically at the node, so `p_customer_phone` implicitly
covers it. For a third-party order, the rider needs a name/phone for
*whoever is actually at the node* to ask for, which may not be the
account holder at all.

Requesting: `orders.sender_name` / `orders.sender_phone` (nullable), and
matching new `create_order` params (`p_sender_name`, `p_sender_phone`,
both optional, default null). When null, behavior is unchanged from today
(rider/node-agent treats the customer as the pickup contact). When set,
whatever surface currently shows pickup-side info to the rider/node-agent
should show these instead — you know that UI, we don't; flagging the need,
not prescribing the display.

## Portal reply — migration `0051` (drafted, not yet applied)

- **§1 `search_service_nodes(p_state, p_query)` — built exactly as asked.**
  `p_state` required exact match, `p_query` optional case-insensitive
  substring on name/address, browse-all-in-state when omitted, `rider_count`
  folded straight into the result (no N+1), granted `anon, authenticated,
  service_role` (same as `nearby_service_node`). Flagged for later, not
  blocking: a plain `ilike` scan is fine at today's 4-node scale, one-line
  swap to a `pg_trgm` index if the node count grows into the hundreds+.
- **§2 `get_service_node_geofence`'s `rider_count`** — confirmed already
  live on the actual DB function (not in any tracked migration — same
  schema-drift gap as a couple other functions). Nothing to change; moot
  anyway since §1 folds `rider_count` directly into the search result.
- **§3 `orders.sender_name`/`sender_phone` + matching `create_order`
  params** — built as nullable/optional trailing params, every existing
  caller unaffected. Portal also proactively surfaced these on
  `rider_available_orders()` (raw fields, gated like
  `customer_name`/`customer_phone` — null until assigned to the calling
  rider) and on the node-agent staff page (`app/(staff)/orders/page.tsx`,
  a "Pickup contact: name · phone" line, TS-only change since
  `service_role` already reads every column) — both **done on their side**,
  nothing for either mobile app to build for the node-agent half.
- **Noted, not acted on**: `create_order` now has five live Postgres
  overloads (append-only across migrations since 0020) — flagged by the
  portal as worth a cleanup pass eventually, not bundled into this feature.

## What client built

- `apps/client/lib/serviceNodeSearch.js` — `searchServiceNodes(state, query)`
  wraps the RPC.
- `apps/client/app/(main)/send-elsewhere.js` — new screen: state picker
  (`NIGERIA_STATES`, same fixed list `service_nodes.state` uses), a
  debounced name/address search once a state is picked, a node list with
  `rider_count` shown as an informational badge (never blocks continuing,
  per the earlier product decision), then pickup-contact name/phone
  fields once a node is selected. Selecting a node populates
  `draft.nodeId/pickupLat/pickupLng/pickupLabel` — the exact same draft
  fields `pickup.js` already populates, confirmed reusable as-is.
- `pickup.js` — a "Not there? Send from elsewhere" link under the existing
  "Use my location" chip, opening the new screen.
- `confirm-price.js` — `create_order` call gains `p_sender_name`/
  `p_sender_phone` (only when `draft.senderName` is set, i.e. only on the
  third-party flow), plus a "Pickup contact" row on the order summary so
  the customer can double-check what they entered before confirming.
- Dropoff, delivery-option selection, and pricing needed **no changes** —
  confirmed location-agnostic, as found before this was sent.

## Status: closed

Migration applied 2026-09-15. Nothing outstanding on either side.
