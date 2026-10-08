import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from './supabaseClient';

// Realtime chat between the customer and either (a) the agents at a service
// node or (b) the rider on a specific order. Both sit on the same portal
// backend (`chat_threads` / `chat_messages`, RLS-gated, delivered over
// Supabase Realtime `postgres_changes`) and the same customer session
// (auth.uid() = clients.id) — no new auth. Writes go through RPCs only;
// `chat_messages` has no insert grant.

export const MAX_BODY = 4000;

// Voice notes (portal migration 0031). A `kind = 'voice'` chat_messages row
// plus an audio object in the private `chat-voice` bucket. Same thread / RLS /
// Realtime as text; writes still go through an RPC only. Limits mirror the
// schema + bucket so we can reject early instead of on a 4xx.
export const VOICE_BUCKET = 'chat-voice';
export const MIN_VOICE_MS = 1000; // sub-1s = accidental tap, dropped
export const MAX_VOICE_MS = 300000; // 5 min hard cap (schema + RPC)
export const MAX_VOICE_BYTES = 10485760; // 10 MB (bucket object limit)

// File attachments (portal migration 0032). A `kind = 'file'` chat_messages
// row plus a file in the private `chat-files` bucket — same thread / RLS /
// Realtime as text and voice; writes go through chat_send_file_message only.
// Only images + PDF, 20 MB cap — enforced server-side, mirrored here so we
// reject before the upload instead of on a 4xx.
export const FILES_BUCKET = 'chat-files';
export const MAX_FILE_BYTES = 20971520; // 20 MB (schema + bucket + RPC)
export const ALLOWED_FILE_MIME = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
  'application/pdf',
];
export const EXT_BY_MIME = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'application/pdf': 'pdf',
};
export const isImageMime = (m) => typeof m === 'string' && m.startsWith('image/');

// Customer↔rider chat backend — portal migration `0036_rider_client_chat.sql`,
// applied 2026-09-10 (verified: `chat_open_rider_thread` + the rewritten write
// RPCs all resolve). It extends the node-agent chat tables with a second
// thread `kind = 'rider'` (one per order, customer ↔ `assigned_rider_id`) and
// a third `sender_role = 'rider'`; the write RPCs (`chat_send_message` /
// `chat_mark_read` / voice / file) and both storage buckets resolve the rider
// role, so the whole `lib/chat.js` engine is reused verbatim — the only
// rider-specific call is `chat_open_rider_thread(p_order_id)` below.
//
// Note: `chat_open_rider_thread` is gated to ACTIVE_DELIVERY_STATUSES
// server-side — a delivered/cancelled order raises (see
// `friendlyRiderThreadError`), and the "Message your rider" entry points only
// show for those statuses.
export const RIDER_CHAT_ENABLED = true;

// ---------------------------------------------------------------------------
// Thread open — the only part that differs between the two conversation kinds
// ---------------------------------------------------------------------------

/**
 * One persistent thread per (customer, node) — a shared node inbox, any
 * agent assigned to that node can reply.
 * @returns {Promise<{ thread: object|null, error: string|null, stub?: boolean }>}
 */
export async function openNodeThread(nodeId, orderId = null) {
  const { data, error } = await supabase.rpc('chat_open_thread', {
    p_node_id: nodeId,
    p_order_id: orderId,
  });
  if (error) return { thread: null, error: error.message ?? 'Could not open the chat.' };
  return { thread: Array.isArray(data) ? data[0] : data, error: null };
}

// Substrings the portal's rider-chat RPCs raise, matched here to drive UI
// state (portal reply 2026-09-10):
//   - CLOSED_MARKER: from any write RPC (incl. chat_mark_read) once the
//     delivery ends but the transcript is still in the 7-day window. Thread
//     is readable, composer must be disabled.
//   - PURGED_MARKER: from chat_open_rider_thread after the 7-day purge (0037)
//     or when no thread ever existed for a terminal order. Nothing to show.
export const CLOSED_MARKER = 'this delivery is closed';
export const PURGED_MARKER = 'this conversation is no longer available';

// `chat_open_rider_thread` raises (not a soft return) when the order can't
// carry a rider chat — map those to something a customer can act on.
function friendlyRiderThreadError(message) {
  const msg = message ?? '';
  if (msg.toLowerCase().includes(PURGED_MARKER)) {
    return 'This conversation is no longer available.';
  }
  if (/no rider assigned/i.test(msg)) {
    return 'No rider on this order yet — you can message them once one is assigned.';
  }
  if (/not a participant/i.test(msg)) {
    return "This isn't your order.";
  }
  if (/no authenticated session/i.test(msg)) {
    return 'Your session expired. Sign in again.';
  }
  if (/order not found/i.test(msg)) {
    return 'That order could not be found.';
  }
  return msg || 'Could not open the chat.';
}

export function isClosedThreadError(message) {
  return String(message ?? '').toLowerCase().includes(CLOSED_MARKER);
}

/**
 * One thread per order, customer ↔ the assigned rider (portal migration 0036).
 * Idempotent server-side. While the delivery is live: full read/write. After
 * it ends, within the 7-day retention window: the RPC still returns the
 * thread (transcript stays readable) but every write rejects — pass
 * `closed: true` so the screen renders read-only. After the purge (0037) the
 * RPC raises PURGED_MARKER.
 * @returns {Promise<{ thread, error, stub?, closed?: boolean }>}
 */
export async function openRiderThread(orderId, { closed = false } = {}) {
  if (!RIDER_CHAT_ENABLED) return { thread: null, error: null, stub: true };
  const { data, error } = await supabase.rpc('chat_open_rider_thread', {
    p_order_id: orderId,
  });
  if (error) return { thread: null, error: friendlyRiderThreadError(error.message) };
  return { thread: Array.isArray(data) ? data[0] : data, error: null, closed };
}

// ---------------------------------------------------------------------------
// Shared: history / send / read / realtime
// ---------------------------------------------------------------------------

// Most-recent-N only, not the whole thread — an unbounded select was the
// biggest single cause of chat getting slower the longer a conversation
// (especially one with photos/voice notes) ran, since every message and its
// attachments ended up mounted at once. `useChatThread` only ever calls this
// once per thread open, so there's no "load earlier messages" affordance yet
// — a real gap for a very long-running thread, but the common case (a
// delivery's chat, or a node conversation) is well under this cap.
export const HISTORY_PAGE_SIZE = 50;

export async function fetchHistory(threadId, { limit = HISTORY_PAGE_SIZE } = {}) {
  // Direct select — RLS scopes it to the caller's own threads. Descending +
  // limit to actually get the *most recent* N (ascending + limit would give
  // the oldest N instead), then reversed back to chronological order for
  // display/upsertMessage's own ascending sort.
  const { data, error } = await supabase
    .from('chat_messages')
    .select('*')
    .eq('thread_id', threadId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) return { messages: [], error: error.message ?? 'Could not load messages.' };
  return { messages: (data ?? []).slice().reverse(), error: null };
}

export async function sendMessage(threadId, body) {
  const { data, error } = await supabase.rpc('chat_send_message', {
    p_thread_id: threadId,
    p_body: body,
  });
  if (error) return { message: null, error: error.message ?? 'Message not sent.' };
  return { message: Array.isArray(data) ? data[0] : data, error: null };
}

function randomId() {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : 'xxxxxxxxxxxx4xxxyxxxxxxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
      });
}

// Object key must be `<thread_id>/<uuid>.<ext>` — storage RLS (both buckets)
// keys off the first path segment, anything else is rejected on upload and
// unreadable.
function chatObjectKey(threadId, ext, fallbackExt) {
  return `${threadId}/${randomId()}.${ext || fallbackExt}`;
}

/**
 * Send a voice note: upload the audio to `chat-voice`, then announce the
 * message via RPC (spec §2). These are two operations — a successful upload
 * followed by a failed RPC just leaves a harmless orphan object (unreferenced,
 * RLS-protected), so we surface the error and let the caller retry.
 *
 * @param {string} threadId
 * @param {{ data: Blob|ArrayBuffer, mime: string, ext: string,
 *           durationMs: number, sizeBytes?: number, caption?: string|null }} clip
 */
export async function sendVoiceMessage(threadId, clip) {
  const { data, mime, ext, durationMs, sizeBytes, caption } = clip;
  const path = chatObjectKey(threadId, ext, 'm4a');

  const { error: upErr } = await supabase.storage
    .from(VOICE_BUCKET)
    .upload(path, data, { contentType: mime, upsert: false });
  if (upErr) {
    return { message: null, error: upErr.message ?? 'Could not upload the recording.' };
  }

  const trimmedCaption = String(caption ?? '').trim();
  // Clamp to the RPC's accepted ranges — a recording auto-stopped at the cap
  // can report a hair over 300000ms and would otherwise be rejected.
  const duration = Math.min(Math.max(1, Math.round(durationMs || 0)), MAX_VOICE_MS);
  const size = Number.isFinite(sizeBytes) && sizeBytes > 0 ? Math.round(sizeBytes) : null;
  const { data: row, error } = await supabase.rpc('chat_send_voice_message', {
    p_thread_id: threadId,
    p_audio_path: path,
    p_duration_ms: duration,
    p_mime: mime,
    p_size_bytes: size,
    p_caption: trimmedCaption ? trimmedCaption.slice(0, MAX_BODY) : null,
  });
  if (error) return { message: null, error: error.message ?? 'Voice note not sent.' };
  return { message: Array.isArray(row) ? row[0] : row, error: null };
}

// The bucket is private — playback needs a signed URL (getPublicUrl won't
// work). Minted lazily per bubble and re-minted on expiry (spec §3).
export async function signVoiceUrl(path, expiresIn = 3600) {
  if (!path) return null;
  const { data, error } = await supabase.storage
    .from(VOICE_BUCKET)
    .createSignedUrl(path, expiresIn);
  if (error) return null;
  return data?.signedUrl ?? null;
}

/**
 * Send a file attachment: upload to `chat-files`, then announce the message via
 * chat_send_file_message (spec §2). Two operations — a successful upload
 * followed by a failed RPC leaves a harmless orphan object (unreferenced,
 * RLS-protected), so we surface the error and let the caller retry.
 *
 * @param {string} threadId
 * @param {{ data: Blob|ArrayBuffer, mime: string, ext: string, name?: string,
 *           sizeBytes?: number, caption?: string|null }} file
 */
export async function sendFileMessage(threadId, file) {
  const { data, mime, ext, name, sizeBytes, caption } = file;
  const path = chatObjectKey(threadId, ext, 'bin');

  const { error: upErr } = await supabase.storage
    .from(FILES_BUCKET)
    .upload(path, data, { contentType: mime, upsert: false });
  if (upErr) {
    return { message: null, error: upErr.message ?? 'Could not upload that file.' };
  }

  const size = Number.isFinite(sizeBytes) && sizeBytes > 0 ? Math.round(sizeBytes) : null;
  const trimmedCaption = String(caption ?? '').trim();
  const { data: row, error } = await supabase.rpc('chat_send_file_message', {
    p_thread_id: threadId,
    p_file_path: path,
    p_file_mime: mime,
    p_file_size_bytes: size,
    p_file_name: name ? String(name).slice(0, 255) : null,
    p_caption: trimmedCaption ? trimmedCaption.slice(0, MAX_BODY) : null,
  });
  if (error) return { message: null, error: error.message ?? 'Attachment not sent.' };
  return { message: Array.isArray(row) ? row[0] : row, error: null };
}

// Private bucket — previews need a signed URL. Minted lazily per bubble and
// re-minted on expiry (spec §3).
export async function signFileUrl(path, expiresIn = 3600) {
  if (!path) return null;
  const { data, error } = await supabase.storage
    .from(FILES_BUCKET)
    .createSignedUrl(path, expiresIn);
  if (error) return null;
  return data?.signedUrl ?? null;
}

export async function markRead(threadId) {
  const { error } = await supabase.rpc('chat_mark_read', { p_thread_id: threadId });
  return { error: error?.message ?? null };
}

export function subscribeToThread(threadId, { onInsert, onUpdate }) {
  // Unique topic per call — see the note in lib/riderChatUnread.js.
  return supabase
    .channel(`chat:${threadId}:${Date.now()}`)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'chat_messages', filter: `thread_id=eq.${threadId}` },
      ({ new: msg }) => onInsert?.(msg)
    )
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'chat_messages', filter: `thread_id=eq.${threadId}` },
      ({ new: msg }) => onUpdate?.(msg)
    )
    .subscribe();
}

// Merge one message into the list, deduped by id (the realtime echo of a
// message we already appended optimistically arrives with the same id),
// kept in created_at order.
export function upsertMessage(list, msg) {
  const i = list.findIndex((m) => m.id === msg.id);
  const next = i === -1 ? [...list, msg] : list.map((m, j) => (j === i ? { ...m, ...msg } : m));
  return next.sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
}

// ---------------------------------------------------------------------------
// Orchestration hook — open thread, load history, subscribe, send
// ---------------------------------------------------------------------------

/**
 * @param {() => Promise<{ thread, error, stub? }>} open  stable (useCallback)
 */
export function useChatThread(open) {
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);
  const [sendingVoice, setSendingVoice] = useState(false);
  const [sendingFile, setSendingFile] = useState(false);
  const [stub, setStub] = useState(false);
  const [closed, setClosed] = useState(false); // readable transcript, no writes
  const threadIdRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    let channel = null;
    setLoading(true);
    setError(null);
    setStub(false);
    setClosed(false);
    setMessages([]);
    threadIdRef.current = null;

    (async () => {
      // RLS-gated postgres_changes needs the user's JWT on the realtime
      // socket, and it isn't always picked up automatically (portal note).
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (session?.access_token) supabase.realtime.setAuth(session.access_token);

      const { thread, error: openErr, stub: isStub, closed: isClosed } = await open();
      if (cancelled) return;

      if (isStub) {
        setStub(true);
        setLoading(false);
        return;
      }
      if (openErr || !thread?.id) {
        setError(openErr || 'Could not open the chat.');
        setLoading(false);
        return;
      }
      threadIdRef.current = thread.id;
      setClosed(Boolean(isClosed));

      const { messages: history, error: histErr } = await fetchHistory(thread.id);
      if (cancelled) return;
      if (histErr) setError(histErr);
      setMessages(history);
      setLoading(false);
      // A closed thread rejects chat_mark_read ("this delivery is closed") —
      // skip it (portal note).
      if (!isClosed) markRead(thread.id);

      channel = subscribeToThread(thread.id, {
        onInsert: (msg) => {
          setMessages((cur) => upsertMessage(cur, msg));
          if (msg.sender_role !== 'customer' && !isClosed) markRead(thread.id);
        },
        onUpdate: (msg) => setMessages((cur) => upsertMessage(cur, msg)),
      });
    })();

    return () => {
      cancelled = true;
      if (channel) supabase.removeChannel(channel);
    };
  }, [open]);

  const send = useCallback(async (text) => {
    const body = String(text ?? '').trim();
    if (!body || !threadIdRef.current || sending) return { ok: false };
    setSending(true);
    setError(null);
    const { message, error: sendErr } = await sendMessage(threadIdRef.current, body);
    setSending(false);
    if (sendErr) {
      if (isClosedThreadError(sendErr)) {
        setClosed(true);
        setError('This delivery is complete — the conversation is now read-only.');
      } else setError(sendErr);
      return { ok: false };
    }
    if (message?.id) setMessages((cur) => upsertMessage(cur, message));
    return { ok: true };
  }, [sending]);

  const sendVoice = useCallback(async (clip) => {
    if (!clip?.data || !threadIdRef.current || sendingVoice) return { ok: false };
    if (clip.durationMs != null && clip.durationMs < MIN_VOICE_MS) return { ok: false };
    if (clip.sizeBytes && clip.sizeBytes > MAX_VOICE_BYTES) {
      setError('That recording is too large to send.');
      return { ok: false };
    }
    setSendingVoice(true);
    setError(null);
    const { message, error: sendErr } = await sendVoiceMessage(threadIdRef.current, clip);
    setSendingVoice(false);
    if (sendErr) {
      if (isClosedThreadError(sendErr)) {
        setClosed(true);
        setError('This delivery is complete — the conversation is now read-only.');
      } else setError(sendErr);
      return { ok: false };
    }
    if (message?.id) setMessages((cur) => upsertMessage(cur, message));
    return { ok: true };
  }, [sendingVoice]);

  const sendFile = useCallback(async (file) => {
    if (!file?.data || !threadIdRef.current || sendingFile) return { ok: false };
    if (!ALLOWED_FILE_MIME.includes(file.mime)) {
      setError('That file type can’t be sent here — images and PDF only.');
      return { ok: false };
    }
    if (file.sizeBytes && file.sizeBytes > MAX_FILE_BYTES) {
      setError('That file is larger than the 20 MB limit.');
      return { ok: false };
    }
    setSendingFile(true);
    setError(null);
    const { message, error: sendErr } = await sendFileMessage(threadIdRef.current, file);
    setSendingFile(false);
    if (sendErr) {
      if (isClosedThreadError(sendErr)) {
        setClosed(true);
        setError('This delivery is complete — the conversation is now read-only.');
      } else setError(sendErr);
      return { ok: false };
    }
    if (message?.id) setMessages((cur) => upsertMessage(cur, message));
    return { ok: true };
  }, [sendingFile]);

  // `onSend` / `onSendVoice` / `onSendFile` (not the raw fns) so a screen can
  // spread the whole return onto <ChatThread {...chat} /> and have the composer
  // wired.
  return {
    messages,
    loading,
    error,
    sending,
    sendingVoice,
    sendingFile,
    stub,
    closed,
    onSend: send,
    onSendVoice: sendVoice,
    onSendFile: sendFile,
  };
}
