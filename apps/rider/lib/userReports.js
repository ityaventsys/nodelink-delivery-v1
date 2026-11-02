import { reportErrorMessage } from '@nodelink/shared';
import { supabase } from './supabaseClient';
import { ensureRiderSession } from './authSession';

// Report the customer on an order — the sender, on an agent-made walk-in
// order (portal 0118). A second report on an order whose report is still
// open joins the same ticket; that is still a success.

/**
 * `report_order_participant` as the rider. Throws an Error with a message
 * fit to show.
 * @returns {Promise<{ report_id, ticket_id, reference, added_to_existing }>}
 */
export async function reportCustomer(orderId, { reason, note, chatMessageId } = {}) {
  await ensureRiderSession().catch(() => {});
  const trimmed = (note || '').trim();
  const { data, error } = await supabase.rpc('report_order_participant', {
    p_order_id: orderId,
    p_as: 'rider',
    p_reason: reason,
    p_note: trimmed || null,
    p_chat_message_id: chatMessageId ?? null,
  });
  if (error) {
    const err = new Error(reportErrorMessage(error.hint));
    err.hint = error.hint || null;
    throw err;
  }
  return Array.isArray(data) ? data[0] : data;
}
