# Rider auth security fix: what changed and what the app must do

For: rider-app team. Date: 2026-09-23.
Server side: `rider-auth` edge function **redeployed** (fixed in
`nodelink-delivery-v1/supabase/functions/rider-auth/index.ts`, committed on the
`security` branch) + portal migration `0078_rider_auth_lockdown.sql`.

**Please pull that commit before your next `supabase functions deploy
rider-auth`.** Deploying an older copy would reopen everything below.

## What was wrong

`rider-auth` ran every action with the service role and **never checked who
was calling**. It trusted `rider_id`, `order_id`, `bucket` and `path` from the
request body, and the public key in the app was enough to call it. Confirmed
on the live function with requests that couldn't change anything:

1. **Any rider account could be taken over.** `ensure_rider_session` returned
   a signed-in session for any rider ID or phone number, with no PIN. Every
   rider's Supabase password was also the fixed pattern
   `NL-Rider-<id>-AuthDedicatedSecret123!`.
2. **Any PIN could be reset.** `forgot_pin` returned the reset code in its
   response (`dev_code`), and `set_new_pin` accepted any `account_id` without
   a verified code.
3. **Any order could be marked delivered or picked up** (`complete_delivery`,
   `mark_picked_up`) by writing `orders.status` directly, which skipped the
   delivery PIN, the pickup photo and the assignment check. `cancel_order`
   could release any order, even one already picked up.
4. **Any private file could be read or overwritten**
   (`get_storage_signed_url`, `upload_chat_attachment`: any bucket, any path,
   `upsert: true`). That includes KYC documents, pickup photos and SOS media.
5. **Anyone could read and send chat as anyone.**
6. **Login accepted any PIN** for a rider with no PIN set, and also accepted
   a PIN stored in plain text.
7. In the database: `rider_check_in(p_rider_id, …)` and
   `rider_exit_node(p_rider_id, …)` were callable by anyone for any rider.

## What the server does now

| Action | Now |
|---|---|
| `login`, `forgot_pin`, `verify_reset_otp`, `set_new_pin` | Only actions that work without a session. |
| **Everything else** | Needs the rider's own access token in `Authorization: Bearer <jwt>`. Otherwise **401** `{ code: "unauthenticated" }`. The rider comes from the token; any `rider_id` in the body is ignored. |
| Any `order_id` in the body | Must be assigned to this rider, otherwise 404. |
| Any `thread_id` in the body | Must be a `kind='rider'` thread for this rider or their order, otherwise 404. |
| `upload_chat_attachment`, `get_storage_signed_url` | Buckets `chat-files`, `chat-voice`, `rider-documents` only. Allowed paths: `<thread id>/…` or `tickets/<ticket id>/…` (the rider's own), and `remittances/<rider id>/…` in `rider-documents`. **`upsert: false`**: an existing file can't be replaced, so use unique names (the app already does). No more silent retry into `rider-documents`. |
| `send_chat_voice` / `send_chat_file` | `audio_path` / `file_path` must start with `<thread_id>/`. |
| `complete_delivery` | **Read-only.** Returns the order once it's `delivered`; otherwise 409 "Confirm delivery with the receiver's PIN first". Delivery happens only through the `rider_complete_delivery` RPC (the PIN flow you already use). |
| `cancel_order` | Calls `rider_reject_order` **as the rider**, so it only releases an order still `assigned` to them (not picked up), and it gets re-matched. |
| `get_rider_profile` | Always the signed-in rider's own profile; `phone` / `rider_id` in the body are ignored. |
| `forgot_pin` | No `dev_code` in the response. Returns 429 if a code was requested in the last 45 s. |
| `set_new_pin` | 403 unless `verify_reset_otp` succeeded for that `account_id` in the last 15 min (the verification is used up). Also now updates `riders.pin_hash`, matched by phone, so the new PIN actually works at login. |
| `login` | Accepts only a matching PIN hash. Sets a new random Supabase password on every login. |
| `ensure_rider_session`, `mark_picked_up`, `pickup_order`, `request_delivery_otp`, `verify_delivery_otp` | **Removed**: 410. (The delivery-OTP pair was already broken: the `orders.delivery_otp*` columns don't exist.) |

Database (0078):
- `rider_check_in(p_rider_id, …)`, `rider_exit_node(p_rider_id, …)` and
  `rider_self_check_in(p_rider_id, …)` are now **service role only** (the
  portal's node-agent screen).
- **New:** `rider_exit_node(p_exit_status, p_order_id, p_agent_id, p_note)`,
  which checks out the signed-in rider (only `'checked_out'` is allowed). Your
  `checkOut()` already calls it with those exact arguments first, so it simply
  starts working.
- `request_phone_otp`, `verify_phone_otp`, `set_rider_pin`,
  `start_web_application` and `submit_rider_application` can no longer be
  called from the app. They already failed for app users, because those
  tables give them no access.
- Every rider's Supabase password was replaced with a random one, and **every
  rider session was ended. All riders need to sign in again once.**

## Changes needed in the app

**Must do (these features are broken until you do):**

1. **`lib/orders.js` `callOrderServerAction()` and `lib/riderProfile.js`
   `callRiderAuthApi()`** send the *anon key* as the bearer token, so the
   server now answers 401. Switch both to
   `supabase.functions.invoke('rider-auth', { body })`, which sends the
   rider's token.
   Affected: `cancel_order`, `complete_delivery`, `get_rider_profile`,
   `update_rider_name`. (Cancelling still works meanwhile: your follow-up
   `rider_reject_order` RPC does the real work.)
2. **Handle 401 `code: "unauthenticated"`** from `rider-auth`: call
   `forceSignOut()` and send the rider to sign-in.

**Remove (dead or refused now):**

3. `forgot-pin.js`: the direct `start_web_application` + `request_phone_otp`
   fallback. It made the code on the phone. `reset-pin-otp.js`: the direct
   `verify_phone_otp` fallback, and the `__DEV__` bypass that continues after
   a failed verify. `new-pin.js`: the direct `set_rider_pin` and
   `riders_account` update fallback. The `codeHint` / `dev_code` pre-fill no
   longer arrives.
4. `presence.js`: the "legacy fallback with p_rider_id" for both check-in and
   check-out. Check-in should be `rider_self_check_in(p_lat, p_lng)` only.
   The unguarded fallback also got around the node geofence.
5. `sign-in.js`: the `login_rider_with_pin` RPC fallback. It never gives a
   session, so the rider looks signed in but every RPC fails.
6. `lib/onboarding/pin.js` calls `set_rider_pin_from_plain` /
   `verify_rider_pin`, which **don't exist**, so the in-app onboarding PIN step
   has never worked. `lib/onboarding/otp.js` / `phone.js` call functions that
   are now server-only. Send in-app onboarding through the landing page's
   `/api/onboarding/*` routes (service role), or drop it for the web flow.
7. Any remaining use of the removed actions listed in the table above.

**Heads-up:**

- **One rider has no PIN at all.** Before this they could sign in with any
  PIN; now they can't. They need to use "Forgot PIN" once. That works now,
  because `set_new_pin` updates the rider row by phone.
- Login has no attempt limit. A 6-digit PIN can be guessed by repeated calls
  to `login` or to `login_rider_with_pin`, which the public key can still
  call. Please add a lockout (for example 5 failures, then 15 minutes), and
  after step 5 we can revoke `login_rider_with_pin` from `anon`.

## How we checked

After the deploy, the same no-change requests with only the public key:
upload, signed URL, `complete_delivery`, `cancel_order` and chat → all 401.
`ensure_rider_session` → 410. `set_new_pin` without a verified code → 403
("Verify the code sent to your phone first"). A bad login → "Invalid phone or
PIN". 0078 was tested on a local Postgres (unguarded check-in/out denied, the
new check-out works only for the signed-in rider, only rider auth users were
touched).
