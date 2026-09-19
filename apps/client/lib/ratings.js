import { supabase } from './supabaseClient';

// Rider ratings (portal migration 0065). Spec: the portal repo's
// supabase/docs/2026-09-19_rider_rating_spec_for_mobile.md. Same `{ data, error }`
// convention as lib/calls.js — errors are friendly strings, never raw
// Postgres text.

export const MAX_COMMENT_LENGTH = 500;

const one = (data) => (Array.isArray(data) ? data[0] : data);

/**
 * `customer_order_rating_state` — exactly one row for the order's owner:
 * `can_rate`, `reason` (not_delivered | no_rider | window_closed |
 * already_rated), `rated`, `stars`, `comment`, `rated_at`, `rate_until`,
 * `rider_id`, `rider_name`, `rider_rating`, `rider_rating_count`.
 */
export async function fetchRatingState(orderId) {
  if (!orderId) return { data: null, error: 'No order.' };
  const res = await supabase.rpc('customer_order_rating_state', { p_order_id: orderId });
  if (res.error) return { data: null, error: 'Could not load rating details.' };
  return { data: one(res.data) ?? null, error: null };
}

// `message` substrings from the spec's error table → what the customer sees.
// `code` lets the screen refresh state on the two "can't rate anymore" cases.
function mapRateError(message = '') {
  if (message.includes('already rated'))
    return { code: 'already_rated', error: "You've already rated this delivery." };
  if (message.includes('window for this delivery has closed'))
    return { code: 'window_closed', error: 'The time to rate this delivery has passed.' };
  if (message.includes('once it has been delivered'))
    return { code: 'not_delivered', error: 'You can rate once the delivery is complete.' };
  return { code: 'error', error: 'Could not send your rating. Please try again.' };
}

/** `customer_rate_order` — one rating per order, no edit/delete. */
export async function rateOrder(orderId, stars, comment) {
  const trimmed = (comment || '').trim();
  const res = await supabase.rpc('customer_rate_order', {
    p_order_id: orderId,
    p_stars: stars,
    p_comment: trimmed ? trimmed : null,
  });
  if (res.error) return { data: null, ...mapRateError(res.error.message) };
  return { data: one(res.data) ?? null, code: null, error: null };
}

/** Display form of a rider score: 1 decimal, null when unknown. */
export function formatRiderRating(rating) {
  const n = Number(rating);
  return rating == null || !Number.isFinite(n) ? null : n.toFixed(1);
}
