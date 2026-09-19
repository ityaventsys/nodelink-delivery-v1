# Portal request — Customer policy v1.1 (6-digit OTP), plus a batch-ETA field

Follows `nodelink-portal/supabase/docs/2026-09-19_reply_multi_job_and_agent_orders.md`
(migrations 0062–0064, confirmed applied). Two things need the portal: **(1)** the
policy version bump, which the portal's own sender-policy flow (0064) has to match,
and **(2)** one small field so the client app can show an honest ETA when a rider
is carrying a batch. §3 lists what the mobile apps now assume, so you can correct
any of it.

## 1. Customer Risk & Acceptable Use Policy — v1.0 → v1.1

### What changed
The policy said the rider marks Delivered "only after the receiver enters the
**4-digit** OTP". The implemented code is **6 digits** (rider app
`DeliveryOtpModal`: "Enter the 6-digit code", input length 6; `rider_complete_delivery`
verifies that code). Wording corrected to **6-digit**; nothing else in the text changed.

The client app is already updated:

| Where | Before | Now |
|---|---|---|
| `apps/client/app/(auth)/policy.js` (§ receiver OTP line) | "…enters the 4-digit OTP…" | "…enters the **6-digit** OTP…" |
| Policy footer | Version 1.0 · September 2026 | **Version 1.1** · September 2026 |
| `apps/client/lib/policyGate.js` `POLICY_VERSION` | `'1.0'` | **`'1.1'`** |

**Effect on existing customers (intended):** the app gates on
`clients.policy_version === POLICY_VERSION` (and a local cache of the same value), so
every customer who accepted 1.0 is shown the policy screen once more, then
`clients.policy_version = '1.1'` / `policy_accepted_at = now()` is written. This is
deliberate — the corrected wording is a material term (it is the delivery-confirmation
mechanism), so it should be re-accepted.

### What the portal needs to do
1. **Bump the portal's current policy version to `'1.1'`** wherever it is defined
   (the value passed as `p_policy_version` to `staff_start_sender_verification`, the
   public sender-policy page, and any constant/config it reads). It must equal the
   app's string **exactly** (`'1.1'`, not `'1.1.0'`).
   - Why it matters: a `sender_link` acceptance is copied to `clients.policy_*` on
     order creation (0064). If that copy says `'1.0'`, the walk-in sender is asked to
     accept again on first sign-in; if the portal writes `'1.1'`, they aren't. Likewise
     `app_account` policy checks compare the client's stored version to the portal's
     current version — a customer who already accepted 1.1 in the app should satisfy the
     check immediately, and one on 1.0 should not.
2. **Update the portal's policy text** (sender-policy page, and the
   `NodeLink_Customer_Risk_Policy.pdf` if the portal serves it) to say **6-digit**, so the
   page the sender scrolls and taps Agree on matches what the app shows. Search for any
   other "4-digit"/"4 digit"/"four-digit" OTP or PIN wording (agent undertaking text,
   receiver SMS templates, help text).
3. **Sender verifications already open on 1.0** (`sender_verifications.policy_version =
   '1.0'`, not yet consumed): decide whether they're honoured or must be restarted. We'd
   suggest restarting anything not yet consumed — the 2-hour expiry makes this cheap.
4. **Do not backfill** existing `clients.policy_version` rows to `'1.1'` — that would skip
   the re-acceptance above.

### Please confirm
- The portal's policy version string is now `'1.1'`, and 0064's copy-to-`clients` writes it.
- Whether any shadow/walk-in accounts accepted **1.0** via `sender_link` between the 6-digit
  code going live and now (they'll be re-prompted in the app; fine, just so support isn't surprised).

## 2. Batch-aware ETA for the client (new field)

### Problem
With batching (0062) a rider can hold up to 3 jobs. The client app can only read its own
order and the rider's live location, and estimates "arriving in ~N mins" as straight-line
rider → this order's dropoff. If the rider still has other pickups/dropoffs first, that
number is too optimistic and the customer has no way to know why.

### Request
Expose, per order, how many stops the rider has **before** this order's dropoff, readable by
the order's customer. Either shape works — pick whichever is cheaper:

- **Add a column to `order_rider_location(p_order_id)`'s result** (client already polls it every
  ~4 s and gets rider lat/lng/heading/staleness): e.g.

  | column | type | meaning |
  |---|---|---|
  | `stops_before_you` | `integer` | number of the rider's *other* held jobs (`assigned`+accepted, `picked_up`, `in_transit`) whose pickup or dropoff the rider still has to visit before this order's dropoff; `0` = you're next |

- **or** a small new RPC `order_batch_position(p_order_id)` returning the same.

Minimum viable: even a boolean `rider_has_other_jobs` lets the app switch to hedged wording
("Arriving in ~N mins or more · your courier may have other stops"). The integer lets us show
"2 stops before yours". A precise ETA from you (`eta_seconds`) would be better still, since you
own the route ordering — but that's optional.

Constraints we'd assume: only return it for the order's own customer, and only while the order is
`picked_up`/`in_transit` (same window as `order_rider_location` today). No other customer's data
should be inferable from it — a count is enough.

The client change is small and waiting on this; until then the app keeps the current straight-line ETA.

## 3. What the mobile apps now assume (correct us if wrong)

**Rider app (multi-job, 0062)**
- A held job = row from `rider_available_orders()` with `assigned_rider_id = me` and status
  `assigned` **with** `accepted_by_rider_at`, `picked_up`, or `in_transit`. The rider app no longer
  uses the `rider-auth` edge function's `get_active_order` for this, because it returns a single
  order. **Should `get_active_order` be updated or retired?**
- Accept refusals are matched with `error.message.includes(...)`:
  `maximum number of jobs in progress` and `not in the same zone or on the same route`.
- `rider_mark_picked_up` checks the rider out only after the last accepted job is picked up. The app
  therefore keeps the rider on the node screen and blocks Start Trip (with a message) while another
  accepted job is still unloaded.
- Location: **one** `rider_delivery_location_ping` per interval (any held order id), and the realtime
  broadcast goes to **each** held order's `order-tracking-<orderId>` channel so every customer's dot stays
  sub-second. (Previously the app broadcast on a single order's channel.)
- The offer popup now keeps ringing while the rider holds fewer than 3 jobs, so the matcher's
  "offer compatible jobs to riders already holding one" behaviour actually reaches the rider.
- Offers are read from `orders where assigned_rider_id = me and status = 'assigned' and
  accepted_by_rider_at is null`. Held (accepted) jobs are excluded.

**Client app (0063/0064)**
- Cash-on-delivery indicator reads `orders.payment_method` (`'cash'` → banner "The receiver pays
  ₦X in cash to the courier on delivery" + a Payment row). The client selects `*` from `orders`; please
  confirm `payment_method` is readable by the customer under current RLS/column grants, including for
  agent-created orders (`customer_id` = the shadow account).
- Agent-created orders show up in the sender's Track/History once they sign in by OTP with the same
  number — no client change needed.

## 4. Still open from the 2026-09-19 reply (we'd like these)
- **Auto-offer already-waiting orders** to a rider right after they accept one (the "Not done" item).
  Today the rider must open the Jobs tab to grab them; with batching this is the main way a batch fills.
- **`pg_cron` is still off**, so an unanswered offer doesn't expire — more visible now that riders can
  hold offers while carrying jobs.
- **Tracking SMS to the walk-in sender** (agent-created orders): the sender gets nothing at creation
  and has no app. Worth it if the counter hand-off is the only touchpoint.
