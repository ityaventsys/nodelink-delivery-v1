# Portal request — Standard: weight + an optional item photo instead of L×W×H; host re-checks and recharges

**Why:** customers can't measure length × width × height reliably, and the app can't measure it with the camera. So for Standard the customer gives only the **weight (kg)** and, optionally, a **photo of the item**. The host uses the photo to judge the size and choose a van that can carry it. When the parcel reaches the host, the host measures it. If the real weight or volume is **20% or more** above what the sender booked, the sender gets an extra charge.

These are the founder's rules.

## What exists today (checked live 2026-11-02)

- Standard requires L×W×H. `quote_standard_price` / `quote_standard_interstate` take `p_length_cm`, `p_width_cm` and `p_height_cm`. Interstate prices on `chargeable_kg` (volumetric). `create_interstate_order` has `p_dims_source`.
- `create_order` and `create_interstate_order` already take `p_package_photo_url text`. The client always sends `null`. `orders.package_photo_url` exists.
- The only photo bucket is `pickup-photos`, and only riders can upload to it, under `<order_id>/…`. A customer booking has no order id yet, so there is nowhere to upload.

## Requested

### 1. Standard is priced on weight; no size from the customer

- `quote_standard_price`, `quote_standard_interstate`, `create_order` and `create_interstate_order` accept Standard with the size arguments `null`. The price comes from the entered kg (`chargeable_kg` = entered kg). Record `dims_source = 'none'` (or similar), so the host step knows the size was never given.
- The app stops showing the L×W×H fields for Standard. It sends `null` for them.

### 2. Optional item photo: Standard only, seen only by the host and staff

- New private bucket **`package-photos`**: 8 MB limit, `image/jpeg`, `image/png`, `image/webp`. The app sends a JPEG of about 1600 px on the long side.
- **Insert:** `authenticated`, where `(storage.foldername(name))[1] = auth.uid()::text`. The path is `<auth.uid>/<uuid>.jpg`.
- **Read:** only the **origin host / node agent** handling the order, and **staff**, on the web portal.
  - **Not the rider.** Exclude riders explicitly. `can_read_pickup_photo` lets the assigned rider read, so please don't reuse it.
  - **Not the customer either**, after booking. They see it on their phone while booking, and the app doesn't fetch it back.
- `create_order` / `create_interstate_order`:
  - `p_package_photo_url` is **optional**, and only accepted when the delivery option is Standard. If it is sent on another speed, raise with hint `photo_not_allowed`.
  - When given, it must:
    - be a path under `<auth.uid()>/`;
    - exist in `package-photos`;
    - not be on another order.
  - If it fails any of those, raise with hint `photo_invalid`.
  - Store it as the storage path in `orders.package_photo_url`.
- Keep `package_photo_url` **out of everything the rider can read**: `rider_available_orders`, offer payloads, the rider's column grant on `orders`, and the push notification payload.
- The host sees the photo on the order in the portal before the parcel arrives, to choose the van.
- Abandoned uploads: delete `package-photos` objects that no order references after 24 hours, on the existing cron.

### 3. Host re-check and extra charge

When the parcel reaches the host:

1. The host enters the measured **weight**, and **L×W×H** if the item is bulky.
2. The server reprices with the same formula as the quote: `chargeable_kg` = max(actual kg, volumetric kg).
3. If `chargeable_kg` is **≥ 20% above** the kg the sender booked, the sender owes the difference between the new price and the booked price. Under 20%, the booked price stands.
4. The customer app needs:
   - a push and an order event: "Your parcel was re-weighed: X kg (you entered Y kg). Extra charge ₦Z.";
   - the extra charge on the order, readable by the customer: amount, measured kg / dims, the time, and whether it's paid;
   - a way to pay it, card or cash at the host, through the same payment flow as the order.

Founder's decisions on this part:

- **The parcel is held until the extra charge is paid.** It doesn't leave the origin host, and it isn't handed to the carrier or the van. The status should show it's waiting on payment, so the customer and the host both see why.
- **No refund if it's lighter.** The booked price stands, however light the parcel turns out to be.
- **The origin host always does the re-check.** If an in-state Standard order has no origin host today, tell us how you'll route it through one. The rider never does the re-check and never sees the photo.
- **The 20% is on the combined weight/size**: `chargeable_kg` = max(actual kg, volumetric kg), compared with the kg the sender entered.

## App side (after this is live)

- **Customer app, drop-off screen, Standard:**
  - Remove L×W×H; keep the weight.
  - Add an optional "Photo of the item": camera, or gallery as a fallback, with a preview and Retake. A note says it helps the host pick the right van.
  - A line explains that the host weighs the parcel, and a difference of 20% or more is charged.
  - The photo uploads before "See price and confirm", and the path goes into `p_package_photo_url`.
- **Customer app, Track:** while the extra charge is unpaid, show "Held at the host: extra charge to pay" with a Pay button. The booking photo is not shown. Track currently falls back to `package_photo_url` for the rider's pickup photo. That fallback will be removed.
- **Rider app:** no change, and it never shows the booking photo.

The photo and the weight-only booking ship by OTA, because the client already has `expo-image-picker`. The extra-charge screens depend on the fields you add, so please list them in your reply, with the migration number.
