import { supabase } from './supabaseClient';
import { ensureRiderSession } from './authSession';

// Cash shortfall reports (portal 0108).
//
// For a cash order the rider has already handed over without being paid in
// full. (A rider who still has the parcel returns it instead, with the
// `receiver_refused_to_pay` reason.) One report per order, within 24 hours of
// delivery; an admin decides it:
//   pending  — NodeLink's commission on the unpaid part is off the rider's
//              cash debt while it is reviewed
//   upheld   — the sender owes NodeLink; the rider's share of the unpaid part
//              is credited against their cash debt
//   rejected — the held commission goes back on the debt

export const SHORTFALL_WINDOW_MS = 24 * 60 * 60 * 1000;
export const SHORTFALL_NOTE_MIN_CHARS = 10;

const SHORTFALL_COLUMNS =
  'order_id, status, expected_kobo, received_kobo, shortfall_kobo, held_commission_kobo, ' +
  'amount_kobo, rider_amount_kobo, decision_note, decided_at, reported_at, note';

const HINT_MESSAGES = {
  note_too_short: `Explain what happened in at least ${SHORTFALL_NOTE_MIN_CHARS} characters.`,
  not_delivered: 'This order is not delivered. If you still have the parcel, return it to the sender instead.',
  not_cash_order: 'This order was not paid to you in cash.',
  sender_paid: 'You recorded that the sender paid you for this order, so a shortfall cannot be reported.',
  amount_invalid: 'Enter the amount you received in whole naira. It must be less than the amount to collect.',
  report_window_closed: 'A shortfall can only be reported within 24 hours of delivery.',
  report_exists: 'You already reported a shortfall for this order.',
  too_many_open_reports: 'You have 2 reports waiting for a decision. Wait for one to be decided first.',
};

function rowOf(data) {
  return Array.isArray(data) ? data[0] : data;
}

/**
 * What the rider had to collect on a delivered order (portal 0159: the price
 * minus the customer's discounts) — the figure a shortfall is measured
 * against. The Trips list comes from RPCs without that column, so it's read
 * here; null when it can't be (then the caller falls back to the price).
 */
export async function fetchAmountToCollect(orderId) {
  if (!orderId) return null;
  try {
    const { data } = await supabase
      .from('orders')
      .select('amount_to_collect_kobo')
      .eq('id', orderId)
      .maybeSingle();
    return data?.amount_to_collect_kobo != null ? Number(data.amount_to_collect_kobo) : null;
  } catch (_) {
    return null;
  }
}

/**
 * Reports that the rider was paid less than the price of a delivered cash order.
 * @param {string} orderId
 * @param {number} receivedKobo what the rider actually got: whole naira, less than the price
 * @param {string} note at least 10 characters
 * @returns {Promise<object>} the new `order_cash_shortfalls` row
 */
export async function reportCashShortfall(orderId, receivedKobo, note) {
  await ensureRiderSession().catch(() => {});
  const { data, error } = await supabase.rpc('rider_report_cash_shortfall', {
    p_order_id: orderId,
    p_received_kobo: receivedKobo,
    p_note: (note || '').trim(),
  });
  if (error) {
    const raw = (error.message || '').replace(/^[a-z_]+:\s*/i, '');
    const err = new Error(HINT_MESSAGES[error.hint] || raw || 'Could not send the report.');
    err.hint = error.hint || null;
    throw err;
  }
  return rowOf(data);
}

/**
 * The rider's reports for these orders, keyed by order id. Best-effort: an
 * empty object on failure.
 * @returns {Promise<Record<string, object>>}
 */
export async function fetchCashShortfalls(orderIds) {
  const ids = (orderIds || []).filter(Boolean);
  if (ids.length === 0) return {};
  try {
    const { data, error } = await supabase
      .from('order_cash_shortfalls')
      .select(SHORTFALL_COLUMNS)
      .in('order_id', ids);
    if (error || !Array.isArray(data)) return {};
    return Object.fromEntries(data.map((row) => [row.order_id, row]));
  } catch (_) {
    return {};
  }
}
