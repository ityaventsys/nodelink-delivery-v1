# 0179: NodeSend price guard + item photo on every option (for mobile)

Date: 2026-11-02. Migration: `supabase/migrations/0179_nodesend_price_guard_photo_all_options.sql`.

## 1. NodeSend quotes refuse until NodeSend prices are set

Any NodeSend price (`quote_price` / `quote_price_details`, `quote_scheduled_price`,
`quote_same_day_price`, `quote_standard_price`, `create_order` with
`p_vehicle_type = 'NODESEND'`) now raises:

- message: `NodeSend prices are not set yet. Choose Bike, or ask NodeLink to set NodeSend prices`
- hint: `nodesend_prices_not_set`

This applies while `pricing_config.nodesend_base_price` is 0. Before this change a
NodeSend quote came back at the bike price (₦2,200 for 100 kg in the founder's test).

**Customer app:** when the NodeSend quote fails with this hint, show the message
next to the NodeSend choice and keep Bike selectable. Do not show a price.
Bike quotes are unchanged.

## 2. Item photo allowed on every delivery option

0177 allowed the optional item photo on Standard only. Other options were refused
with `photo_not_allowed`. Now Instant, Scheduled and Same-day accept it too, with
the same upload rules:

- private bucket `package-photos`, path `<auth.uid>/<file>`
- sent as `p_package_photo_url` to `create_order`
- stored in `orders.booking_photo_path`. `package_photo_url` stays null on every new order.
- errors: hint `photo_invalid` only (`photo_not_allowed` no longer happens)

**Customer app:** show the optional "Add a photo of the item" step on every option,
not only Standard.

**Rider app:** the rider assigned to an in-state order (any option) can read the
photo (storage policy `can_read_package_photo`, while the order is
assigned / picked_up / in_transit). Show `booking_photo_path` on the active job as
the Standard job does today (signed URL from bucket `package-photos`). Riders still
don't see it in offers or the open-jobs list. Interstate photos stay with hosts.

The re-weigh and the 20% extra charge are still for Standard only.

Old builds keep working: they send no photo on non-Standard orders, and a NodeSend
quote fails with a readable message.
