// Referrals, coupons and codes (portal 0159, PORTAL_NOTE_release_b.md §1).
//
// Quotes and create_order / create_interstate_order stay on the FULL price.
// Before Confirm, customer_discount_preview says what the customer will pay;
// straight after the order is placed, customer_apply_order_discounts applies
// the same code / coupon (and any friend's code waiting from sign-up). Both
// are refused until the server's app_discounts_on switch is on, which
// my_referral().discounts_live tells the app — hide the code field until then.
import { supabase } from './supabaseClient';

const one = (data) => (Array.isArray(data) ? data[0] : data);

// Every hint in the note, in the customer's words. `fallback` is the server's
// own message (already plain English) for anything not listed.
const HINT_TEXT = {
  not_found: 'That isn’t a NodeLink code. Check it and try again.',
  not_running: 'That code isn’t running right now.',
  used_up: 'That code has been used up.',
  already_used: 'You’ve already used that code, or already had your first-delivery discount.',
  not_new_line: 'That code is for a phone number that has never sent with NodeLink.',
  own_code: 'That’s your own invite code. Share it with friends instead.',
  already_referred: 'You were already invited with another code.',
  referral_off: 'Invites are switched off right now.',
  min_fare: null, // the server's note carries the minimum amount
  not_for_interstate: 'That code can’t be used on interstate delivery.',
  fare_covered: 'Your credit already covers this fare.',
  no_phone: 'Your account has no phone number.',
  not_available: 'Codes and coupons can’t be used in the app yet.',
  coupon_not_found: 'That coupon isn’t in your wallet.',
  coupon_expired: 'That coupon has expired.',
  coupon_used: 'That coupon has already been used.',
  order_not_found: 'We couldn’t find that order.',
  too_late: 'A rider has already taken this order, so a discount can’t be added now.',
  already_discounted: 'This order already has a discount.',
  agent_order: 'This order was placed by a node agent. Ask them to add the discount.',
  demo_order: 'Discounts don’t apply to demo orders.',
  no_session: 'Sign in again and try once more.',
};

/** Customer-facing text for a hint, falling back to the server's note/message. */
export function rewardHintText(hint, fallback) {
  return (hint && HINT_TEXT[hint]) || fallback || 'That code can’t be used.';
}

/** my_referral(): the customer's code (made on first call) and switches. Null on failure. */
export async function fetchMyReferral() {
  const { data, error } = await supabase.rpc('my_referral');
  if (error) {
    console.warn('[rewards] my_referral failed:', error.message);
    return null;
  }
  return one(data) ?? null;
}

/** my_referrals(): friends invited, newest first as the server returns them. */
export async function fetchMyReferrals() {
  const { data, error } = await supabase.rpc('my_referrals');
  if (error) {
    console.warn('[rewards] my_referrals failed:', error.message);
    return [];
  }
  return data ?? [];
}

/** my_coupons(): usable ones first. */
export async function fetchMyCoupons() {
  const { data, error } = await supabase.rpc('my_coupons');
  if (error) {
    console.warn('[rewards] my_coupons failed:', error.message);
    return [];
  }
  return data ?? [];
}

/**
 * A friend's code typed at sign-up. Safe to repeat with the same code.
 * @returns {Promise<{ ok: boolean, friendKobo?: number, error?: string }>}
 */
export async function setReferralCode(code) {
  const { data, error } = await supabase.rpc('customer_set_referral_code', { p_code: code.trim() });
  if (error) return { ok: false, error: rewardHintText(error.hint, error.message) };
  return { ok: true, friendKobo: one(data)?.friend_kobo ?? null };
}

/**
 * customer_discount_preview(). Never raises for a bad code: read promo_hint /
 * coupon_hint on the row. `priceKobo` is the full total INCLUDING the rider
 * extra; `boostKobo` is that extra, which is never discounted.
 * @returns {Promise<{ preview: object|null, error: string|null }>}
 */
export async function fetchDiscountPreview({ priceKobo, boostKobo = 0, code = null, couponId = null, interstate = false }) {
  const { data, error } = await supabase.rpc('customer_discount_preview', {
    p_price_kobo: priceKobo,
    p_boost_kobo: boostKobo,
    p_code: code?.trim() || null,
    p_coupon_id: couponId || null,
    p_use_credit: false,
    p_interstate: interstate,
  });
  if (error) return { preview: null, error: rewardHintText(error.hint, error.message) };
  return { preview: one(data) ?? null, error: null };
}

/**
 * customer_apply_order_discounts() right after the order is placed — always
 * call it (it also applies a friend's code waiting from sign-up). On error
 * nothing was applied and the order stands at the full price.
 * @returns {Promise<{ order: object|null, error: string|null, hint: string|null }>}
 */
export async function applyOrderDiscounts(orderId, { code = null, couponId = null } = {}) {
  const { data, error } = await supabase.rpc('customer_apply_order_discounts', {
    p_order_id: orderId,
    p_code: code?.trim() || null,
    p_coupon_id: couponId || null,
    p_use_credit: false,
  });
  if (error) {
    return { order: null, error: rewardHintText(error.hint, error.message), hint: error.hint ?? null };
  }
  return { order: one(data) ?? null, error: null, hint: null };
}

/**
 * Cash the customer pays for an order: amount_to_collect_kobo (price minus
 * credit, code and coupon) on an unpaid cash order, else the price.
 */
export function cashToPayKobo(order) {
  if (order?.amount_to_collect_kobo == null) return order?.price_kobo ?? null;
  if (order.payment_method !== 'cash' || order.customer_paid_at) return order?.price_kobo ?? null;
  return order.amount_to_collect_kobo;
}

/** Total discount on an order (credit + code + coupon); 0 when none. */
export function orderDiscountKobo(order) {
  return (
    (Number(order?.credit_applied_kobo) || 0) +
    (Number(order?.promo_discount_kobo) || 0) +
    (Number(order?.coupon_discount_kobo) || 0)
  );
}

const PLAY_PACKAGE = 'ng.nodelink.client';

/** Share-sheet text for the customer's invite code (no landing page, per the portal). */
export function inviteShareMessage(code, friendKobo) {
  const amount = friendKobo ? `₦${Math.round(friendKobo / 100).toLocaleString('en-NG')}` : '₦500';
  return (
    `Use my code ${code} on your first NodeLink delivery and get ${amount} off. ` +
    'https://play.google.com/store/apps/details?id=' + PLAY_PACKAGE
  );
}
