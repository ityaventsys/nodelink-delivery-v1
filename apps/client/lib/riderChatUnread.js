import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { supabase } from './supabaseClient';
import { openRiderThread } from './chat';
import { coverChatOrder } from './chatForeground';

// Unread rider messages for one order, for the "Message" button on Track.
// A message is unread while `read_at` is null — chat_mark_read (called by the
// chat screen) stamps the other party's messages, which arrives here as an
// UPDATE and clears the badge.
async function countUnread(threadId) {
  const { count, error } = await supabase
    .from('chat_messages')
    .select('id', { count: 'exact', head: true })
    .eq('thread_id', threadId)
    .neq('sender_role', 'customer')
    .is('read_at', null);
  return error ? null : count ?? 0;
}

/**
 * @param {string|null} orderId  order with a live rider chat, or null to idle
 * @param {(msg: object) => void} [onIncoming]  a rider message arrived while
 *   the calling screen is focused (not while the chat screen is on top)
 * @returns {number} unread count
 */
export function useRiderChatUnread(orderId, onIncoming) {
  const [unread, setUnread] = useState(0);
  const threadIdRef = useRef(null);
  const focusedRef = useRef(true);
  const onIncomingRef = useRef(onIncoming);
  onIncomingRef.current = onIncoming;

  const refresh = useCallback(async () => {
    if (!threadIdRef.current) return;
    const count = await countUnread(threadIdRef.current);
    if (count != null) setUnread(count);
  }, []);

  useEffect(() => {
    threadIdRef.current = null;
    setUnread(0);
    if (!orderId) return undefined;

    let cancelled = false;
    let channel = null;

    (async () => {
      // RLS-gated postgres_changes needs the user's JWT on the realtime socket.
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (session?.access_token) supabase.realtime.setAuth(session.access_token);

      const { thread } = await openRiderThread(orderId);
      if (cancelled || !thread?.id) return;
      threadIdRef.current = thread.id;
      refresh();

      const filter = `thread_id=eq.${thread.id}`;
      // Unique per subscription: supabase.channel() returns the existing
      // channel for a repeated topic, and removeChannel() on the previous one
      // may not have finished when this effect re-runs. Adding listeners to
      // that already-subscribed channel throws.
      channel = supabase
        .channel(`chat-unread:${thread.id}:${Date.now()}`)
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'chat_messages', filter },
          ({ new: msg }) => {
            if (!msg || msg.sender_role === 'customer') return;
            refresh();
            if (focusedRef.current) onIncomingRef.current?.(msg);
          }
        )
        .on(
          'postgres_changes',
          { event: 'UPDATE', schema: 'public', table: 'chat_messages', filter },
          () => refresh()
        )
        .subscribe();
    })();

    return () => {
      cancelled = true;
      if (channel) supabase.removeChannel(channel);
    };
  }, [orderId, refresh]);

  // Coming back from the chat screen: everything there was just marked read.
  // While focused, the badge + onIncoming stand in for the server's push.
  useFocusEffect(
    useCallback(() => {
      focusedRef.current = true;
      refresh();
      const release = coverChatOrder(orderId);
      return () => {
        focusedRef.current = false;
        release();
      };
    }, [refresh, orderId])
  );

  return unread;
}
