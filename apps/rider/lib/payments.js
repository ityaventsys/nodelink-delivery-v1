import { supabase } from './supabaseClient';
import { createSupportTicket } from './tickets';
import { session } from './session';

/**
 * Formats a kobo value into Nigerian Naira string.
 * Rounds UP to the nearest 100 Naira for clean, professional presentation
 * (e.g. 1,920 becomes 2,000; 1,010 becomes 1,100; 1,500 stays 1,500).
 *
 * @param {number|null|undefined} kobo
 * @returns {string}
 */
export function formatKobo(kobo) {
  if (kobo == null || !Number.isFinite(Number(kobo))) return '₦ —';
  const rawNaira = Number(kobo) / 100;
  // Round up to the nearest 100 Naira
  const roundedNaira = Math.ceil(rawNaira / 100) * 100;
  return '₦' + roundedNaira.toLocaleString('en-NG');
}

/**
 * Formats a date string into readable Nigerian date/time.
 * @param {string|null|undefined} isoString
 * @returns {string}
 */
export function formatTripDate(isoString) {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-NG', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function formatTripTime(isoString) {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('en-NG', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Fetches all orders ever assigned to the currently authenticated rider.
 * Server identifies the rider via auth session (auth.uid()).
 *
 * @returns {Promise<Array<{
 *   order_id: string,
 *   dropoff_label: string,
 *   order_status: string,
 *   price_kobo: number,
 *   rider_earning_kobo: number | null,
 *   payment_status: 'unpaid' | 'paid',
 *   paid_at: string | null,
 *   confirmed_by_rider_at: string | null,
 *   created_at: string
 * }>>}
 */
export async function fetchTripHistory() {
  const { data, error } = await supabase.rpc('my_trip_history');

  if (error) {
    const msg = (error.message || '').toLowerCase();
    // When no JWT or active session is bound, return an empty array
    if (
      msg.includes('no authenticated rider session') ||
      msg.includes('jwt') ||
      msg.includes('not found') ||
      error.code === 'PGRST116' ||
      error.code === '42501'
    ) {
      return [];
    }
    throw new Error(error.message || 'Could not fetch your trip history.');
  }

  return Array.isArray(data) ? data : [];
}

/**
 * Rider confirms receipt of payout for an order.
 * @param {string} orderId
 * @returns {Promise<{ ok: boolean }>}
 */
export async function confirmOrderPayment(orderId) {
  if (!orderId) throw new Error('Order ID is required.');

  const { data, error } = await supabase.rpc('confirm_order_payment_received', {
    p_order_id: orderId,
  });

  if (error) {
    throw new Error(error.message || 'Could not confirm payment receipt.');
  }

  return data;
}

/**
 * Rider reports payment delay for an order.
 * Creates an urgent support ticket.
 *
 * @param {string} orderId
 * @param {string} reason
 * @returns {Promise<{ ok: boolean, ticket_id: string }>}
 */
export async function reportPaymentDelay(orderId, reason) {
  if (!orderId) throw new Error('Order ID is required.');
  if (!reason || !reason.trim()) throw new Error('A reason for the payment delay report is required.');

  const { data, error } = await supabase.rpc('report_payment_delay', {
    p_order_id: orderId,
    p_delay_reason: reason.trim(),
  });

  if (error) {
    // Fallback directly to creating a support ticket in public.support_tickets
    try {
      const sess = await session.get().catch(() => null);

      const ticket = await createSupportTicket({
        riderId: sess?.riderId,
        riderName: sess?.name,
        riderPhone: sess?.phone,
        orderId: orderId,
        category: 'payment_delay',
        subject: `Payment delay for order #${orderId.slice(0, 8)}`,
        description: reason.trim(),
        priority: 'urgent',
      });

      return { ok: true, ticket_id: ticket?.id };
    } catch (fallbackErr) {
      throw new Error(fallbackErr.message || error.message || 'Could not submit payment delay report.');
    }
  }

  return data;
}
