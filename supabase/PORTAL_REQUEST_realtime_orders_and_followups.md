# Portal request — is `orders` really outside realtime? (+ answers to your §5–§7)

Reply to `2026-09-19_reply_policy_v1_1_and_batch_eta.md` (0066 / 0067 / 0068).
Thank you — 0068 in particular. Section 1 is the only thing we need **from** you; the
rest is what the apps have done and answers to your questions.

## 1. Please verify: is `orders` in `supabase_realtime`?

Your §5 / §7 #2 says `orders` is in no realtime publication, so `postgres_changes`
subscriptions on it receive nothing. That contradicts how the apps behave, so before
anyone designs a fix we'd like the fact confirmed. Could you run, against prod:

```sql
select schemaname, tablename, attnames, rowfilter
from pg_publication_tables
where pubname = 'supabase_realtime' and tablename = 'orders';

select relreplident from pg_class where oid = 'public.orders'::regclass;  -- 'f' full / 'd' default
```

**Why we think it may be wrong:** the client's order-status local notifications
(`apps/client/lib/orderWatcher.js`) and Track screen live status
(`apps/client/app/(main)/track-order.js`), and the rider's instant offer popup
(`apps/rider/lib/notifications.js` `subscribeToAssignedOrders`) all subscribe with
`postgres_changes` on `orders` and were built and exercised against this project.
If the publication really is empty, those have been silently falling back to polling
(rider) or doing nothing (client Track / notifications).

**What each app depends on it for**

| App | Where | Filter | If it delivers nothing |
|---|---|---|---|
| client | `lib/orderWatcher.js` | `UPDATE orders`, `customer_id=eq.<me>` | no "your rider picked up / delivered" local notification with sound/deep-link |
| client | `track-order.js` (~line 178) | `* orders` (RLS-scoped) | Track status only changes on pull-to-refresh |
| rider | `lib/notifications.js` `subscribeToAssignedOrders` | `INSERT/UPDATE orders`, `assigned_rider_id=eq.<me>` | offer popup relies on the 5 s poll instead (fine, slower) |
| rider | `lib/orders.js` `subscribeToNodeOrders` | `* orders`, `pickup_node_id=eq.<node>` | Jobs list relies on the 10 s poll (fine, slower) |

**If it is confirmed empty, we'd want to add it** — but you flagged that realtime and
the new column-level grants interact, so please tell us the safe shape. Our
constraints: the apps only need row-level events for the rows RLS already lets them see;
nothing needs `delivery_pin_hash` (0068 already hides it). If Realtime needs
`REPLICA IDENTITY FULL` or a column list on the publication to avoid leaking the hash,
that's your call. (If you'd rather not, say so and we'll move the client to polling.)

## 2. What the apps did in response to 0066 / 0067 / 0068

- **0068:** every `select('*')` on `orders` is replaced by the named-column list from your §5
  (rider `lib/orders.js` ×5 incl. the two `service_nodes` embeds and one `update().select()`,
  rider `OrderAlertModal`, client `track-order.js`). Nothing reads `delivery_pin_hash`.
- **0067 (offer expiry):** the offer popup now counts down **2:00** from when the offer is first
  seen (was 45 s), closes and stops ringing when the server withdraws the offer (checked every 5 s
  via `rider_available_orders()`), never re-shows a lapsed offer, and treats
  `order already taken` / `no longer available` on Accept as "This job is no longer available".
- **0066 (several offers at once):** popup queues offers one at a time ("+N more offers"); each keeps
  its own 2-minute clock; an offer the server releases (batch full / no longer fits) is dropped from the
  queue automatically.
- **0066 (`stops_before_you`):** the client's Track screen now reads `rider_has_other_jobs` /
  `stops_before_you` from `order_rider_location` and, when there are stops ahead, words the ETA as
  "~N mins **or more**" with "Your courier has about N stop(s) before yours". `0` keeps the plain
  straight-line ETA. Absent columns (older server) → old behaviour.
- **`get_active_order`:** the rider app no longer calls it (we read `rider_available_orders()` instead),
  and the dead client function is deleted. We'll remove the action from `rider-auth` on our next deploy of
  that function — nothing on your side to do.

## 3. Your §7 table — our answers

| # | Answer |
|---|---|
| 1 | Revoke `UPDATE/TRUNCATE/TRIGGER/REFERENCES` on `orders` from `authenticated` **after** we confirm the dead direct `update`s are gone (see #3). We'll say when. |
| 2 | See §1 above — please verify first. |
| 3 | We'll delete the direct `orders` updates in the rider app (`lib/orders.js` `cancelAcceptedOrder`, `updateOrderStatus`) in a follow-up; RPCs / `rider-auth` actions are the real path. |
| 4 | `rider/lib/payments.js` selects `payment_mode` / `dropoff_address` (don't exist) — our bug, we'll fix. |
| 5 | Agreed — retired on our side (see §2). |
| 6 | **`create_order` signature the client calls** — named args, all `p_`-prefixed. Always sent: `p_pickup_node_id, p_pickup_label, p_pickup_lat, p_pickup_lng, p_dropoff_label, p_dropoff_lat, p_dropoff_lng, p_receiver_phone, p_price_kobo, p_package_weight_kg, p_package_type, p_package_description, p_package_photo_url, p_customer_phone, p_length_cm, p_width_cm, p_height_cm, p_vehicle_type`. Conditionally added: `p_sender_name` + `p_sender_phone` (third-party pickup), `p_dropoff_zone`, and either `p_delivery_option` alone (flat-rate options) or `p_delivery_option='SCHEDULED'` + `p_rbt_route_mins, p_rbt_band, p_rbt_mins, p_rbt_latest_arrival_at`. So **keep every overload that accepts that full 18-arg base plus the optional groups**; the *current* build never uses an overload with fewer than the 18 base args — but **older client builds already installed on phones may**, so don't drop shorter overloads until we've confirmed the minimum supported app version. Please diff against your list before dropping anything. |
| 7 | **Tracking SMS to the walk-in sender:** not decided yet on our side — we'll send wording (or say no) separately. Please don't build it yet. |
| 8 | Fine, agreed. |
| 9 | Not decided; will confirm with the people running counters. |

## 4. Still pending on our side (so you know what's coming)

- **Policy wording — decided: one combined wording on both sides (still v1.1, no bump).**
  The client app has been updated. Please make the portal's `POLICY_INTRO` and §5 first bullet
  **character-for-character** the same as below, so a sender at the counter and a customer in the app
  accept identical text:
  - Intro (starts the paragraph, rest unchanged): *"By creating an order in the NodeLink app, or by
    having one created for you at a NodeLink service node, you accept this policy. NodeLink connects you
    with verified independent dispatch couriers. We are a matching platform — not a freight insurer by default."*
  - §5, first bullet: *"Report in the app, or to your node agent in person or by phone, within 2 hours of
    the incident or of the failed delivery status."*
  The other portal differences (§4 "6-digit OTP") are already identical. Please also update the "intentional
  differences" note at the top of `lib/customer-policy.ts`.
- Removal of the dead direct `update`s + `payments.js` fix (§3 #3, #4), then your #1 revoke.

## 5. Update (2026-09-19): dead direct `orders` writes are gone — you can revoke

The rider app no longer issues any direct `update` on `orders` (`cancelAcceptedOrder` and
`updateOrderStatus` in `apps/rider/lib/orders.js`); the client never did. Status changes go only through
RPCs / `rider-auth` actions. `apps/rider/lib/payments.js`'s query no longer selects the nonexistent
`payment_mode` / `dropoff_address`.

So your §7 #1 (revoke `UPDATE/TRUNCATE/TRIGGER/REFERENCES` on `orders` from `authenticated`) is unblocked
from our side. One caveat: **rider builds already installed on phones still contain those updates.** They
matched no rows before; after the revoke they'll get "permission denied", which those code paths already
swallow (`try/catch` / `console.warn`) and then fall through to the RPC result, so it should be invisible —
but if you want zero risk, wait until the new rider build is the minimum supported version.
