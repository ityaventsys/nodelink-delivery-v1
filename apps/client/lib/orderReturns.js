import { supabase } from './supabaseClient';

// Order returns (portal migrations 0094 / 0095).
//
// When a rider can't hand a package over they bring it back. The order stays
// `in_transit` and `orders.return_status` tracks the return:
//   in_progress — the rider is on the way back to the pickup point
//   rejected    — the sender refused the package; support is handling it
// Once the sender (or staff for them) acknowledges it, the order closes as
// `returned` and `orders.return_settlement` says how it was paid for:
//   cash_trip — the sender paid the rider the order price in cash
//   prepaid   — the order was already paid to NodeLink (card / POS, 0096);
//               nothing was collected at the handover
//   none      — a rejected return; no money moved (the rider may file a claim)
//   rider_cancelled — the rider cancelled the trip himself (0113); the sender
//               pays nothing and a card payment is refunded

export const RETURN_REASON_LABELS = {
  receiver_not_found: 'The receiver was not at the address',
  receiver_unreachable: 'The receiver could not be reached',
  wrong_address: 'The address was wrong or incomplete',
  receiver_refused: 'The receiver refused the package',
  receiver_refused_to_pay: 'The receiver refused to pay',
  other: 'Other',
};

/** "The receiver could not be reached — phone switched off" */
export function returnReasonText(ret) {
  if (!ret) return null;
  // A trip the rider cancelled carries only his own words.
  if (ret.reason_code === 'rider_cancelled') return ret.reason_note || null;
  const label = RETURN_REASON_LABELS[ret.reason_code];
  if (ret.reason_code === 'other') return ret.reason_note || label;
  return ret.reason_note ? `${label} — ${ret.reason_note}` : label;
}

/**
 * The rider cancelled the trip by his own choice (portal 0113): the sender
 * pays nothing. `ret` is the order's latest return, when it has loaded.
 */
export function isTripCancelled(order, ret) {
  return (
    ret?.reason_code === 'rider_cancelled' ||
    order?.return_settlement === 'rider_cancelled' ||
    /^trip cancelled by the rider/i.test(order?.status_reason || '')
  );
}

/** The latest return on an order (the rider's reason, the sender's rejection). */
export async function fetchLatestReturn(orderId) {
  const { data, error } = await supabase
    .from('order_returns')
    .select('status, reason_code, reason_note, initiated_at, rejection_reason, acknowledged_at')
    .eq('order_id', orderId)
    .order('initiated_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  return error ? null : data;
}

/**
 * The rider's payment claim on a rejected return, if there is one. A `won`
 * claim with `paid_at` null means the customer owes NodeLink `amount_kobo`.
 */
export async function fetchReturnClaim(orderId) {
  const { data, error } = await supabase
    .from('order_return_claims')
    .select('status, amount_kobo, decision_note, decided_at, paid_at')
    .eq('order_id', orderId)
    .maybeSingle();
  return error ? null : data;
}

function result(error, fallback) {
  if (!error) return { ok: true, error: null };
  if (error.hint === 'reason_required') return { ok: false, error: 'Say why you are rejecting the package.' };
  if (error.hint === 'return_not_open') return { ok: false, error: 'This return is no longer waiting for you.' };
  return { ok: false, error: error.message || fallback };
}

/** "I have received it" — closes the order as `returned`. */
export async function acknowledgeReturn(orderId, note = null) {
  const { error } = await supabase.rpc('customer_acknowledge_return', {
    p_order_id: orderId,
    p_note: note?.trim() || null,
  });
  return result(error, 'Could not confirm the return. Try again.');
}

/** The sender refuses the returned package. A reason is required. */
export async function rejectReturn(orderId, reason) {
  const { error } = await supabase.rpc('customer_reject_return', {
    p_order_id: orderId,
    p_reason: (reason || '').trim(),
  });
  return result(error, 'Could not reject the return. Try again.');
}

/** Marks a new order as the re-send of a returned one. Best-effort. */
export async function linkReorder(newOrderId, returnedOrderId) {
  const { error } = await supabase.rpc('customer_link_reorder', {
    p_new_order_id: newOrderId,
    p_returned_order_id: returnedOrderId,
  });
  if (error) console.warn('[orderReturns] customer_link_reorder failed (non-fatal):', error.message);
  return !error;
}
