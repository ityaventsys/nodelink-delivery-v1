import { useEffect, useState } from 'react';
import { supabase } from './supabaseClient';
import { ensureRiderSession } from './authSession';

// Who handed the rider the cash for a cash order: 'sender' (often at pickup,
// before the trip) or 'receiver' (at the door). Delivery can't be confirmed
// until the rider has said one of them paid.
//
// The record lives on the order (portal 0108): `orders.cash_received_from` and
// `cash_received_at`, written through rider_mark_cash_received /
// rider_unmark_cash_received. The sender is told when the rider says they paid,
// and the server can refuse to complete a cash delivery with nobody recorded.
// It can be changed from acceptance until delivery, then it is frozen.

const HINT_MESSAGES = {
  paid_by_invalid: 'Choose who paid you.',
  order_not_active: 'This order can no longer be changed.',
  not_cash_order: 'This order is not paid to you in cash.',
};

// What this session last saved, or is saving, by order id. It answers ahead of
// the order row the screen is holding, which only catches up on its next read.
let entries = {}; // { [orderId]: { paidBy, saving?, error? } }
const listeners = new Set();

function setEntry(orderId, entry) {
  entries = { ...entries, [orderId]: entry };
  listeners.forEach((fn) => fn());
}

function rowOf(data) {
  return Array.isArray(data) ? data[0] : data;
}

function paidByOf(order) {
  const entry = order?.id ? entries[order.id] : null;
  return (entry ? entry.paidBy : order?.cash_received_from) || null;
}

/** Forgets what this session believes, e.g. after the server said nobody is recorded. */
export function clearCashReceived(orderId) {
  if (orderId) setEntry(orderId, { paidBy: null });
}

/**
 * Records who paid, or clears the record when `paidBy` is null. Never throws:
 * a failure puts the previous answer back and leaves a message for the screen.
 * @param {'sender'|'receiver'|null} paidBy
 */
async function saveCashReceived(order, paidBy) {
  const orderId = order?.id;
  if (!orderId || entries[orderId]?.saving) return;
  const previous = paidByOf(order);
  setEntry(orderId, { paidBy, saving: true });
  try {
    await ensureRiderSession().catch(() => {});
    const { data, error } = paidBy
      ? await supabase.rpc('rider_mark_cash_received', { p_order_id: orderId, p_paid_by: paidBy })
      : await supabase.rpc('rider_unmark_cash_received', { p_order_id: orderId });
    if (error) throw error;
    const row = rowOf(data);
    setEntry(orderId, { paidBy: row ? row.cash_received_from || null : paidBy });
  } catch (err) {
    setEntry(orderId, {
      paidBy: previous,
      error: HINT_MESSAGES[err?.hint] || 'Could not save that. Check your connection and try again.',
    });
  }
}

/**
 * @returns {{
 *   paidBy: 'sender'|'receiver'|null,
 *   saving: boolean,
 *   error: string|null,
 *   setPaidBy: (paidBy: 'sender'|'receiver'|null) => Promise<void>,
 * }}
 */
export function useCashReceived(order) {
  const [, bump] = useState(0);

  useEffect(() => {
    const onChange = () => bump((n) => n + 1);
    listeners.add(onChange);
    return () => listeners.delete(onChange);
  }, []);

  const entry = order?.id ? entries[order.id] : null;
  return {
    paidBy: paidByOf(order),
    saving: Boolean(entry?.saving),
    error: entry?.error || null,
    setPaidBy: (next) => saveCashReceived(order, next),
  };
}
