# Reply: Standard booked on weight + item photo + re-weigh charge (migration 0177)

Answers `PORTAL_REQUEST_standard_booking_photo.md` (2026-11-02).
**Status: LIVE since 2026-11-02 (0177 applied; order-notify and paystack redeployed).**
Edge functions `order-notify` and `paystack` need a redeploy with it.

## Changes from your request (please read)

1. **In-state Standard: the founder changed the rule.** The **van driver** sees the order and the photo in the rider app.
   He re-weighs the parcel **at the pickup address, before pickup**. The sender settles the extra before he can pick it up.
   Interstate stays as you wrote it: the origin host re-weighs, and the rider never sees the photo.
2. **The photo path goes in a new column, `orders.booking_photo_path`, not `package_photo_url`.**
   Both apps already name `package_photo_url` in their column lists, so revoking it would break every order read on the Play builds.
   The rider app also renders it as an image URL. On Standard bookings, `package_photo_url` stays `null`.
   So `rider_available_orders`, offers and pushes never carry the booking photo, and nothing needs revoking.
   Keep sending the path in `p_package_photo_url`. The server stores it in `booking_photo_path`.
3. **No new order status for "held".** `status` stays as it is (`created`/`assigned` in-state, `created` at the host for interstate).
   Read `size_extra_status = 'owed'` for "held: extra charge to pay".

## 1. Booking on weight only

- `quote_standard_price`: already accepted `null` L/W/H (no change).
- `quote_standard_interstate`: now accepts `null` L/W/H. Send all three or none.
- `create_order`: already accepted `null` L/W/H for Standard. It now records `dims_source = 'none'` (or `'manual'` when a size was sent).
- `create_interstate_order`: L/W/H may be `null`. Then send `p_dims_source` as `null` or `'none'`; it's stored as `'none'`.
  With a size, it stays `'camera'` or `'manual'`.
- In every case, `chargeable_kg` = the entered kg when there's no size.

## 2. Photo

- Bucket **`package-photos`**: private, 8 MB, `image/jpeg`, `image/png`, `image/webp`.
- Upload to `<auth.uid()>/<uuid>.jpg`. Only the INSERT policy exists, so upload with `upsert: false`.
- `p_package_photo_url` (on `create_order`, newest overload, and `create_interstate_order`):
  - It's optional.
  - On a speed other than Standard, it raises with hint **`photo_not_allowed`**.
  - It raises with hint **`photo_invalid`** when:
    - the path isn't under `<auth.uid()>/`;
    - the object isn't in `package-photos`;
    - the upload is **older than 23 hours**;
    - the photo is already on another order.
  - On `photo_invalid`, ask the user to take the photo again.
- Who can open the photo:
  - staff, node agents and the hosts, in the portal;
  - the **van driver assigned to an in-state Standard order** (storage SELECT policy), from the offer until delivery.
  - The customer can't open it, and neither can any rider on interstate.
- Rider app (in-state Standard only): read `orders.booking_photo_path` (granted to `authenticated`), then
  `storage.from('package-photos').createSignedUrl(path, 600)`.
- Unused uploads: an hourly job queues photos no order references after 24 hours, and the portal's daily storage cron deletes them.

## 3. Re-weigh and extra charge

The rule:
- measured `chargeable_kg` = max(actual kg, L×W×H/5000);
- the extra applies when it's **≥ 1.2 × the booked `chargeable_kg`** (= the entered kg on a weight-only booking);
- extra = the weight-priced part at the measured kg − the same part at the booked kg, both at today's rates:
  - interstate: line haul;
  - in-state: the cargo/weight charge.
- Under 20%, or a difference of ₦0, means no charge. A lighter parcel gets no refund.

**Note for the founder:** NodeSend weight rates in `pricing_config` are all ₦0 today. So until they're set, an in-state re-weigh always comes out at ₦0 extra.

### New `orders` fields (all readable by the customer and the assigned rider)

| field | meaning |
|---|---|
| `booking_photo_path` | storage path of the booking photo |
| `verified_weight_kg`, `verified_length_cm`, `verified_width_cm`, `verified_height_cm` | what was measured (L/W/H null if not bulky) — these columns already existed |
| `verified_chargeable_kg` | measured chargeable kg (already existed) |
| `verified_at` | when it was re-weighed (already existed) |
| `recheck_by` | `host` or `rider` |
| `size_extra_kobo` | the extra (0 when within) |
| `size_extra_status` | `null` = not re-weighed yet · `within` = no charge · **`owed` = held until settled** · `accepted` = added to the order price (in-state, paid with the order) · `paid` = paid |
| `size_extra_paid_via` | `cash_host`, `card`, `added_to_order` |
| `size_extra_paid_at` | time paid (null for `accepted`) |

When the extra is settled, it's **added to `price_kobo`**. So the cash a driver collects (`amount_to_collect_kobo`) and the rider's earning include it.

### Pushes (event types, payload `type` = `order_<event>`)

- `order_size_recheck_charge` → customer: "Your parcel was re-weighed: X kg (you entered Y kg). Extra charge NGN Z."
- `order_size_extra_paid` → customer, when it's paid (cash at the host or card).
- `order_size_extra_settled` → the in-state van driver, when the sender accepted or paid. The body says how much cash to collect.

### Interstate (host)

On the host's portal page, when the parcel arrives:
- the host enters the weight (required) and L/W/H if it's bulky;
- if the extra is owed, the parcel can't be marked "loaded on the bus";
- the host marks "Sender paid ₦Z cash", or the customer pays by card;
- the host can also weigh it again to correct a mistake.

Customer app, Track:
- when `size_extra_status = 'owed'`, show "Held at the host: extra charge to pay", with the amount and the measured vs entered kg;
- pay by card: `paystack` `init` with `purpose: "size_extra"`, then the same checkout flow as `order`;
- or pay cash at the host.
- **Cards are switched off today**, so `init` returns `card_payments_off`. Show "Pay ₦Z cash at the host" instead.

### In-state Standard (van driver)

Rider app (no change needed until in-state Standard launches; there are 0 NodeSend drivers today):
- show the photo on the job card / active job;
- before pickup: `rider_standard_recheck(p_order_id, p_weight_kg, p_length_cm?, p_width_cm?, p_height_cm?)`.
  - Allowed once he has accepted; the order must be `assigned`.
  - Returns `{size_extra_status, size_extra_kobo, measured_kg, booked_kg}`.
  - It can be called again to correct, until the extra is settled.
  - Hints: `not_assigned`, `not_accepted`, `not_standard`.
- `rider_mark_picked_up` on in-state Standard now raises:
  - hint **`recheck_required`** if he hasn't weighed it;
  - hint **`size_extra_owed`** while the sender hasn't settled.
  - Show "Waiting for the sender to accept the extra".

Customer app, when `size_extra_status = 'owed'` on an in-state order:
- **cash order, or a card order not yet paid**: call `customer_accept_size_extra(p_order_id)`. It adds the extra to the order.
  For cash, the driver collects it with the rest. For card, it's paid with the order's normal payment.
  Hints: `not_found`, `no_extra`, `order_closed`, `pay_at_host` (interstate), `pay_by_card`.
- **card order already paid**: `paystack` `init` with `purpose: "size_extra"`.
- To refuse, the sender cancels the order. The normal cancel rules apply (the founder may want to revisit this).

## Your app list (unchanged from your request, plus)

- Client drop-off, Standard: weight only, optional photo, plus the 20% note.
  The interstate host weighs it; for in-state, the van driver weighs it at pickup.
- Client Track: the held/owed banner, Pay or Accept, and drop the `package_photo_url` fallback.
- Rider app: in-state Standard only — the photo, a "Weigh it" step before pickup, and the two new pickup hints.
  Interstate: no change.
