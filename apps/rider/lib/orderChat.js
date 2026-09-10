import { supabase } from './supabaseClient';
import { session } from './session';

/**
 * Gets or creates the 1:1 chat thread for an active order between customer and rider.
 */
export async function getOrderChatThread({ orderId, customerId, riderId }) {
  try {
    let currentRiderId = riderId;
    if (!currentRiderId) {
      const sess = await session.get();
      currentRiderId = sess?.riderId;
    }

    const { data, error } = await supabase.functions.invoke('rider-auth', {
      body: {
        action: 'get_or_create_order_thread',
        order_id: orderId,
        customer_id: customerId,
        rider_id: currentRiderId,
      },
    });

    if (error || !data?.ok) {
      throw new Error(data?.error || error?.message || 'Could not load chat thread');
    }

    return data.thread;
  } catch (err) {
    console.warn('[orderChat] getOrderChatThread failed:', err.message);
    throw err;
  }
}

/**
 * Fetches all messages for the given thread in chronological order.
 */
export async function fetchChatMessages(threadId) {
  if (!threadId) return [];
  try {
    const { data, error } = await supabase.functions.invoke('rider-auth', {
      body: {
        action: 'get_chat_messages',
        thread_id: threadId,
      },
    });

    if (error || !data?.ok) {
      throw new Error(data?.error || error?.message || 'Could not fetch messages');
    }

    return data.messages || [];
  } catch (err) {
    console.warn('[orderChat] fetchChatMessages error:', err.message);
    return [];
  }
}

/**
 * Sends a message in the thread from the rider.
 */
export async function sendChatMessage({ threadId, riderId, text, kind = 'text' }) {
  if (!threadId || !text?.trim()) return null;

  try {
    let currentRiderId = riderId;
    if (!currentRiderId) {
      const sess = await session.get();
      currentRiderId = sess?.riderId;
    }

    const { data, error } = await supabase.functions.invoke('rider-auth', {
      body: {
        action: 'send_chat_message',
        thread_id: threadId,
        rider_id: currentRiderId,
        body: text.trim(),
        kind,
      },
    });

    if (error || !data?.ok) {
      throw new Error(data?.error || error?.message || 'Failed to send message');
    }

    return data.message;
  } catch (err) {
    console.warn('[orderChat] sendChatMessage error:', err.message);
    throw err;
  }
}

/**
 * Marks unread customer messages in the thread as read.
 */
export async function markChatRead(threadId) {
  if (!threadId) return;
  try {
    const sess = await session.get();
    await supabase.functions.invoke('rider-auth', {
      body: {
        action: 'mark_chat_read',
        thread_id: threadId,
        rider_id: sess?.riderId,
      },
    });
  } catch (err) {
    console.warn('[orderChat] markChatRead error:', err.message);
  }
}

/**
 * Retrieves the count of unread customer messages for an order.
 */
export async function getUnreadChatCount({ orderId, threadId }) {
  try {
    const { data, error } = await supabase.functions.invoke('rider-auth', {
      body: {
        action: 'get_unread_chat_count',
        order_id: orderId,
        thread_id: threadId,
      },
    });

    if (error || !data?.ok) {
      return 0;
    }

    return data.count || 0;
  } catch {
    return 0;
  }
}

/**
 * Subscribes to Realtime Postgres changes on chat_messages for the specific thread.
 */
export function subscribeToOrderChat({ threadId, onNewMessage, onMessageUpdate }) {
  if (!threadId) return { unsubscribe: () => {} };

  const channel = supabase
    .channel('order-chat-' + threadId)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'chat_messages',
        filter: 'thread_id=eq.' + threadId,
      },
      (payload) => {
        if (payload?.new && onNewMessage) {
          onNewMessage(payload.new);
        }
      }
    )
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'chat_messages',
        filter: 'thread_id=eq.' + threadId,
      },
      (payload) => {
        if (payload?.new && onMessageUpdate) {
          onMessageUpdate(payload.new);
        }
      }
    )
    .subscribe();

  return {
    unsubscribe: () => {
      supabase.removeChannel(channel);
    },
  };
}
