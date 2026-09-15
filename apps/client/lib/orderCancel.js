import { supabase } from './supabaseClient';

// Customer-initiated order cancellation (portal migration 0050, live —
// see supabase/PORTAL_REQUEST_order_lifecycle_and_gps_tracking.md).
// `customer_cancel_order` only succeeds while the order is `created` or
// `assigned` — once a rider has picked up, it rejects and tells the
// customer to contact support instead. track-order.js also gates the
// button on status client-side, but the RPC is the real enforcement.
export const CANCELLABLE_ORDER_STATUSES = ['created', 'assigned'];

/**
 * @returns {Promise<{ ok: boolean, error: string|null }>}
 */
export async function cancelOrder(orderId) {
  const { error } = await supabase.rpc('customer_cancel_order', { p_order_id: orderId });
  if (error) {
    return { ok: false, error: friendlyError(error) };
  }
  return { ok: true, error: null };
}

function friendlyError(error) {
  const msg = error?.message ?? '';
  if (/too late to cancel/i.test(msg)) {
    return 'Your rider has already picked up the package — contact support to cancel.';
  }
  return msg || 'Could not cancel this order. Try again.';
}
