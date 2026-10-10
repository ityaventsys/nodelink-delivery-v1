import { supabase } from './supabaseClient';

// Cash shortfall reports (portal 0108).
//
// On a cash order the rider can report, within 24 hours of delivery, that
// they were paid less than the price. An admin decides it:
//   pending  — NodeLink is reviewing the rider's report
//   upheld   — the sender owes NodeLink `amount_kobo` (which may be less than
//              the rider reported); `paid_at` is set once staff record the
//              payment. It is paid outside the app.
//   rejected — nothing is owed
// One row per order, readable by the customer whose order it is.

/** The shortfall report on an order, or null. */
export async function fetchCashShortfall(orderId) {
  const { data, error } = await supabase
    .from('order_cash_shortfalls')
    .select('status, expected_kobo, shortfall_kobo, amount_kobo, decision_note, decided_at, paid_at, reported_at')
    .eq('order_id', orderId)
    .maybeSingle();
  return error ? null : data;
}
