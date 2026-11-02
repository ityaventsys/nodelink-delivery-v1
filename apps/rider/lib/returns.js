import { supabase } from './supabaseClient';
import { ensureRiderSession } from './authSession';
import { isCashOrder } from './payments';

// Order returns and return claims (portal 0094 / 0095).
//
// A picked-up order can't be cancelled or failed any more — the rider starts
// a RETURN instead. The order stays `in_transit` and `orders.return_status`
// tracks it:
//   in_progress — rider is taking the package back to the sender
//   rejected    — sender refused it; the rider hands it to the node agent
// The order closes as `returned` once the sender (or staff) acknowledges it.
//
// A rider may also cancel a started trip by his own choice (portal 0113). It
// runs as a return with `order_returns.reason_code = 'rider_cancelled'`: he is
// charged NodeLink's commission, earns nothing, and it can't be withdrawn or
// claimed for. It closes with `return_settlement = 'rider_cancelled'`.

export const RETURN_REASONS = [
  { code: 'receiver_not_found', label: 'Receiver not at the address' },
  { code: 'receiver_unreachable', label: 'Receiver not answering calls' },
  { code: 'wrong_address', label: 'Wrong or incomplete address' },
  { code: 'receiver_refused', label: 'Receiver refused the package' },
  // Portal 0108. Only for cash the rider has not been paid: the server refuses
  // it on a card or POS order, and while someone is recorded as having paid.
  { code: 'receiver_refused_to_pay', label: 'Receiver refused to pay', cashOnly: true },
  { code: 'other', label: 'Other reason' },
];

/** The reasons that apply to this order. */
export function returnReasonsFor(order) {
  const unpaidCash = isCashOrder(order) && !order?.customer_paid_at;
  return RETURN_REASONS.filter((reason) => !reason.cashOnly || unpaidCash);
}

export function isReturning(order) {
  return order?.return_status === 'in_progress' || order?.return_status === 'rejected';
}

/** A return that is the rider's own trip cancel, also on a closed order row. */
export function isTripCancelled(order) {
  return (
    order?.return_settlement === 'rider_cancelled' ||
    /^trip cancelled by the rider/i.test(order?.status_reason || '')
  );
}

const HINT_MESSAGES = {
  reason_code_invalid: 'Choose a reason for the return.',
  note_required: 'Explain why the order is being returned.',
  return_exists: 'A return is already under way for this order.',
  not_cash_order: 'This order is not paid to you in cash, so that reason does not apply.',
  cash_already_confirmed:
    'You recorded that you were paid for this order. Clear that on the order first, then start the return.',
  return_not_open: 'This return can no longer be withdrawn.',
  message_too_short: 'Explain your claim in at least 10 characters.',
  no_return: 'This order was not returned.',
  return_not_rejected: 'A claim is only for a return the sender rejected.',
  claim_window_closed: 'The time to file a claim for this return has passed.',
  claim_exists: 'You already filed a claim for this order.',
  commission_consent_required: 'Tick the box to accept the commission charge.',
  reason_required: 'Say why you are cancelling the trip.',
  not_started: 'This trip has not started, so it cannot be cancelled this way.',
  trip_cancelled_by_rider: 'You cancelled this trip, so this is not available.',
};

function toError(error, fallback) {
  const friendly = HINT_MESSAGES[error?.hint];
  const raw = (error?.message || '').replace(/^[a-z_]+:\s*/i, '');
  const err = new Error(friendly || raw || fallback);
  err.hint = error?.hint || null;
  return err;
}

function rowOf(data) {
  return Array.isArray(data) ? data[0] : data;
}

/**
 * Starts a return. Allowed while the order is `picked_up` or `in_transit`.
 * Resolves to the order row (`status: 'in_transit'`, `return_status: 'in_progress'`).
 */
export async function initiateReturn(orderId, { reasonCode, note, coords } = {}) {
  await ensureRiderSession().catch(() => {});
  const { data, error } = await supabase.rpc('rider_initiate_return', {
    p_order_id: orderId,
    p_reason_code: reasonCode,
    p_note: note?.trim() || null,
    p_lat: coords?.latitude ?? null,
    p_lng: coords?.longitude ?? null,
  });
  if (error) throw toError(error, 'Could not start the return.');
  return rowOf(data);
}

/** The receiver turned up: back to a normal `in_transit` delivery. */
export async function withdrawReturn(orderId) {
  await ensureRiderSession().catch(() => {});
  const { data, error } = await supabase.rpc('rider_withdraw_return', { p_order_id: orderId });
  if (error) throw toError(error, 'Could not resume the delivery.');
  return rowOf(data);
}

/**
 * What cancelling a started trip will cost. Resolves to the preview row:
 * `allowed`, `blocked_reason`, `commission_kobo`, `refund_sender_kobo`,
 * `cash_debt_after_kobo`, `cash_debt_limit_kobo`, `will_suspend`.
 */
export async function previewTripCancel(orderId) {
  await ensureRiderSession().catch(() => {});
  const { data, error } = await supabase.rpc('rider_cancel_trip_preview', { p_order_id: orderId });
  if (error) throw toError(error, 'Could not load the cancellation charge.');
  return rowOf(data) || null;
}

/**
 * Cancels a started trip. The rider is charged the commission at once.
 * Resolves to the order row (`status: 'in_transit'`, `return_status: 'in_progress'`).
 */
export async function cancelTrip(orderId, { reason, coords } = {}) {
  await ensureRiderSession().catch(() => {});
  const { data, error } = await supabase.rpc('rider_cancel_trip', {
    p_order_id: orderId,
    p_reason: (reason || '').trim(),
    p_accept_commission: true,
    p_lat: coords?.latitude ?? null,
    p_lng: coords?.longitude ?? null,
  });
  if (error) throw toError(error, 'Could not cancel the trip.');
  return rowOf(data);
}

/** How a closed order ended, for the "return complete" notice. */
export async function fetchReturnOutcome(orderId) {
  try {
    const { data } = await supabase
      .from('orders')
      .select('id, status, return_status, return_settlement, price_kobo, amount_to_collect_kobo, payment_method, customer_paid_at, status_reason, reference')
      .eq('id', orderId)
      .maybeSingle();
    return data || null;
  } catch (_) {
    return null;
  }
}

/**
 * The latest return on an order that wasn't withdrawn, with the rider's
 * claim if one was filed. Either can be null.
 */
export async function fetchReturnAndClaim(orderId) {
  const [ret, claim] = await Promise.all([
    supabase
      .from('order_returns')
      .select('id, status, reason_code, reason_note, initiated_at, rejected_at, rejection_reason, acknowledged_at')
      .eq('order_id', orderId)
      .neq('status', 'withdrawn')
      .order('initiated_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('order_return_claims')
      .select('id, status, message, filed_at, amount_kobo, rider_amount_kobo, decision_note, decided_at')
      .eq('order_id', orderId)
      .maybeSingle(),
  ]);
  return { ret: ret.data || null, claim: claim.data || null };
}

/** File a claim for payment on a return the sender rejected (10–2000 characters). */
export async function fileReturnClaim(orderId, message) {
  await ensureRiderSession().catch(() => {});
  const { data, error } = await supabase.rpc('rider_file_return_claim', {
    p_order_id: orderId,
    p_message: (message || '').trim(),
  });
  if (error) throw toError(error, 'Could not file the claim.');
  return rowOf(data);
}
