import { supabase } from './supabaseClient';
import * as FileSystem from 'expo-file-system/legacy';
import { ensureRiderSession } from './authSession';

export const TICKET_CATEGORIES = [
  { key: 'delay', label: 'Delivery Delay / Receiver No-Show' },
  { key: 'payment_delay', label: 'Payment Delay' },
  { key: 'damaged_package', label: 'Damaged Package' },
  { key: 'missing_package', label: 'Missing Package' },
  { key: 'account_security', label: 'Account & Security' },
  { key: 'rider_at_large', label: 'Emergency / Safety' },
  { key: 'other', label: 'Other Inquiries' },
];

const ALLOWED_CATEGORIES = [
  'payment_delay',
  'delay',
  'damaged_package',
  'missing_package',
  'account_security',
  'rider_at_large',
  'other',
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

  // Ensure category matches database check constraint (support_ticket_category_check)
  const safeCategory = ALLOWED_CATEGORIES.includes(category) ? category : 'delay';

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
      category: safeCategory,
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
 * Checks if there is already an active (open or in_progress) support ticket for an order.
 * Prevents riders from accidentally creating duplicate tickets.
 *
 * @param {string} orderId
 * @returns {Promise<Object|null>}
 */
export async function findActiveTicketForOrder(orderId) {
  if (!orderId) return null;
  try {
    const { data, error } = await supabase
      .from('support_tickets')
      .select('*')
      .eq('order_id', orderId)
      .in('status', ['open', 'in_progress'])
      .order('created_at', { ascending: false })
      .limit(1);

    if (error || !data || data.length === 0) return null;
    return data[0];
  } catch (err) {
    console.warn('[tickets] findActiveTicketForOrder error:', err?.message);
    return null;
  }
}

/**
 * Resolves/closes open tickets for an order, optionally filtered by category.
 * When delivery completes or payout is confirmed, this automatically marks relevant
 * open tickets as 'resolved' with a resolution note so the support dashboard
 * and rider thread stay clean and synchronized.
 *
 * @param {string} orderId
 * @param {string[]} [categories] - e.g. ['delay', 'other'] or ['payment_delay']
 * @param {string} [resolutionNote]
 */
export async function resolveTicketsForOrder(orderId, categories = null, resolutionNote = 'Resolved automatically by system upon order milestone completion.') {
  if (!orderId) return;
  try {
    let query = supabase
      .from('support_tickets')
      .update({
        status: 'resolved',
        resolution_notes: resolutionNote,
        resolved_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('order_id', orderId)
      .in('status', ['open', 'in_progress']);

    if (Array.isArray(categories) && categories.length > 0) {
      query = query.in('category', categories);
    }

    const { data, error } = await query.select('id');
    if (error) {
      console.warn('[tickets] resolveTicketsForOrder update error:', error.message);
      return;
    }

    // Insert system message into each resolved ticket so thread explains resolution
    if (Array.isArray(data) && data.length > 0) {
      for (const t of data) {
        try {
          await supabase.from('ticket_messages').insert({
            ticket_id: t.id,
            sender_type: 'agent',
            message: `System: This issue has been resolved automatically (${resolutionNote}). If you still need help, feel free to reply here.`,
          });
        } catch (_) {}
      }
    }
  } catch (err) {
    console.warn('[tickets] resolveTicketsForOrder error:', err?.message);
  }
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
 * Uploads a local file to Supabase Storage via the rider-auth edge function.
 * This bypasses mobile fetch(file://) bugs and avoids RLS 403 errors on private buckets.
 */
async function uploadFileViaEdgeFunction({ bucket, path, uri, contentType }) {
  await ensureRiderSession();

  // Read local file as base64
  const base64 = await FileSystem.readAsStringAsync(uri, {
    encoding: FileSystem.EncodingType.Base64,
  });

  const { data, error } = await supabase.functions.invoke('rider-auth', {
    body: {
      action: 'upload_chat_attachment',
      bucket,
      path,
      base64,
      contentType,
    },
  });

  if (error || !data?.ok) {
    throw new Error(data?.error || error?.message || 'Storage upload failed.');
  }

  return data; // { ok: true, bucket, path, signedUrl }
}

/**
 * Gets a signed URL for a file in private storage buckets via rider-auth.
 */
export async function getStorageSignedUrl(bucket, path) {
  if (!path) return null;
  try {
    const { data } = await supabase.functions.invoke('rider-auth', {
      body: {
        action: 'get_storage_signed_url',
        bucket: bucket || 'chat-files',
        path,
      },
    });
    if (data?.ok && data?.signedUrl) return data.signedUrl;
  } catch (_) {}

  try {
    const { data } = await supabase.storage.from(bucket || 'chat-files').createSignedUrl(path, 3600);
    return data?.signedUrl || null;
  } catch (_) {
    return null;
  }
}

/**
 * Uploads an attachment (Image or PDF) to Supabase Storage and inserts a ticket message.
 *
 * @param {Object} params
 * @param {string} params.ticketId
 * @param {string} params.uri
 * @param {string} params.name
 * @param {string} params.mimeType
 * @param {number} [params.size]
 * @returns {Promise<Object>}
 */
export async function sendTicketAttachment({ ticketId, uri, name, mimeType, size }) {
  if (!ticketId) throw new Error('Ticket ID is required.');
  if (!uri) throw new Error('File URI is required.');

  const ext = (name && name.includes('.')) ? name.split('.').pop() : (uri.split('.').pop() || 'bin');
  const fileName = name || `file_${Date.now()}.${ext}`;
  const path = `tickets/${ticketId}/${Date.now()}_${fileName.replace(/[^a-zA-Z0-9._-]/g, '_')}`;

  const uploadRes = await uploadFileViaEdgeFunction({
    bucket: 'chat-files',
    path,
    uri,
    contentType: mimeType || 'application/octet-stream',
  });

  const payload = JSON.stringify({
    type: 'file',
    bucket: uploadRes.bucket || 'chat-files',
    path: uploadRes.path || path,
    name: fileName,
    mime: mimeType || 'application/octet-stream',
    sizeBytes: size || null,
    signedUrl: uploadRes.signedUrl || null,
  });

  return await sendTicketMessage(ticketId, payload);
}

/**
 * Uploads a recorded voice note to Supabase Storage and inserts a ticket message.
 *
 * @param {Object} params
 * @param {string} params.ticketId
 * @param {string} params.uri
 * @param {number} params.durationMs
 * @param {number} [params.size]
 * @returns {Promise<Object>}
 */
export async function sendTicketVoiceNote({ ticketId, uri, durationMs, size }) {
  if (!ticketId) throw new Error('Ticket ID is required.');
  if (!uri) throw new Error('Audio URI is required.');

  const ext = uri.split('.').pop() || 'm4a';
  const path = `tickets/${ticketId}/voice_${Date.now()}.${ext}`;

  const uploadRes = await uploadFileViaEdgeFunction({
    bucket: 'chat-voice',
    path,
    uri,
    contentType: 'audio/m4a',
  });

  const payload = JSON.stringify({
    type: 'voice',
    bucket: uploadRes.bucket || 'chat-voice',
    path: uploadRes.path || path,
    durationMs: durationMs || 0,
    mime: 'audio/m4a',
    sizeBytes: size || null,
    signedUrl: uploadRes.signedUrl || null,
  });

  return await sendTicketMessage(ticketId, payload);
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

  supabase.auth.getSession().then(({ data: { session } }) => {
    if (session?.access_token) {
      try {
        supabase.realtime.setAuth(session.access_token);
      } catch (_) {}
    }
  });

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
