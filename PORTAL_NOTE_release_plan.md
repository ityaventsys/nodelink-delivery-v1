# Next app releases: what goes in, in what order (for the mobile team)

24 Oct 2026 · **both apps** · all server changes below are already live · current builds keep working

Both apps are live on Play as 1.0.0 (the rider app since 21 Oct). The plan is **two small steps now, one big release after**:

1. **Server-only fixes** in `supabase/functions/rider-auth`: deploy, no app release.
2. **Release A (1.0.1)**: fixes for things already broken in the live apps, plus the nearby-jobs screen. No new permissions, no new data collected, no Data safety change, so the Play review should be quick.
3. **Release B (major)**: referrals and coupons, target bonus and badges, smarter next-job choice.

Phase 2 relay comes after that, as its own release.

Each item points to the detailed note already in this repo (`PORTAL_NOTE_*.md`).

---

## Step 1 · Server only: rider-auth (deploy the function, no app build)

### 1a. The reset-code try limit never works (security)

`verify_reset_otp` calls `verify_phone_otp`. That RPC raises on a wrong code, so its try counter is rolled back with the error and the 5-try limit never kicks in.

On top of that, after the RPC error the function **falls back to its own lookup**. It finds `rider_phone_verifications` by `account_id` + `code_hash`, and if a row is found and not expired, it marks the account verified. This path has no try count at all, so a 6-digit reset code can be guessed by retrying.

Fix:
- Count tries **before** checking the code: one `update … set attempts = attempts + 1` per call, stored on the verification row. The update must be committed whatever the result.
- Refuse once 5 tries are used, until a new code is sent.
- Remove the fallback, or make it respect the same count.

This is how the portal does it for /apply (migration 0126).

### 1b. Lock the rider's name after approval

`update_rider_name` / `update_rider_profile` lets a signed-in rider rewrite `first_name` / `surname` on `riders`, `riders_account` and `rider_identity_kyc`. The founder wants the name fixed once a rider is approved, because it should match the NIN and documents (anti-fraud).

Fix:
- Refuse with "Your name is locked after approval. Contact support to change it." when the rider is approved.
- Staff can still change it from the portal.

Old builds just show that error text.

---

## Step 2 · Release A (1.0.1): quick review

Bump `versionCode`, set the version to 1.0.1. **Do not** add a minimum-version block: 1.0.0 keeps working with everything here.

### Rider app, in priority order

| # | What | Why now | Note |
|---|---|---|---|
| 1 | **Hand-over:** when a job leaves `activeJobs`, close its active-job screen. Show "Handed to you by the node agent" on the receiving rider's job and select it. Handle push type `order_handover_received`. | **Broken live.** Node agents can hand a picked-up order to another rider (0124). The first rider keeps a stale screen, and every action fails with "order is not assigned to you". | `PORTAL_NOTE_node_agent_offer_and_handover.md` |
| 2 | **Softer sound for `order_delivery_time_left`.** With the app open it plays the urgent new-order alarm, hourly. Use a soft chime; on tap, select that job in the chips. | Annoying live: it fires every hour for picked-up Scheduled and Same-day jobs. | `PORTAL_NOTE_delivery_time_left_push.md` |
| 3 | **"Nearby — check in to take"** section on the Jobs tab, from `rpc('rider_nearby_waiting_jobs')`. There is no accept button. Offer "Directions to <node>" and the normal check-in once inside. Push `nearby_jobs_waiting`: tap opens this section and scrolls to `node_id`; use a soft sound, not the order chime. | The push already goes out every 5 minutes (0142). Today a tap only opens the app. | `PORTAL_NOTE_nearby_waiting_jobs.md` |
| 4 | **Explain the empty Jobs list** while an Instant job is held: "You're on an Instant delivery. New jobs show after you deliver it." The server returns `batch_full`. | Riders think the app is broken (0123). | none: the accept error already says "maximum number of jobs" |
| 5 | *Optional:* **"Documents valid until <date>"** on the profile, plus a reminder 14 days before. | An overdue rider is already suspended with a reason (0128); this just warns them first. | n/a |

### Customer app

| # | What | Why now | Note |
|---|---|---|---|
| 1 | **Web orders:** while `awaiting_confirmation_at` is set, hide "Choose a rider" and "Switch to automatic". Show "NodeLink will call you to confirm this order". Both calls refuse with hint `awaiting_confirmation`. | **Broken live.** www.nodelink.ng/send is in our ads now, and those orders show in the app for the same phone. | `PORTAL_NOTE_web_orders.md` |
| 2 | *Optional:* the pickup badge says **"Covered by <node>"** instead of "Inside". | Pickups up to 300 m outside a node's drawn circle are now accepted (0141), so a pin just outside the circle can show "Inside". You could also draw a faint 300 m outer ring. | n/a |

### Why this should review quickly

Nothing in Release A:
- adds a permission or a foreground-service type;
- collects a new kind of data;
- adds payments, user-generated content or account changes;
- changes the target audience.

Keep it that way. If something here needs a new permission, move it to Release B.

---

## Step 3 · Release B (major)

Designs are still being finished on the portal side; separate notes will follow.

- **Referrals and coupon codes**, customers and riders. Enter a code, see the discount or credit, share your referral code. Coupons are a fixed amount and expire; NodeLink pays the discount to the rider as commission credit. **Check the Data safety form**: sharing a code through the share sheet needs no permission, but anything new you send to the server must be declared.
- **Target bonus** (e.g. 50 rides a week → ₦20,000) and **rider badges** that raise matching priority: progress and badges in the rider app.
- **Next job after a delivery:** pick the nearest one, not the next in list order. It changes how riders move, so test it on real batches.
- *Optional:* the welcome credit (already live, 0125) needs no app change. You could word it "Welcome credit, expires <date>".

## Later · Phase 2 relay (own release)

Offers while a rider is already on a trip, hub as a stop, handover confirmation in the app, and pay per leg. Not designed yet; four decisions are open (detour limit, pickups at other nodes, Instant on the road, detour pay). It will sit behind a server flag plus an app capability check, so old builds never get these offers. It may change how location is used, so expect Play declarations to need updating.

---

## Already done, nothing to do

Checked against this repo's history:
- trip km/time on job cards and pricing from the pickup point (3f05747);
- road distance on quotes (9937665, 5cde96e);
- support call lines (e5c08e0);
- cash received / paid short (6fab737).

**One question back:** `require_cash_confirmation` is still OFF on the server. Tell us when the cash-received screen is in every rider's hands and we'll switch it on.
