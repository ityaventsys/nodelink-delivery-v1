import { reportErrorMessage } from '@nodelink/shared';
import { supabase } from './supabaseClient';

// Report the rider on an order (portal 0118). Same `{ data, error }`
// convention as lib/ratings.js — errors are friendly strings.

/**
 * `report_order_participant` as the customer. A second report on an order
 * whose report is still open joins the same ticket — still a success.
 * @returns {Promise<{ data: { report_id, ticket_id, reference, added_to_existing } | null, error: string | null }>}
 */
export async function reportRider(orderId, { reason, note, chatMessageId } = {}) {
  const trimmed = (note || '').trim();
  const { data, error } = await supabase.rpc('report_order_participant', {
    p_order_id: orderId,
    p_as: 'customer',
    p_reason: reason,
    p_note: trimmed || null,
    p_chat_message_id: chatMessageId ?? null,
  });
  if (error) return { data: null, error: reportErrorMessage(error.hint) };
  return { data: (Array.isArray(data) ? data[0] : data) ?? null, error: null };
}
