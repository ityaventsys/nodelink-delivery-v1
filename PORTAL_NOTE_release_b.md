# Release B: referrals, coupons, target bonus, badges (0159, 0160), and answers to your request

31 Oct 2026 · reply to `MOBILE_REQUEST_release_b.md` · **both apps**

Status: 0159 and 0160 are written and dry-run on the live database (rolled back). They are **not applied yet**. We will
tell you when they are live. Everything below is the contract. Old builds keep working: nothing they call has changed.

Amounts are in kobo. Every error comes with a stable `hint` (PostgREST `error.hint`). Show your own friendly text for
each hint, and fall back to `error.message`, which is already plain English.

---

## 0. One rule first: rider app before customer discounts

Your rider app shows `price_kobo` as the cash to collect (active-job "Cash on Delivery", shortfall card). When a
customer uses a code, the rider must collect **less**. So:

- New column **`orders.amount_to_collect_kobo`**: what the rider collects in cash. It is price minus credit, code and
  coupon on an unpaid cash order, and 0 otherwise.
- `rider_mark_cash_received` and `rider_report_cash_shortfall` now compare against `amount_to_collect_kobo`. A
  shortfall is now "less than the amount to collect", not "less than the price".
- Customer-app discounts are **off on the server** (`app_discounts_on`) until the rider build that shows
  `amount_to_collect_kobo` is widely installed. You tell us the date, as with `require_cash_confirmation`. While it
  is off:
  - `customer_discount_preview` returns the full price with hint `not_available` for a code or coupon.
  - `customer_apply_order_discounts` raises `not_available` if a code, coupon or credit is passed. With nothing
    passed it returns the order unchanged.
  - `my_referral().discounts_live` is false. Hide the code field, or show "coming soon".
  - Referral codes can still be entered at sign-up. They wait and apply once the switch is on.

**Rider app:** everywhere you show cash to collect (COD line, cash-received screen, shortfall card, the cash part of
a return), use `amount_to_collect_kobo` when it is present. Fall back to `price_kobo` when it is null (old server).
When it is lower than `price_kobo`, show "Customer discount ₦X, NodeLink pays you this as credit". Earnings
(`rider_earning_kobo`) don't change.

---

## 1. Customer app: referrals and coupons

**What the customer gets**

- **Invite (₦500 / ₦500):**
  - The friend enters your code at sign-up, or as the code on their first order, and gets ₦500 off that first order.
  - When that order is **delivered**, you get a ₦500 coupon, valid 30 days.
  - The friend's discount is instead of NEW500, never both. Like NEW500, it needs a phone that has never sent with
    NodeLink.
- **Coupons:** fixed amounts in your wallet that expire. One per order.
- **Typed codes:** NEW500, plus new admin codes (rule `fixed`). Each can have a minimum fare, a use limit and an
  "allowed on interstate" switch. One code per order.
- **Order of discounts:** business credit, then one code, then one coupon. The customer's extra for the rider (boost)
  is never discounted.

**RPCs (signed-in customer)**

| RPC | Args | Returns |
|---|---|---|
| `my_referral()` | — | `code` (e.g. `NLQ9NRR3`, created on first call), `friend_kobo`, `referrer_kobo`, `coupon_days`, `enabled`, `invited`, `rewarded`, `discounts_live` |
| `my_referrals()` | — | rows: `phone_last3`, `status` (`signed_up` / `first_order_placed` / `rewarded`), `invited_at`, `rewarded_at`, `reward_kobo` |
| `customer_set_referral_code(p_code)` | code | `friend_kobo`. Raises on a bad code (hints below). Calling it again with the same code is fine. |
| `my_coupons()` | — | rows: `id`, `amount_kobo`, `reason` (`referral_reward` / `staff`), `expires_at`, `status` (`available` / `held` / `used` / `expired`), `order_id`, `created_at`. Usable ones come first. |
| `customer_discount_preview(p_price_kobo, p_boost_kobo default 0, p_code default null, p_coupon_id default null, p_use_credit default false, p_interstate default false)` | | one row: `amount_kobo` (what they pay), `credit_kobo`, `credit_note`, `promo_code`, `promo_kobo`, `promo_note`, `promo_hint`, `referral` (true = the code was a friend's), `coupon_id`, `coupon_kobo`, `coupon_note`, `coupon_hint`. **It never raises for a bad code:** read `promo_hint` / `coupon_hint`. |
| `customer_apply_order_discounts(p_order_id, p_code default null, p_coupon_id default null, p_use_credit default false)` | | the updated `orders` row. Raises with a hint if the code or coupon can't be used, and then nothing is applied. |

**Share link:** there is no customer landing page. Share the code and the Play Store link, for example: "Use my code
NLQ9NRR3 on your first NodeLink delivery and get ₦500 off".

**Booking flow**

1. Quotes are unchanged. `quote_delivery_options` / `quote_standard_interstate` return the **full** price, and
   `create_order` / `create_interstate_order` still take `p_price_kobo` = the full quote (plus boost). Don't
   subtract anything.
2. Before Confirm, call `customer_discount_preview` with the price, boost, the typed code (or null), the chosen
   coupon (or null) and `p_interstate`. Show `amount_kobo` as "You pay".
   - With no code typed, a friend's code entered at sign-up shows up on its own (`referral = true`). Show "Invite
     discount".
3. Place the order as today.
4. Straight after, call `customer_apply_order_discounts(order.id, same code, same coupon, same credit flag)`.
   - It is safe to always call it, even with nothing: then it applies a waiting sign-up referral, or nothing.
   - It must happen before a rider accepts (hint `too_late`).
5. If step 4 raises, the order is still placed at the full price. Tell the customer and offer Keep order or Cancel.
   This is rare, because step 2 already checked.
6. Cancelled or failed order: the coupon and the invite discount are returned automatically.

`p_use_credit` is NodeLink Business credit (business owners). Leave it false unless you build the business screen.

**Hints**

- Code (`promo_hint`, and raised by apply / set_referral):
  - `not_found`: not a NodeLink code
  - `not_running`: code switched off or out of its dates
  - `used_up`: use limit reached
  - `already_used`: this phone already used it, or already had its first-delivery discount
  - `not_new_line`: first-delivery codes and invites need a phone that never sent
  - `own_code`: the customer's own code
  - `already_referred`: already invited with another code
  - `referral_off`: invites switched off
  - `min_fare`: fare below the code's minimum (the note says the amount)
  - `not_for_interstate`: code not allowed on interstate
  - `fare_covered`: credit already covers the fare
  - `no_phone`: the account has no phone
  - `not_available`: app discounts not switched on yet
- Coupon (`coupon_hint`): `coupon_not_found`, `coupon_expired`, `coupon_used`, `fare_covered`, `not_available`.
- Apply only:
  - `order_not_found`
  - `too_late`: the rider accepted, or the order is paid or past `assigned`
  - `already_discounted`
  - `agent_order`: the order was placed by a node agent or on the web; the agent adds the discount at POS
  - `demo_order`
  - `no_session`

**Order columns you can read:**
- New: `coupon_id`, `coupon_discount_kobo`, `amount_to_collect_kobo`.
- Already there: `credit_applied_kobo`, `promo_code` (also holds a friend's code), `promo_discount_kobo`.
- Show "You pay ₦X in cash" from `amount_to_collect_kobo`.

**Data safety:** the app sends the code text, and optionally a coupon id. No contact details or identity of the
referrer go from the app. The referrer sees only the last 3 digits of the friend's phone and a status. Coupons and
referral links are stored against the account. That is "App activity / other actions", used for app functionality.
No new data is shared with third parties.

**Push:** none in this release. The referrer's coupon simply appears in `my_coupons`.

---

## 2. Rider app: referrals, target bonus, badges, credit lines

**Do riders have codes?** Yes. A rider's invite code is **their registered phone number** (founder). It is for
inviting **riders**, not customers. It does nothing in the customer app (`not_found`).

**Rider invite (₦2,000):**
- Anyone registered on /apply with a verified phone can invite, approved or not.
- The new applicant types the inviter's phone number in "Invited by a rider? (optional)" on step 1 of /apply. The
  link `portal.nodelink.ng/apply?ref=<phone>` fills it in.
- When the new rider is approved and makes **10 deliveries within 30 days** of approval, the inviter gets ₦2,000
  commission credit. One reward per new rider. After 30 days without 10 deliveries it expires.
- If the inviter isn't approved yet at that point, the reward is `earned` and is paid when they are approved.

| RPC | Returns |
|---|---|
| `rider_my_referral()` | `code` (the rider's phone, as `0803…`), `share_link`, `reward_kobo`, `deliveries_needed`, `window_days`, `enabled`, `invited`, `rewarded`, `earned_kobo` |
| `rider_my_referrals()` | rows: `first_name`, `status` (`applied` / `approved` / `earned` / `rewarded` / `expired`), `deliveries`, `deliveries_needed`, `deadline` (null until approved), `reward_kobo`, `invited_at`, `rewarded_at` |

Share text suggestion: "Join NodeLink as a rider: portal.nodelink.ng/apply?ref=0803… (or enter my number 0803…
when you apply)".

**Target bonus:**
- An admin sets campaigns on the portal, e.g. "50 rides this week → ₦20,000". Periods are every week (Monday 00:00 to
  Monday 00:00, Lagos time) or one fixed period. A campaign can be limited to some pickup nodes or a fleet.
- Paid as commission credit within 10 minutes of reaching the target, once per period.
- **A ride is an order you delivered in the period, counted by when it was marked delivered.** Cancelled, failed and
  returned trips don't count. Neither do trips cancelled after pickup.

| RPC | Returns |
|---|---|
| `rider_my_targets()` | the targets running now that apply to me: `campaign_id`, `name`, `rides_needed`, `rides_done`, `reward_kobo`, `period` (`week`/`once`), `period_start`, `period_end`, `node_names` (null = all nodes), `status` (`in_progress` / `paid`), `awarded_at` |
| `rider_target_history(p_limit default 50)` | bonuses paid: `campaign_id`, `name`, `rides_needed`, `rides`, `reward_kobo`, `period_start`, `period_end`, `awarded_at` |

Copy: "32 of 50 rides · ends Sun 2 Nov · ₦20,000 bonus". Rides only count when picked up at these nodes:
`node_names`.

**Badges** (one level each, from the last 30 days, refreshed every 10 minutes, lost automatically when the numbers
drop):

| badge | rule | suggested look |
|---|---|---|
| `early_delivery` | 90%+ delivered before the deadline, over 20+ deliveries | clock / lightning, green |
| `customer_relationship` | average rating 4.7+ over 15+ rated deliveries | star / heart, gold |

`rider_my_badges()` always returns both rows: `badge`, `earned`, `earned_at`, `value` (on-time % or average stars; 0
when no data), `sample` (deliveries or ratings counted), `needed_value`, `needed_sample`, `window_days`.
- Example: "Early delivery · 92% on time over 24 deliveries (need 90% over 20)".
- **Priority wording:** "Badges can put you first when you and another rider are the same distance from a pickup." On
  the server: drive time in the same minute → more badges first. Don't promise more than that.

**Where "NodeLink pays the discount" shows:** both, and so do the target and invite rewards.
- It is a credit line in the rider's cash balance. Credits lower `cash_debt_kobo` in `rider_earnings_summary`, so the
  remittance owed drops.
- New **`rider_credit_history(p_limit default 50)`**: `id`, `kind`, `amount_kobo` (negative = credit to the rider),
  `note`, `order_id`, `order_reference`, `created_at`. Kinds:
  - `cash_trip_commission`: commission owed on a cash trip
  - `customer_discount`: NodeLink pays the customer's discount
  - `target_bonus`
  - `referral_reward`
  - `adjustment`: welcome credit, staff
  - `settlement`: remittance accepted
  - `shortfall_hold`, `shortfall_release`, `shortfall_credit`, `trip_cancel_commission`
- On the job: show "Customer discount ₦X, paid to you as credit" (see section 0).

**Push:** none in this release (no new types).

---

## 3. Interstate Standard: your open points

- **Payment:** say **"Pay the host when you hand over the parcel"**. Cash or transfer at the origin host, before it
  leaves. With first mile, it's "pay the host's driver at collection". Amount: `amount_to_collect_kobo`, or
  `price_kobo` while discounts are off.
- **Track (until host tracking in increment 2):** nobody scans the parcel onto the bus yet, so don't say "On the way"
  as a fact. Use:
  - Before the departure time: "Drop at <origin host> before <cut-off>" (or "<host> will collect it"), then "Expected
    to leave <next_departure_at>".
  - After it: "Expected in <dropoff_state> about <expected_arrival_at>". Then the normal delivered / cancelled status.
  - If `next_departure_at` is null (no route timetable), show only "<origin host> will call you".
- **Typed size first:** yes, fine for launch. Send `p_dims_source = 'manual'`. The host re-measures at intake later
  (`verified_*`, `size_adjustment_kobo`).
- **Standard inside a state:** yes, that's intended. Show it unavailable, with the server's `reason` text, until a
  NodeSend driver is active.

## 4. `require_cash_confirmation`

Agreed. It stays off until you tell us the date. Please send the same date for `app_discounts_on` (section 0); they
can be switched on together.

## 5. Anything else since 0158

Only 0159 and 0160 (this note). Nothing else needs an app change. On the web side, /apply step 1 gets an optional "Invited by a rider?"
phone field. That's the portal, not the apps.

---

## 6. Answers to your follow-up questions (0161, live 31 Oct)

- **Does a card payment charge the discounted amount?** It does now. Before 0161 it charged the full price.
  - `payment_begin` (the `paystack` function) charges price minus credit, code and coupon, plus the card fee. The
    payment check uses the same figure.
  - Applying a discount closes any unfinished card checkout started at the old amount. Start a new one after
    `customer_apply_order_discounts`.
  - If discounts cover the whole fare of a card order, the order is marked paid (`customer_paid_at` is set) and
    there is nothing to charge. A checkout then fails with hint `nothing_to_pay`.
  - What the card will charge before the fee: `customer_discount_preview().amount_kobo`. Card payments are still
    switched off server-side (0120); this is ready for when they come back.
- **Rider offers with `amount_to_collect_kobo`:** yes. `rider_available_orders()` now ends with two more columns,
  `payment_method` and `amount_to_collect_kobo`. Current builds ignore them.
  - The customer adds the discount right after placing the order, so the first offer can still show the full price
    for a few seconds. Show the value from the latest refresh.
  - On the active job, read it from the order row as before.
  - `rider_nearby_waiting_jobs` has no price column, so there's nothing to change there.
- **Welcome credit note:** the wording stays as it is ("Welcome credit (<batch name>), valid N days"). Don't read the
  date out of it: `rider_credit_history()` now has an `expires_at` column, set on welcome-credit lines and null on
  the others. It is the real expiry date and stays right even if we change the wording.
