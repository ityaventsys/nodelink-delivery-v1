import { supabase } from './supabaseClient';

// Customer-initiated receiver-phone edit (portal migration 0054,
// customer_update_receiver_phone — see
// supabase/PORTAL_REQUEST_customer_update_receiver_phone.md). Blocked once
// the order is delivered/failed/cancelled, same gating shape as
// generate_delivery_pin. Server-side no-op if the number matches what's
// already on file (no PIN reissue, no rider push) — nothing extra needed
// here for that case, it's just a normal successful call.
export async function updateReceiverPhone(orderId, phone) {
  const { error } = await supabase.rpc('customer_update_receiver_phone', {
    p_order_id: orderId,
    p_receiver_phone: phone,
  });
  if (error) {
    return { ok: false, error: friendlyError(error) };
  }
  return { ok: true, error: null };
}

function friendlyError(error) {
  const msg = error?.message ?? '';
  if (/no longer eligible for changes/i.test(msg)) {
    return 'This order can no longer be changed.';
  }
  if (/receiver phone is required/i.test(msg)) {
    return 'Enter a phone number.';
  }
  return msg || 'Could not update the receiver phone. Try again.';
}
