import { supabase } from './supabaseClient';

export const TICKET_CATEGORIES = [
  { key: 'payment_delay', label: 'Payment Delay' },
  { key: 'delay', label: 'Delivery Delay' },
  { key: 'damaged_package', label: 'Damaged Package' },
  { key: 'missing_package', label: 'Missing Package' },
  { key: 'account_security', label: 'Account & Security' },
  { key: 'rider_at_large', label: 'Emergency / Safety' },
  { key: 'other', label: 'Other Inquiries' },
];

/**
 * Creates a new support ticket in public.support_tickets.
 *
 * @param {Object} params
 * @param {string} params.riderId
 * @param {string} params.riderName
 * @param {string} params.riderPhone
 * @param {string} [params.nodeId]
 * @param {string} [params.orderId]
 * @param {string} params.category
 * @param {string} params.subject
 * @param {string} params.description
 * @param {'low'|'normal'|'high'|'urgent'} [params.priority='normal']
 * @returns {Promise<Object>}
 */
export async function createSupportTicket({
  riderId,
  riderName,
  riderPhone,
  nodeId,
  orderId,
  category,
  subject,
  description,
  priority = 'normal',
}) {
  if (!subject || !subject.trim()) throw new Error('Ticket subject is required.');
  if (!category) throw new Error('Ticket category is required.');

  // 1. Insert into support_tickets
  const { data: ticket, error: ticketError } = await supabase
    .from('support_tickets')
    .insert({
      raised_by_type: 'rider',
      rider_id: riderId || null,
      raised_by_name: riderName || 'Rider',
      raised_by_phone: riderPhone || null,
      reported_by_node_id: nodeId || null,
      order_id: orderId || null,
      category: category,
      subject: subject.trim(),
      description: description?.trim() || null,
      status: 'open',
      priority: priority,
    })
    .select()
    .single();

  if (ticketError) {
    throw new Error(ticketError.message || 'Could not create support ticket.');
  }

  // 2. If description was provided, insert the initial message into ticket_messages
  if (description && description.trim() && ticket?.id) {
    try {
      await supabase.from('ticket_messages').insert({
        ticket_id: ticket.id,
        sender_type: 'rider',
        message: description.trim(),
      });
    } catch (err) {
      console.warn('Could not insert initial ticket message:', err?.message);
    }
  }

  return ticket;
}

/**
 * Fetches all support tickets raised by or associated with a rider.
 *
 * @param {string} riderId
 * @returns {Promise<Array>}
 */
export async function fetchRiderTickets(riderId) {
  if (!riderId) return [];

  const { data, error } = await supabase
    .from('support_tickets')
    .select('*')
    .eq('rider_id', riderId)
    .order('created_at', { ascending: false });

  if (error) {
    console.warn('Error loading support tickets:', error.message);
    return [];
  }

  return data || [];
}

/**
 * Fetches conversation messages for a support ticket.
 *
 * @param {string} ticketId
 * @returns {Promise<Array>}
 */
export async function fetchTicketMessages(ticketId) {
  if (!ticketId) return [];

  const { data, error } = await supabase
    .from('ticket_messages')
    .select('*')
    .eq('ticket_id', ticketId)
    .order('created_at', { ascending: true });

  if (error) {
    console.warn('Error loading ticket messages:', error.message);
    return [];
  }

  return data || [];
}

/**
 * Sends a message from the rider on an existing support ticket.
 *
 * @param {string} ticketId
 * @param {string} messageText
 * @returns {Promise<Object>}
 */
export async function sendTicketMessage(ticketId, messageText) {
  if (!ticketId) throw new Error('Ticket ID is required.');
  if (!messageText || !messageText.trim()) throw new Error('Message cannot be empty.');

  const { data, error } = await supabase
    .from('ticket_messages')
    .insert({
      ticket_id: ticketId,
      sender_type: 'rider',
      message: messageText.trim(),
    })
    .select()
    .single();

  if (error) {
    throw new Error(error.message || 'Could not send message.');
  }

  // Touch ticket's updated_at timestamp
  try {
    await supabase
      .from('support_tickets')
      .update({ updated_at: new Date().toISOString() })
      .eq('id', ticketId);
  } catch (_) {}

  return data;
}

/**
 * Subscribes to real-time messages for a ticket.
 *
 * @param {string} ticketId
 * @param {Function} onNewMessage
 * @returns {Function} unsubscribe cleanup
 */
export function subscribeToTicketMessages(ticketId, onNewMessage) {
  if (!ticketId) return () => {};

  const channel = supabase
    .channel(`ticket-messages-${ticketId}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'ticket_messages',
        filter: `ticket_id=eq.${ticketId}`,
      },
      (payload) => {
        if (payload?.new && typeof onNewMessage === 'function') {
          onNewMessage(payload.new);
        }
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}
