import { supabase } from './supabaseClient';

// Extra for the rider + choose-your-own-rider (portal migrations 0081/0082).
// Spec: "Mobile spec: extra for rider + choose your rider" (2026-09-25).
// Same `{ data, error }` convention as lib/ratings.js — errors are friendly
// strings, never raw Postgres text.

// pricing_config.max_price_boost_pct — the app doesn't read pricing_config,
// so the spec says assume its default. The server enforces the real cap.
export const MAX_PRICE_BOOST_PCT = 100;

export const EXTRA_QUICK_PICKS_KOBO = [20000, 50000, 100000];

/** Largest extra allowed on a quote: whole naira, at most MAX_PRICE_BOOST_PCT of it. */
export function maxExtraKobo(quoteKobo) {
  if (!quoteKobo || quoteKobo <= 0) return 0;
  return Math.floor((quoteKobo * MAX_PRICE_BOOST_PCT) / 100 / 100) * 100;
}

/** Order-screen line for an order carrying an extra, or null when it has none. */
export function extraForRiderLine(order, naira) {
  const boost = Number(order?.price_boost_kobo) || 0;
  return boost > 0 ? `includes ${naira(boost)} extra for your rider` : null;
}

export function isManualMatching(order) {
  return order?.matching_mode === 'manual';
}

/**
 * A web order (portal 0137) held until the pickup node's agent phones the
 * sender. It has matching_mode 'manual' but nobody can choose a rider or
 * switch to automatic yet, so check this before isManualMatching.
 */
export function isAwaitingConfirmation(order) {
  return order?.awaiting_confirmation_at != null;
}

const one = (data) => (Array.isArray(data) ? data[0] : data);

// `message` substrings from the spec's error table → what the customer sees.
// `code` lets the screen react (refresh the list, drop the picker).
function mapChoiceError(error) {
  const message = error?.message ?? '';
  if (error?.hint === 'awaiting_confirmation')
    return { code: 'awaiting_confirmation', error: 'NodeLink is confirming this order with you first. Our agent will call you.' };
  // Closed hours (portal 0107): the server's message gives the times.
  if (error?.hint === 'night_closed')
    return { code: 'night_closed', error: message.replace(/^[a-z_]+:\s*/i, '') };
  if (message.includes('not available for this order'))
    return { code: 'rider_unavailable', error: 'That rider just became unavailable. Pick someone else.' };
  if (message.includes('already accepted'))
    return { code: 'accepted', error: 'A rider has already accepted this order.' };
  // customer_switch_to_manual_matching / customer_set_price_boost (portal 0091)
  if (message.includes('already paid'))
    return { code: 'paid', error: "This order is already paid, so the extra can't be changed." };
  if (message.includes('can only be raised'))
    return { code: 'not_raised', error: 'The extra can only go up, not down.' };
  if (message.includes('cannot be more than'))
    return { code: 'over_cap', error: "That's more than the maximum extra for this order." };
  if (message.includes('whole naira'))
    return { code: 'not_whole', error: 'The extra must be a whole naira amount.' };
  if (message.includes('can no longer change'))
    return { code: 'locked', error: 'This order can no longer be changed.' };
  if (message.includes('uses automatic matching'))
    return { code: 'auto', error: "This order is already being matched automatically." };
  if (message.includes('not found or not yours'))
    return { code: 'not_found', error: "We couldn't find this order." };
  return { code: 'error', error: 'Something went wrong. Please try again.' };
}

/**
 * `customer_order_available_riders` — riders who can take this order right
 * now, best rated first: `rider_id, first_name, last_name, plate_number,
 * vehicle_type, rating, rating_count, checked_in_at`.
 */
export async function fetchAvailableRiders(orderId) {
  const res = await supabase.rpc('customer_order_available_riders', { p_order_id: orderId });
  if (res.error) return { data: [], ...mapChoiceError(res.error) };
  return { data: res.data ?? [], error: null, code: null };
}

/** `customer_choose_rider` — offer the order to a rider, or move a pending pick. */
export async function chooseRider(orderId, riderId) {
  const res = await supabase.rpc('customer_choose_rider', {
    p_order_id: orderId,
    p_rider_id: riderId,
  });
  if (res.error) return { data: null, ...mapChoiceError(res.error) };
  return { data: one(res.data) ?? null, error: null, code: null };
}

/** `customer_switch_to_auto_matching` — withdraws any pending pick. `switchToManualMatching` takes it back. */
export async function switchToAutoMatching(orderId) {
  const res = await supabase.rpc('customer_switch_to_auto_matching', { p_order_id: orderId });
  if (res.error) return { data: null, ...mapChoiceError(res.error) };
  return { data: one(res.data) ?? null, error: null, code: null };
}

/**
 * `customer_switch_to_manual_matching` (portal 0091) — withdraws any pending
 * automatic offer and lets the customer pick. Allowed until a rider accepts;
 * `customer_switch_to_auto_matching` takes it back.
 */
export async function switchToManualMatching(orderId) {
  const res = await supabase.rpc('customer_switch_to_manual_matching', { p_order_id: orderId });
  if (res.error) return { data: null, ...mapChoiceError(res.error) };
  return { data: one(res.data) ?? null, error: null, code: null };
}

/**
 * `customer_set_price_boost` (portal 0091). `extraKobo` is the NEW TOTAL
 * extra, not an increment; it can only go up. Riders who ignored or declined
 * the order become eligible again, and an auto order is re-matched at once —
 * the returned row may already be `assigned`.
 */
export async function setPriceBoost(orderId, extraKobo) {
  const res = await supabase.rpc('customer_set_price_boost', {
    p_order_id: orderId,
    p_price_boost_kobo: extraKobo,
  });
  if (res.error) return { data: null, ...mapChoiceError(res.error) };
  return { data: one(res.data) ?? null, error: null, code: null };
}

/** Whether the extra can still be raised: cash always, card until it's paid
 * (`customer_paid_at`, portal 0096 — `payment_status` is the rider's payout). */
export function canRaiseExtra(order) {
  if (!order) return false;
  const boost = Number(order.price_boost_kobo) || 0;
  const cap = maxExtraKobo((Number(order.price_kobo) || 0) - boost);
  if (boost >= cap) return false;
  return order.payment_method === 'cash' || !order.customer_paid_at;
}

export function riderDisplayName(rider) {
  return [rider?.first_name, rider?.last_name].filter(Boolean).join(' ') || 'Rider';
}
