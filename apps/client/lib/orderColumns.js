// Every `orders` column the apps may read. Migration 0068 (2026-09-19) revoked
// table-level SELECT on `orders` and granted column-level SELECT on everything
// EXCEPT `delivery_pin_hash`, so `select('*')` / `select()` now fails with
// "permission denied for table orders" — always name columns. A NEW orders
// column isn't readable until the portal grants it; if a screen gets
// "permission denied" for a column that exists, that's why — tell the portal.
// PIN issue/verify/resend go through RPCs, never through this table.
export const ORDER_COLUMNS =
  'id, customer_id, pickup_node_id, pickup_label, pickup_lat, pickup_lng, dropoff_label, ' +
  'dropoff_lat, dropoff_lng, receiver_phone, price_kobo, status, assigned_rider_id, ' +
  'created_at, updated_at, package_weight_kg, package_type, package_description, ' +
  'package_photo_url, payment_status, rider_earning_kobo, platform_commission_kobo, ' +
  'paid_at, paid_by, payout_method, payout_reference, confirmed_by_rider_at, ' +
  'accepted_by_rider_at, reference, payment_method, commission_kobo, delivery_option, ' +
  'rbt_route_mins, rbt_band, rbt_mins, rbt_latest_arrival_at, dropoff_zone, ' +
  'zone_commission_discount_pct, package_length_cm, package_width_cm, package_height_cm, ' +
  'chargeable_kg, dimensions_missing, cargo_card, option_base_kobo, cargo_surcharge_kobo, ' +
  'modifiers_kobo, delivery_pin_generated_at, delivery_pin_verified_at, ' +
  'delivery_pin_attempts, rider_last_lat, rider_last_lng, rider_last_ping_at, ' +
  'status_reason, sender_name, sender_phone, reference_id, package_pickup_photo_path, ' +
  'vehicle_type, created_by_agent_id, sender_verification_id, price_boost_kobo, matching_mode, ' +
  'rider_arrived_at, return_status, return_settlement, reorder_of_order_id, customer_paid_at, ' +
  'cash_received_at, cash_received_from, source, awaiting_confirmation_at, confirmed_at, ' +
  // Discounts (portal 0152, 0159): credit, code, coupon, and the cash left to pay.
  'credit_applied_kobo, promo_code, promo_discount_kobo, coupon_id, coupon_discount_kobo, amount_to_collect_kobo, ' +
  // Standard re-weigh (portal 0177). booking_photo_path is left out on
  // purpose: the customer can't open the photo after booking.
  'size_extra_status, size_extra_kobo, size_extra_paid_via, verified_weight_kg, verified_chargeable_kg, recheck_by';

