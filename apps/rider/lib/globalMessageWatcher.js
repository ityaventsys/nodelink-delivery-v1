import { AppState } from 'react-native';
import * as Notifications from 'expo-notifications';
import { supabase } from './supabaseClient';
import { playMessageChime } from './notifications';
import { getState } from './riderState';
import { readState as readSosState } from './sos/storage';

let globalWatcherChannel = null;
let currentAuthUserId = null;
let currentOpenChatThreadId = null;
let currentOpenTicketId = null;
const threadOrderCache = new Map();

/**
 * Tracks the chat thread currently open in foreground on order-chat screen.
 * While viewing this thread, system banner popups are suppressed so the rider
 * is not spammed by notifications while actively reading and replying.
 */
export function setActiveChatThreadId(threadId) {
  currentOpenChatThreadId = threadId || null;
}

/**
 * Tracks the support ticket currently open in foreground on ticket-detail screen.
 */
export function setActiveTicketId(ticketId) {
  currentOpenTicketId = ticketId || null;
}

/**
 * Starts global real-time listeners for incoming customer chat messages and
 * Node Agent support ticket replies across the entire rider app.
 *
 * Posts high-priority notifications (which triggers sound and vibration via
 * the registered notification listener) so the rider is alerted immediately
 * when a customer or support agent sends a message.
 *
 * @param {string} riderId
 * @returns {() => void} cleanup function
 */
export function startGlobalMessageWatcher(riderId) {
  if (!riderId) return () => {};
  stopGlobalMessageWatcher();

  supabase.auth.getSession().then(({ data: { session } }) => {
    if (session?.user?.id) {
      currentAuthUserId = session.user.id;
    }
    if (session?.access_token) {
      try {
        supabase.realtime.setAuth(session.access_token);
      } catch (_) {}
    }
  });

  const channelTopic = `rider-msg-watcher-${riderId}-${Date.now()}`;
  globalWatcherChannel = supabase
    .channel(channelTopic)
    // 1. Incoming customer order chat messages
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'chat_messages',
      },
      async (payload) => {
        const msg = payload?.new;
        if (!msg) return;

        // Strictly ignore messages sent by rider themselves
        const isFromRider =
          msg.sender_role === 'rider' ||
          msg.sender_type === 'rider' ||
          (riderId && (msg.sender_id === riderId || msg.user_id === riderId)) ||
          (currentAuthUserId && (msg.sender_id === currentAuthUserId || msg.user_id === currentAuthUserId));

        if (isFromRider) return;

        // Strictly ignore if sender role is not customer, agent, or system
        if (msg.sender_role && msg.sender_role !== 'customer' && msg.sender_role !== 'agent') {
          return;
        }

        // If rider is already inside this chat thread, suppress system banner
        // (order-chat.js already displays incoming messages and vibrates in-screen)
        if (currentOpenChatThreadId && msg.thread_id === currentOpenChatThreadId) {
          return;
        }

        // Resolve the order this message belongs to. With several held jobs
        // (batching, migration 0062) the selected job is NOT necessarily the
        // one being messaged, so resolve from the message's thread first and
        // only fall back to the selected job when there's no thread to look up.
        const { activeOrder, activeJobs } = getState();
        let targetOrderId = null;

        if (msg.thread_id) {
          if (threadOrderCache.has(msg.thread_id)) {
            targetOrderId = threadOrderCache.get(msg.thread_id);
          } else {
            try {
              const { data: threadData } = await supabase
                .from('chat_threads')
                .select('order_id')
                .eq('id', msg.thread_id)
                .maybeSingle();
              if (threadData?.order_id) {
                targetOrderId = threadData.order_id;
                threadOrderCache.set(msg.thread_id, targetOrderId);
              }
            } catch (_) {}
          }
        }
        if (!targetOrderId) targetOrderId = activeOrder?.id || null;
        const targetJob = activeJobs.find((j) => j.id === targetOrderId) || activeOrder;

        // Format message preview
        let preview = msg.body || 'New message received';
        if (msg.kind === 'voice') preview = '🎙️ Voice note';
        else if (msg.kind === 'file' || msg.kind === 'image') preview = '📎 Photo / File attachment';

        const isAgent = msg.sender_role === 'agent' || msg.sender_type === 'agent';
        const senderLabel = isAgent ? 'Node Agent' : (targetJob?.customer_name || 'Customer');

        // With the app off screen the server's push already shows a customer
        // message (portal 0091) — a second, local notification would double
        // it. Node-agent threads get no push, so those are always posted.
        if (!isAgent && AppState.currentState !== 'active') return;

        // Post system notification (triggers notification handler + playMessageChime)
        Notifications.scheduleNotificationAsync({
          content: {
            title: `NodeLink Rider • ${senderLabel}`,
            subtitle: isAgent ? 'Support Ticket' : 'Customer Message',
            body: preview,
            sound: true,
            priority: Notifications.AndroidNotificationPriority.MAX,
            data: {
              screen: 'order-chat',
              type: 'chat_message',
              orderId: targetOrderId,
              threadId: msg.thread_id,
            },
            channelId: 'messages',
          },
          trigger: null,
        }).catch(() => {});
      }
    )
    // 2. Incoming Node Agent & Dispatch support ticket replies
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'ticket_messages',
      },
      async (payload) => {
        const msg = payload?.new;
        if (!msg) return;

        // The SOS ticket gets a burst of server-written system notes (alert raised,
        // pressed again, marked safe, escalated). The rider caused those, so a
        // banner per note is just noise. Staff replies still notify.
        if (msg.sender_type === 'system') {
          try {
            const sos = await readSosState();
            if (sos.ticketId && sos.ticketId === msg.ticket_id) return;
          } catch (_) {}
        }

        // Strictly ignore messages sent by rider themselves
        const isFromRider =
          msg.sender_type === 'rider' ||
          msg.sender_role === 'rider' ||
          (riderId && (msg.sender_id === riderId || msg.user_id === riderId)) ||
          (currentAuthUserId && (msg.sender_id === currentAuthUserId || msg.user_id === currentAuthUserId));

        if (isFromRider) return;

        // If rider is already inside this support ticket screen, suppress system banner
        if (currentOpenTicketId && msg.ticket_id === currentOpenTicketId) {
          return;
        }

        let preview = msg.message || 'Node Agent sent an update';
        try {
          const parsed = JSON.parse(msg.message);
          if (parsed.type === 'voice') preview = '🎙️ Agent sent a voice note';
          else if (parsed.type === 'file') preview = '📎 Agent sent an attachment';
        } catch (_) {}

        // Post system notification
        // Fixed identifier per ticket: a burst of replies replaces one banner
        // instead of stacking a new one for each message.
        Notifications.scheduleNotificationAsync({
          identifier: `ticket-message-${msg.ticket_id}`,
          content: {
            title: 'NodeLink Rider • Node Agent Support',
            subtitle: 'Support Ticket Update',
            body: preview,
            sound: true,
            priority: Notifications.AndroidNotificationPriority.MAX,
            data: {
              screen: 'ticket-detail',
              type: 'ticket_message',
              ticketId: msg.ticket_id,
            },
            channelId: 'messages',
          },
          trigger: null,
        }).catch(() => {});
      }
    )
    .subscribe();

  return () => {
    stopGlobalMessageWatcher();
  };
}

export function stopGlobalMessageWatcher() {
  if (globalWatcherChannel) {
    try {
      supabase.removeChannel(globalWatcherChannel);
    } catch (_) {}
    globalWatcherChannel = null;
  }
}
