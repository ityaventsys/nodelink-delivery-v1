import { supabase } from './supabaseClient';

/**
 * Who to call for help (portal 0115), in the order to show them: the pickup
 * node agent of `orderId` when the rider holds it and the node has a number,
 * then NodeLink's support lines. Rows are `{ kind, label, phone, sort_order }`
 * with `kind` 'node_agent' or 'platform'; `phone` goes into `tel:` as is.
 * Resolves to [] on failure.
 */
export async function fetchSupportContacts(orderId = null) {
  try {
    const { data, error } = await supabase.rpc('support_contacts', { p_order_id: orderId });
    if (error || !Array.isArray(data)) return [];
    return data.filter((row) => row?.phone);
  } catch (_) {
    return [];
  }
}
