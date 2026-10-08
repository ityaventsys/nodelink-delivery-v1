import { supabase } from './supabaseClient';

// Customer-initiated order cancellation — `customer_cancel_order(p_order_id,
// p_reason)`. Rules since portal migration 0094:
//   created, or offered to a rider who hasn't accepted — reason optional
//   a rider has accepted, or picked up                 — reason REQUIRED
//   in_transit                                         — can't cancel; the
//     order is delivered or returned only
// track-order.js gates the button on status client-side, but the RPC is the
// real enforcement.
export const CANCELLABLE_ORDER_STATUSES = ['created', 'assigned', 'picked_up'];

/** Does cancelling this order need a reason? (a rider is already on it) */
export function cancelNeedsReason(order) {
  if (!order?.assigned_rider_id) return false;
  return order.status === 'picked_up' || !!order.accepted_by_rider_at;
}

/**
 * @returns {Promise<{ ok: boolean, error: string|null }>}
 */
export async function cancelOrder(orderId, reason) {
  const { error } = await supabase.rpc('customer_cancel_order', {
    p_order_id: orderId,
    p_reason: reason?.trim() || null,
  });
  if (error) {
    return { ok: false, error: friendlyError(error) };
  }
  return { ok: true, error: null };
}

function friendlyError(error) {
  const msg = error?.message ?? '';
  if (error?.hint === 'reason_required') {
    return 'A rider is already on this order. Say why you are cancelling.';
  }
  if (error?.hint === 'in_transit') {
    return 'Your package is on its way, so the order can no longer be cancelled. It will be delivered or returned to you.';
  }
  if (/can no longer be cancelled|too late to cancel/i.test(msg)) {
    return 'This order can no longer be cancelled.';
  }
  return msg || 'Could not cancel this order. Try again.';
}
