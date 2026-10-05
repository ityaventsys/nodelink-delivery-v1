# Portal request — what the Play Store submission needs from the portal

Date: 2026-10-04
From: mobile (client app and rider app)
Status: **answered — portal `0099`–`0101`, live 2026-10-05** (reply:
`nodelink-portal/supabase/docs/2026-10-05_reply_play_store_readiness.md`).
Mobile built, 2026-10-05, not yet run on a device:

- Client: Profile → Delete account (`lib/accountDeletion.js`), privacy and
  terms links, launch check (`components/UpdateRequiredGate.js`).
- Rider: Account → Request account deletion with status and withdraw
  (`lib/accountDeletion.js`), privacy and terms links, launch check, policy
  acceptance synced to the portal (`lib/policyAcceptance.js`), drawn geofence
  radius capped for the demo node.

One follow-up ask is open — see the end of this file.

## Context

We are starting the Play Store submission for both apps (`ng.nodelink.client`,
`ng.nodelink.rider`). A readiness audit on 2026-10-04 found a list of gaps.
Most are mobile-only (listed at the end so you can see the whole picture).
The ones below cannot be closed without the portal: Play will reject the apps,
or reviewers will not get past the login screen, until they exist.

§1–§4 block submission. §5–§6 block filling in the Play Console forms. §7 is
a nice-to-have we would like before public launch.

## 1. Customer account deletion

Play requires that an app which lets a user create an account also lets them
delete it from inside the app. The client creates accounts in-app (phone OTP),
and there is no deletion path today — no RPC, no screen.

Ask: `customer_delete_account()` — resolves the caller from the session,
deletes or anonymises the customer, revokes their sessions and removes their
push tokens. Mobile adds a "Delete account" entry on the Account screen that
calls it and signs out.

Questions for the portal:

- Active orders: refuse while an order is in progress, or cancel it? Mobile
  would prefer a refusal with a clear error code so the app can say why.
- What is kept, and for how long? We expect order and payment records have to
  be retained (anonymised) for accounting. Play makes us state exactly what is
  deleted and what is retained, so we need the list — see §3 and §6.
- Immediate, or a grace period during which signing in again cancels it?

## 2. Rider account deletion

Riders are created on the portal (`portal.nodelink.ng/apply`), not in the app,
so Play may not insist on in-app deletion — but the deletion web page in §3
has to cover riders too, and we would rather offer it in the app.

Ask: `rider_request_account_deletion()` — records a request for ops to
process, since a rider may have an active job, cash in hand or remittances
under review. Returns a status the app can show ("requested on …"). If you
would rather keep this entirely on the web, say so and mobile will just open
the §3 URL from the Account screen.

## 3. Public web pages

Play needs these as public URLs — reachable without signing in, not a PDF,
and not geo-blocked (reviewers are outside Nigeria). They go in the Play
Console listing and mobile links to them from both apps.

| Page | Must contain |
| --- | --- |
| Privacy policy | Both apps by name; what is collected (see §6); why; who it is shared with; retention; how to request deletion; a contact address. Must mention rider **background location** explicitly. |
| Account deletion | App names; the steps to request deletion (in-app and without the app); what is deleted; what is kept and for how long. Play checks this page against the Data safety form. |
| Terms of service | The customer policy (v1.1) and the Rider Risk, Safety & Conduct Policy already shown in the apps would do, if published at a URL. |

Ask: stable URLs for the three pages (for example `nodelink.ng/privacy`,
`nodelink.ng/delete-account`, `nodelink.ng/terms`). Tell us the final URLs and
we hard-code them.

## 4. Reviewer access

Play reviewers must be able to sign in and reach the main features of each
app. Today they cannot do either.

**Client.** Sign-in is `supabase.auth.signInWithOtp({ phone })` over SMS. A
reviewer has no Nigerian SIM.

Ask: a test phone number with a fixed OTP (Supabase Auth supports this in the
phone provider settings), attached to a demo customer.

**Rider.** Sign-in is phone + PIN through `rider-auth`, which a reviewer can
use if given credentials. But a rider can do nothing until checked in, and
check-in is geofenced to a service node.

Ask: a demo rider (phone + PIN, already approved, policy accepted) and a way
for that rider to check in from anywhere — a flag on the rider that skips the
distance check, or a demo node. Your choice; mobile needs no change if it is
server-side.

**Both.** The demo accounts must not touch real operations:

- Orders created by the demo customer must not be offered to real riders, and
  must not take a real card payment. If demo orders could be matched only to
  the demo rider, a reviewer could see the whole flow end to end.
- The demo rider must not be offered real customers' orders.
- Ideally the demo rider always has one job to look at (a standing test order),
  since a reviewer will not wait for one.

Tell us how you want to isolate these and what credentials to put in the
Play Console "App access" form.

## 5. Production backend

The rider's EAS `production` environment is empty; `preview` has
`EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`,
`EXPO_PUBLIC_RTC_ICE_URL` and `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY`. The client's
`production` environment has the first three. No production build of either
app has been made yet.

Questions for the portal:

- Is the Supabase project the preview builds use today the production one, or
  will there be a separate production project? We need the URL, anon key and
  ICE URL to put in the store builds.
- If it is the same project: does test data (orders, riders, nodes created
  during development) need clearing before launch, and who does that?
- SMS OTP: are the provider's sending limits and the login rate limit
  (`PORTAL_REQUEST_login_rate_limit.md`) sized for public sign-ups?

## 6. Facts for the Data safety form

Play's Data safety form is a legal declaration; mobile cannot answer these
from the app code. For each item, we need: is it stored server-side, for how
long, and is it shared with any third party?

- Customer and rider phone numbers, names, rider KYC documents
- Rider location — live position, and any location history kept
- Chat messages, chat images and voice notes
- Call records (who called whom, when) — calls themselves are peer-to-peer
- SOS recordings and SOS location trails
- Parcel photos taken at pickup
- Payment data — what Paystack holds versus what the portal stores
- Push tokens

Also: the list of third-party processors (SMS provider, Paystack, Firebase
Cloud Messaging, TURN provider, any analytics), and a support contact (email
and, if there is one, a phone number) for the store listings.

## 7. Minimum supported app version (nice-to-have)

Once the apps are public, old builds stay installed indefinitely. Neither app
can be told it is too old, so a breaking RPC change would silently break
riders mid-shift.

Ask: a readable config — for example `app_min_version(p_app text)` returning
`{ min_version, latest_version, message }` — that both apps check on launch.
Below `min_version` the app shows an "Update required" screen linking to the
store.

## Not asked of the portal — mobile is handling

For completeness, so nothing looks forgotten:

- Removing `READ_CALL_LOG`, `CALL_PHONE` and `READ_PHONE_STATE` from the client
- Target API level (possible Expo SDK 54 upgrade)
- Play signing SHA-1 on the Google Maps key
- Play Console declarations: background location, foreground services,
  full-screen intent, display over other apps
- Store listing assets, content rating, app version numbers
- Crash reporting

## Follow-up (2026-10-05)

The three pages in §3 are deployed and load publicly (checked 2026-10-05), so
the in-app links work. SMS sending limits (§5) are with the owner (prepaid
Termii plan) — nothing needed from the portal.

One ask:

- **`/delete-account`, client steps.** The page says "Go to **Account**. Tap
  **Delete account**". In the client app that screen is called **Profile**
  (header "Account Profile", opened from the profile icon). Please change the
  client steps to "Go to **Profile**. Tap **Delete account**". The rider steps
  ("Go to **Account**. Tap **Request account deletion**") already match.
  Play compares this page with the app, so the wording should agree.

Two things mobile still owes you, no action yet:

- The first store build of both apps will be version **1.0.0**. Set
  `latest_version` to that when we confirm the builds are submitted; leave
  `min_version` at `0.0.0`.
- The submission date, so test data is cleared again beforehand.
