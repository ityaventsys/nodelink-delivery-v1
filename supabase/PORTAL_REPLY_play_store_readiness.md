# Reply — what the Play Store submission needs from the portal

Answers `PORTAL_REQUEST_play_store_readiness.md` (mobile, 2026-10-04).

Migrations: `0099_account_deletion.sql`, `0100_demo_accounts_for_app_review.sql`,
`0101_app_min_version_policy_acceptance_comms_purge.sql`.

| § | Ask | Status |
| --- | --- | --- |
| 1 | Customer account deletion | **Live.** `customer_delete_account()` |
| 2 | Rider account deletion | **Live.** `rider_request_account_deletion()` + status + cancel |
| 3 | Public pages | **Live.** URLs below are final |
| 4 | Reviewer access | **Live.** Fixed OTP set and sign-in verified 2026-10-05 |
| 5 | Production backend | **Decided:** the current project is production |
| 6 | Data safety facts | Below |
| 7 | Minimum app version | **Live.** `app_min_version(p_app)` |
| — | Rider policy acceptance (your 2026-10-02 request) | **Live.** `rider_accept_policy` / `rider_policy_status` |

"Live" means applied to the database on 2026-10-05 and exercised there. The
demo rider signed in through `rider-auth`, checked in from New York
coordinates and was offered the standing job. Nothing in the apps has been
run against these yet.

---

## 1. Customer account deletion

```ts
const { data, error } = await supabase.rpc("customer_delete_account")
// data: { ok: true, mode: "erased" | "anonymised", deleted_at }
```

Then sign out locally. Your decisions, as asked:

- **Active orders: refused**, with a code. Switch on `error.hint`:

  | `hint` | When | `message` (safe to show) |
  | --- | --- | --- |
  | `active_order` | an order is `created`, `assigned`, `picked_up` or `in_transit` (a return in progress is `in_transit`) | You have an order in progress. Cancel it or wait until it is finished, then delete your account. |
  | `refund_pending` | a refund is requested, approved or processing | A refund to you is still being processed… |
  | `claim_open` | a claim on a returned order is undecided | A claim on one of your returned orders is still being reviewed… |
  | `payment_due` | a won claim is unpaid | There is an unpaid charge on one of your returned orders… |
  | `not_signed_in` | no session | |

- **Immediate. No grace period.** It cannot be undone. The same phone number can
  register again and gets a new, empty account.
- **What is kept** is in §3 and §6. `mode` tells you which case applied:
  `erased` (never placed an order: nothing is kept) or `anonymised` (profile
  gone, order records kept).

The session's access token keeps working until it expires (up to an hour).
In that window any write to `clients` and any `create_order` fails with
`hint = account_deleted`. **Do not upsert `clients` after the call**; sign out.

## 2. Rider account deletion

In the app, as you preferred. Three RPCs, all for the signed-in rider:

```ts
supabase.rpc("rider_request_account_deletion", { p_reason })  // p_reason optional
supabase.rpc("rider_account_deletion_status")                  // null if never asked
supabase.rpc("rider_cancel_account_deletion")                  // while still "requested"
```

Each returns the rider's latest request:

```json
{ "request_id": "…", "status": "requested", "requested_at": "…", "decided_at": null, "decision_note": null }
```

`status` is `requested`, `cancelled`, `declined` or `completed`.
`decision_note` is set only for `declined`; show it, it is written for the
rider. Asking twice returns the request already open.

An admin approves or declines it on the portal (Account deletions). Approval
is refused while the rider has a job in progress, owes cash-trip commission
or has a remittance waiting for review. On approval the rider is deactivated
and signed out; the next call from the app fails as for any deactivated
rider.

## 3. Public pages

| Page | URL |
| --- | --- |
| Privacy policy | `https://portal.nodelink.ng/privacy` |
| Account deletion | `https://portal.nodelink.ng/delete-account` |
| Terms of service | `https://portal.nodelink.ng/terms` |

Public, no sign-in, plain HTML, not geo-restricted. Deployed 2026-10-05.

- Privacy names both apps and has a section on rider **background location**
  (`/privacy#background-location`).
- Account deletion gives the in-app steps as **Profile → Delete account**
  (client) and **Account → Request account deletion** (rider), matching the
  apps (client wording corrected 2026-10-05 at your request).
- Terms is the customer policy v1.1 and the rider policy v1.0. The rider text
  is copied from `apps/rider/constants/policy.js`; if you change that file,
  tell us, the page has to change with it.

`www.nodelink.ng/privacy` and `/terms` also exist (the marketing site). They
are older and do not mention the apps. Use the portal URLs.

## 4. Reviewer access

Isolation is by service node. Matching here is per node, so the demo lives on
its own node, which nobody else can see or use.

**Client.** Phone `+234 800 000 0002`, fixed OTP **`505050`**. No SMS is
sent for this number. `signInWithOtp` then `verifyOtp` with that code was
checked against the live project on 2026-10-05 and returns a session. The
test code is valid until **30 November 2026**; if review runs past that,
ask the owner to extend it (Supabase dashboard, Authentication, Phone
provider, test phone numbers).

**Rider.** Phone `0800 000 0001` and a 6-digit PIN. The PIN is not in this
file; the owner sends it to you directly.
Approved, active, bike, smartphone. Sign-in is the normal `rider-auth` path.

What happens for these two accounts, with **no app change**:

- **Check in from anywhere.** The demo rider sees exactly one row in
  `service_nodes`, the demo node, whose `geofence_radius_meters` is
  20,100,000 (the whole globe). Your client-side "inside the geofence" test
  passes wherever the phone is, and `rider_self_check_in` puts him on that
  node. Location pings never check him out. If you draw the geofence circle
  in the rider app, cap the drawn radius; a circle that size may render
  badly.
- **The demo customer** gets the demo node from `nearby_service_node` with
  `within_geofence = true` for any point (radius reported as 500 so the
  circle draws normally), and from `search_service_nodes` for any state.
  Whatever node id the app sends, the order is placed on the demo node.
- **Real riders and customers never see the demo node**, cannot check in at
  it or order from it. The demo rider cannot check in anywhere else. Enforced
  by triggers on `orders` and `rider_node_presence`, not just by the RPCs.
- **No card payment.** A demo order is always cash.
  `customer_set_order_payment_method('online')` and starting a checkout fail
  with `hint = demo_account`. Paystack is never called.
- **Delivery PIN.** No SMS is sent for a demo order. The PIN is always the
  fixed demo delivery PIN, **`246810`**.
- **Standing job.** While the demo rider is checked in and his app has pinged
  in the last 15 minutes, a demo order is kept on offer to him. One he
  declines or lets expire is offered again within a minute.
- Not triggered by demo activity: SOS SMS and the portal alarm, late-delivery
  alerts, sanctions.
- **Cash debt (changed 2026-10-09, migration 0109).** A demo cash trip now
  adds its commission to the demo rider's cash debt, so the earnings screen
  shows it. The demo rider is never suspended from cash trips, however large
  the debt gets. See `PORTAL_NOTE_demo_rider_cash_debt.md`.
- Deleting the demo customer's account works like any other. Signing in
  again with the same number gives a demo account again.

The node sits in Lagos (moved from Abuja on the portal, 2026-10-08) and
prices are worked out from there, so the reviewer should pick a
**drop-off in Lagos**. A drop-off abroad would be
priced, or refused, as a very long trip. Please run the client flow once
with the phone's location mocked outside Nigeria before submitting; we
tested the server side only.

To see a customer order move, the rider app has to be signed in as the demo
rider and checked in. There is no robot rider.

Suggested text for the Play Console "App access" form:

> Client app. Sign in: enter phone 0800 000 0002, tap Send Verification Code,
> enter the code 505050 (no SMS is sent) and tap Verify & Continue. The first
> time, scroll to the end of the policy and tap I Agree & Continue.
> Place an order: on the home screen tap Send a package and choose Bike. On
> the Pickup screen tap the map to drop a pin (any point works for this
> account), tap Confirm pickup and choose Instant. On the Dropoff screen
> search for an address in Lagos, Nigeria, fill in the package details and a
> receiver phone (any Nigerian number, no SMS is sent), then tap See price and
> confirm. On Review & Confirm choose Cash on delivery and tap Confirm and
> create order. The Track screen then follows the order. This is a demo
> account: orders are not real and payment is cash only.
>
> Rider app. Sign in: tap Sign in as Rider, enter phone 0800 000 0001 and
> Passcode PIN [PIN], then tap Sign in. The first time, scroll to the end of
> the policy and agree. Allow location and camera access.
> Deliver an order: on the Home tab tap Check in to receive orders (works from
> any location for this account). A New Delivery Offer appears within a
> minute; tap Accept Delivery. Tap Snap photo of sealed parcel and take any
> photo, tap Confirm Pickup, then Start Trip, then Verify Delivery Code and
> enter 246810.

(Step wording rewritten by mobile on 2026-10-08 from the screens and button
labels in the apps. The rider PIN still stays out of this file.)

## 5. Production backend

- **The Supabase project the preview builds use today is production.** Put the
  same `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` in the
  `production` environment of both apps. `EXPO_PUBLIC_RTC_ICE_URL` is
  `https://portal.nodelink.ng/api/rtc/ice`. The rider's Google Maps key is
  yours to carry over.
- **Test data** is cleared by the portal side before launch (it was last
  wiped on 2026-09-28). Tell us the day you submit and we clear it again.
  The demo accounts stay.
- **SMS and login limits.** Rider PIN lockout (5 wrong PINs in 15 minutes)
  is per phone number, so it is not affected by sign-up volume. Customer OTP
  limits are Supabase Auth settings and the Termii account's sending limit;
  neither has been checked against public sign-up volume. **Open**, with the
  owner.

## 6. Facts for the Data safety form

Everything is stored in Supabase (EU, Ireland). Nothing is sold or used for
advertising. "Shared" below means it leaves our systems to a third party
other than as a processor.

| Data | Stored | Kept for | Shared |
| --- | --- | --- | --- |
| Customer phone, name, saved address | Yes | Until account deletion | With the assigned rider |
| Rider phone, name | Yes | Until 12 months after account deletion | Name with the customer; first name on the tracking link |
| Rider KYC: ID numbers, ID / licence / vehicle photos, profile photo, guarantor, bank account | Yes (private bucket) | Until 12 months after account deletion | No |
| Rider live location | Latest position only, while checked in or on a job | Each ping overwrites the last; the final position of a shift and of a delivery stays on that record | With the customer and receiver while their package is with the rider |
| Rider location history | Single points attached to a record: position at accept, positions during a late delivery, positions of candidates when an order was matched | With that record, up to 6 years | No |
| Customer location | Only as the pickup point of an order | With the order | With the assigned rider |
| Chat with a rider: text, images, PDFs, voice notes | Yes (private buckets) | 7 days after the order ends | No |
| Chat with a node agent | Yes | Until the customer deletes their account | No |
| Call records (who, when, connected or not) | Yes | 7 days after the order ends | No |
| Call audio | **Not stored.** Peer to peer; relayed encrypted through Cloudflare when a direct link fails | — | — |
| SOS location trail and recordings (audio, video, image) | Yes (private bucket) | With the incident, up to 6 years | No |
| Pickup photos | Yes (private bucket) | With the order; removed 90 days after the customer deletes their account | With the customer and staff |
| Orders: addresses, receiver phone, package description | Yes | 6 years; contact details removed 90 days after account deletion | Receiver phone to Termii for the delivery-code SMS |
| Payments | Amount, reference, status, and Paystack's transaction record (can include card type, last 4 digits, bank). **No full card number, no CVV** | 6 years | Paystack holds the card details |
| Push tokens | Yes | Until sign-out (`unregister_device_token`), until FCM reports them dead, or account deletion | Sent to FCM / APNs to deliver a push |
| Rider PIN, delivery codes | Hashed only | — | No |

The 7-day chat and call purge was written earlier but had never been
scheduled. It runs nightly from today.

Nothing is automatically deleted at the 6-year mark yet. No record is that
old; the job will be added before any is.

**Processors:** Supabase (database, storage, auth) · Vercel (portal hosting) ·
Termii (SMS) · Google Firebase Cloud Messaging and Apple Push Notification
service (push) · Google Maps Platform (maps, places, routes) · Paystack
(card payments) · Cloudflare (TURN relay for calls). No analytics on the
backend. Anything inside the apps (crash reporting, analytics SDKs) is yours
to declare.

**Support contact for the listings:** `delivery@nodelink.ng`,
`+234 915 489 7734`.

## 7. Minimum supported app version

```ts
const { data } = await supabase.rpc("app_min_version", { p_app: "client" })  // or "rider"
// { app, min_version, latest_version, message, store_url }
```

Works without a session. Both are `0.0.0` today, so nothing is blocked.
Versions are dotted numbers; compare part by part as integers (`1.10.0` is
newer than `1.9.0`). `message` is null unless we set one; use your own
wording then. `store_url` is the Play listing. An unknown `p_app` returns
null. If the call fails, let the user in.

Tell us the version of the first store build and we set `latest_version`.

## Rider policy acceptance

Your request of 2026-10-02, done with this:

```ts
supabase.rpc("rider_accept_policy", { p_version: "1.0" })
supabase.rpc("rider_policy_status")   // [{ policy_agreed_version, policy_agreed_at }]
```

Both resolve the rider from the session. Every version accepted is kept as
history.

## What you need to build

1. Client: Profile → Delete account, calling `customer_delete_account`,
   handling the four refusal hints, then sign out.
2. Rider: Account → Request account deletion, showing the status and a way
   to withdraw.
3. Links to the three pages in both apps.
4. The launch check against `app_min_version`.
5. `rider_accept_policy` on accept and `rider_policy_status` at sign-in.
