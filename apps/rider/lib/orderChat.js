import { supabase } from './supabaseClient';
import { session } from './session';
import { ensureRiderSession } from './authSession';
import * as FileSystem from 'expo-file-system/legacy';

/**
 * Gets or creates the 1:1 chat thread for an order between customer and rider.
 * Follows Portal Migration 0036: chat_open_rider_thread(p_order_id).
 */
export async function getOrderChatThread({ orderId, customerId, riderId }) {
  if (!orderId) throw new Error('Order ID is required to open chat thread');

  try {
    await ensureRiderSession();

    // 1. Try native RPC chat_open_rider_thread (Migration 0036)
    let { data: rpcThread, error: rpcErr } = await supabase.rpc('chat_open_rider_thread', {
      p_order_id: orderId,
    });

    if (rpcErr && (rpcErr.message?.includes('not a participant') || rpcErr.message?.includes('authenticated session'))) {
      console.log('[orderChat] Auth session refresh before chat_open_rider_thread...');
      const reauthed = await ensureRiderSession(true);
      if (reauthed) {
        const retry = await supabase.rpc('chat_open_rider_thread', { p_order_id: orderId });
        rpcThread = retry.data;
        rpcErr = retry.error;
      }
    }

    if (!rpcErr && rpcThread?.id) {
      return {
        ...rpcThread,
        is_closed: !!rpcThread.closed,
      };
    }

    if (rpcErr?.message?.includes('this conversation is no longer available')) {
      return {
        id: null,
        order_id: orderId,
        isExpired: true,
        is_closed: true,
      };
    }

    // 2. Fallback to rider-auth Edge Function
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
      if (data?.error?.includes('this conversation is no longer available')) {
        return {
          id: null,
          order_id: orderId,
          isExpired: true,
          is_closed: true,
        };
      }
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
    // 1. Direct table select with RLS
    const { data, error } = await supabase
      .from('chat_messages')
      .select('*')
      .eq('thread_id', threadId)
      .order('created_at', { ascending: true });

    if (!error && Array.isArray(data)) {
      return data;
    }

    // 2. Fallback to rider-auth
    const { data: edgeData, error: edgeErr } = await supabase.functions.invoke('rider-auth', {
      body: {
        action: 'get_chat_messages',
        thread_id: threadId,
      },
    });

    if (edgeErr || !edgeData?.ok) {
      throw new Error(edgeData?.error || edgeErr?.message || 'Could not fetch messages');
    }

    return edgeData.messages || [];
  } catch (err) {
    console.warn('[orderChat] fetchChatMessages error:', err.message);
    return [];
  }
}

/**
 * Sends a text message in the thread from the rider.
 * Body capped at 4000 chars as enforced by Migration 0036.
 */
export async function sendChatMessage({ threadId, riderId, text }) {
  if (!threadId || !text?.trim()) return null;
  const content = text.trim().slice(0, 4000);

  try {
    await ensureRiderSession();

    // 1. Try native RPC chat_send_message (Migration 0036)
    let { data: rpcMsg, error: rpcErr } = await supabase.rpc('chat_send_message', {
      p_thread_id: threadId,
      p_body: content,
    });

    if (rpcErr && (rpcErr.message?.includes('not a participant') || rpcErr.message?.includes('authenticated session'))) {
      const reauthed = await ensureRiderSession(true);
      if (reauthed) {
        const retry = await supabase.rpc('chat_send_message', {
          p_thread_id: threadId,
          p_body: content,
        });
        rpcMsg = retry.data;
        rpcErr = retry.error;
      }
    }

    if (rpcErr) {
      if (rpcErr.message?.includes('this delivery is closed')) {
        const err = new Error('This delivery is closed and conversation is view-only.');
        err.isClosed = true;
        throw err;
      }
    } else if (rpcMsg?.id) {
      return rpcMsg;
    }

    // 2. Fallback to rider-auth Edge Function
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
        body: content,
        kind: 'text',
      },
    });

    if (error || !data?.ok) {
      if (data?.error?.includes('this delivery is closed')) {
        const err = new Error('This delivery is closed and conversation is view-only.');
        err.isClosed = true;
        throw err;
      }
      throw new Error(data?.error || error?.message || 'Failed to send message');
    }

    return data.message;
  } catch (err) {
    console.warn('[orderChat] sendChatMessage error:', err.message);
    throw err;
  }
}

/**
 * Sends a recorded voice note in the order chat thread.
 */
export async function sendChatVoiceNote({ threadId, riderId, uri, durationMs, caption }) {
  if (!threadId || !uri) return null;

  try {
    await ensureRiderSession();

    let currentRiderId = riderId;
    if (!currentRiderId) {
      const sess = await session.get();
      currentRiderId = sess?.riderId;
    }

    const ext = uri.split('.').pop() || 'm4a';
    const randomId = Math.random().toString(36).slice(2, 10);
    const path = `${threadId}/${Date.now()}_${randomId}.${ext}`;

    // Read local file as base64
    const base64 = await FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64,
    });

    // 1. Upload to chat-voice storage via edge function (service role ensures reliable upload)
    const uploadRes = await supabase.functions.invoke('rider-auth', {
      body: {
        action: 'upload_chat_attachment',
        bucket: 'chat-voice',
        path,
        base64,
        contentType: 'audio/m4a',
      },
    });

    if (uploadRes.error || !uploadRes.data?.ok) {
      throw new Error(uploadRes.data?.error || uploadRes.error?.message || 'Voice upload failed');
    }

    const effectivePath = uploadRes.data.path || path;
    const dur = Math.round(durationMs || 0);

    // 2. Announce chat_send_voice_message RPC
    let { data: rpcMsg, error: rpcErr } = await supabase.rpc('chat_send_voice_message', {
      p_thread_id: threadId,
      p_audio_path: effectivePath,
      p_duration_ms: Math.max(1, dur),
      p_mime: 'audio/m4a',
      p_size_bytes: null,
      p_caption: caption || null,
    });

    if (rpcErr && (rpcErr.message?.includes('not a participant') || rpcErr.message?.includes('authenticated session'))) {
      const reauthed = await ensureRiderSession(true);
      if (reauthed) {
        const retry = await supabase.rpc('chat_send_voice_message', {
          p_thread_id: threadId,
          p_audio_path: effectivePath,
          p_duration_ms: Math.max(1, dur),
          p_mime: 'audio/m4a',
          p_size_bytes: null,
          p_caption: caption || null,
        });
        rpcMsg = retry.data;
        rpcErr = retry.error;
      }
    }

    if (rpcErr) {
      if (rpcErr.message?.includes('this delivery is closed')) {
        const err = new Error('This delivery is closed and conversation is view-only.');
        err.isClosed = true;
        throw err;
      }
      // Edge function fallback for inserting message
      const edgeRes = await supabase.functions.invoke('rider-auth', {
        body: {
          action: 'send_chat_voice',
          thread_id: threadId,
          rider_id: currentRiderId,
          audio_path: effectivePath,
          duration_ms: dur,
          mime: 'audio/m4a',
          caption: caption || null,
        },
      });

      if (edgeRes.error || !edgeRes.data?.ok) {
        if (edgeRes.data?.error?.includes('this delivery is closed')) {
          const err = new Error('This delivery is closed and conversation is view-only.');
          err.isClosed = true;
          throw err;
        }
        throw new Error(edgeRes.data?.error || edgeRes.error?.message || 'Failed to send voice message');
      }

      rpcMsg = edgeRes.data.message;
    }

    return {
      ...rpcMsg,
      signedUrl: uploadRes.data.signedUrl,
    };
  } catch (err) {
    console.warn('[orderChat] sendChatVoiceNote error:', err.message);
    throw err;
  }
}

/**
 * Sends a photo or PDF attachment in the order chat thread.
 */
export async function sendChatAttachment({ threadId, riderId, uri, name, mimeType, size, caption }) {
  if (!threadId || !uri) return null;

  try {
    await ensureRiderSession();

    let currentRiderId = riderId;
    if (!currentRiderId) {
      const sess = await session.get();
      currentRiderId = sess?.riderId;
    }

    const ext = (name && name.includes('.')) ? name.split('.').pop() : (uri.split('.').pop() || 'bin');
    const randomId = Math.random().toString(36).slice(2, 10);
    const cleanName = (name || `file_${Date.now()}.${ext}`).replace(/[^a-zA-Z0-9._-]/g, '_');
    const path = `${threadId}/${Date.now()}_${randomId}_${cleanName}`;

    // Read local file as base64
    const base64 = await FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64,
    });

    // 1. Upload to chat-files storage via edge function
    const uploadRes = await supabase.functions.invoke('rider-auth', {
      body: {
        action: 'upload_chat_attachment',
        bucket: 'chat-files',
        path,
        base64,
        contentType: mimeType || 'application/octet-stream',
      },
    });

    if (uploadRes.error || !uploadRes.data?.ok) {
      throw new Error(uploadRes.data?.error || uploadRes.error?.message || 'File upload failed');
    }

    const effectivePath = uploadRes.data.path || path;

    // 2. Announce chat_send_file_message RPC
    let { data: rpcMsg, error: rpcErr } = await supabase.rpc('chat_send_file_message', {
      p_thread_id: threadId,
      p_file_path: effectivePath,
      p_file_mime: mimeType || 'application/octet-stream',
      p_file_size_bytes: size || null,
      p_file_name: cleanName,
      p_caption: caption || null,
    });

    if (rpcErr && (rpcErr.message?.includes('not a participant') || rpcErr.message?.includes('authenticated session'))) {
      const reauthed = await ensureRiderSession(true);
      if (reauthed) {
        const retry = await supabase.rpc('chat_send_file_message', {
          p_thread_id: threadId,
          p_file_path: effectivePath,
          p_file_mime: mimeType || 'application/octet-stream',
          p_file_size_bytes: size || null,
          p_file_name: cleanName,
          p_caption: caption || null,
        });
        rpcMsg = retry.data;
        rpcErr = retry.error;
      }
    }

    if (rpcErr) {
      if (rpcErr.message?.includes('this delivery is closed')) {
        const err = new Error('This delivery is closed and conversation is view-only.');
        err.isClosed = true;
        throw err;
      }
      // Fallback to rider-auth Edge Function
      const edgeRes = await supabase.functions.invoke('rider-auth', {
        body: {
          action: 'send_chat_file',
          thread_id: threadId,
          rider_id: currentRiderId,
          file_path: effectivePath,
          file_mime: mimeType || 'application/octet-stream',
          file_name: cleanName,
          file_size_bytes: size || null,
          caption: caption || null,
        },
      });

      if (edgeRes.error || !edgeRes.data?.ok) {
        if (edgeRes.data?.error?.includes('this delivery is closed')) {
          const err = new Error('This delivery is closed and conversation is view-only.');
          err.isClosed = true;
          throw err;
        }
        throw new Error(edgeRes.data?.error || edgeRes.error?.message || 'Failed to send file message');
      }

      rpcMsg = edgeRes.data.message;
    }

    return {
      ...rpcMsg,
      signedUrl: uploadRes.data.signedUrl,
    };
  } catch (err) {
    console.warn('[orderChat] sendChatAttachment error:', err.message);
    throw err;
  }
}

/**
 * Marks unread customer messages in the thread as read.
 * Gracefully ignores "this delivery is closed" if the delivery has ended.
 */
export async function markChatRead(threadId) {
  if (!threadId) return;
  try {
    await ensureRiderSession();

    const { error: rpcErr } = await supabase.rpc('chat_mark_read', {
      p_thread_id: threadId,
    });

    if (rpcErr) {
      if (rpcErr.message?.includes('this delivery is closed')) {
        return; // Normal behavior when delivery ended
      }
      const sess = await session.get();
      await supabase.functions.invoke('rider-auth', {
        body: {
          action: 'mark_chat_read',
          thread_id: threadId,
          rider_id: sess?.riderId,
        },
      });
    }
  } catch (_) {
    // Non-blocking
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

  supabase.auth.getSession().then(({ data: { session } }) => {
    if (session?.access_token) {
      try {
        supabase.realtime.setAuth(session.access_token);
      } catch (_) {}
    }
  });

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
