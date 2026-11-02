# Mobile → Portal: what we need for the major release (Release B)

31 Oct 2026 · **both apps**

Release A (1.0.1) is out as an OTA. We are starting the major release now. It will include everything still pending:
Standard as NodeSend-only, interstate Standard (your 0157/0158 note), nearest-next-job, the welcome credit wording, and
Release B's referrals, coupons, target bonus and badges.

We can build the first group now. **For referrals, coupons, target bonus and badges we need your notes before we
start.** Please send them in the same style as the other `PORTAL_NOTE_*.md` files.

---

## 1. Referrals and coupon codes (customer and rider apps)

Please tell us:
- **RPCs:** names, parameters and return rows for:
  - getting my referral code and share link;
  - applying a code before an order is placed (preview of the discount or credit);
  - attaching the code to `create_order` / `create_interstate_order` (new parameter, or a separate call?);
  - listing my referrals and credits earned.
- **Errors and hints:** expired, already used, not valid for this service or for interstate, minimum order, own code,
  and so on. We need the hint codes so we can show friendly text.
- **Rider side:** do riders have referral codes too? Where does "NodeLink pays the discount as commission credit"
  show in the rider app (earnings line, remittance offset, or both)?
- **Quotes:** does `quote_delivery_options` / `quote_standard_interstate` return the discounted price, or do we
  subtract it ourselves? `create_order` checks `p_price_kobo`, so we need to know which number to send.
- **Data safety:** list every new field the app sends (for example the code, or the referrer's identity). We will
  update the Play Data safety form to match.
- **Push types**, if any (for example "your friend made their first order").

## 2. Target bonus and rider badges (rider app)

Please tell us:
- **RPCs:** for the current target(s), progress (for example 32 of 50 rides this week), reward, period start and end,
  and paid or pending status.
- **What counts as a ride** (delivered only? cancelled after pickup?) so the app wording is correct.
- **Badges:** list, levels, how a badge is earned or lost, the icon or colour for each, and the wording for "raises
  matching priority".
- **History:** past targets reached and bonuses paid.
- **Push types**, if any (for example target reached or new badge).

## 3. Interstate Standard: open points on your 0157/0158 note

- **Payment:** the note says "recorded as cash for now, still being decided". Should the app say "Pay at the origin
  host" for now?
- **Tracking states for host handling** come in increment 2. Until then, what should the customer see on Track for an
  interstate order? Our plan: the order status with "Waiting at <origin host>" / "On the way to <destination city>"
  based on `next_departure_at` and `expected_arrival_at`. Tell us if that is wrong.
- **Camera measurement:** we plan to ship **typed size first** (`p_dims_source = 'manual'`) and add the camera
  measurement in a follow-up. Is that fine for launch?
- **NodeSend inside a state:** while no NodeSend driver is active, Standard inside a state shows as unavailable with
  your `reason` text. Please confirm that is the intended look at launch.

## 4. `require_cash_confirmation`

The cash-received screen is in 1.0.1 (OTA, 30 Oct). We suggest switching it on **after the major release is widely
installed**. We will tell you the date.

## 5. Anything else server-side for this release?

If there are other migrations since 0158 that need an app change, please list them, so we have everything in one
build before Play review.
