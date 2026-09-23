import { supabase } from './supabaseClient';

// Public tracking link for an order (portal migration 0080,
// PORTAL_SPEC_order_tracking_link.md). Works only for the signed-in
// customer's own orders — anything else raises "order not found".
// orders.tracking_token has no column grant, so this RPC is the only way
// to get the URL; the token doesn't change, so callers may cache the result
// per order id.
export async function getOrderTrackingLink(orderId) {
  const { data, error } = await supabase.rpc('order_tracking_link', {
    p_order_id: orderId,
  });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  return row?.url || null;
}
