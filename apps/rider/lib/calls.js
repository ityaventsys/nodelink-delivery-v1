import { supabase } from './supabaseClient';
import { ensureRiderSession } from './authSession';

// Supabase side of voice calls (portal migration 0033).
// Writes go through SECURITY DEFINER RPCs only, reads are direct
// selects that RLS scopes to the caller (participant of the call).
// Every function returns `{ data, error }`.

export const ICE_URL = process.env.EXPO_PUBLIC_RTC_ICE_URL || null;

const one = (data) => (Array.isArray(data) ? data[0] : data);

function wrap(res, fallback) {
  if (res.error) return { data: null, error: res.error.message || fallback };
  return { data: one(res.data), error: null };
}

/**
 * Executes a call RPC with automatic session verification and retry.
 */
async function runCallRpc(rpcName, params) {
  await ensureRiderSession();
  let res = await supabase.rpc(rpcName, params);
  if (
    res.error &&
    (res.error.message?.includes('not a participant') ||
      res.error.message?.includes('authenticated') ||
      res.error.message?.includes('permission denied'))
  ) {
    console.log(`[Calls] Session mismatch in ${rpcName}. Refreshing auth session and retrying...`);
    const reauthed = await ensureRiderSession(true);
    if (reauthed) {
      res = await supabase.rpc(rpcName, params);
    }
  }
  return res;
}

// --- RPCs (writes) --------------------------------------------------------

/** Create the `ringing` row for an active order. */
export async function callRing(orderId) {
  if (!orderId) return { data: null, error: 'Order ID is required.' };
  return wrap(
    await runCallRpc('call_ring', { p_order_id: orderId }),
    'Could not place voice call.'
  );
}

/** Callee: ringing → accepted. */
export async function callAccept(callId) {
  if (!callId) return { data: null, error: 'Call ID is required.' };
  return wrap(
    await runCallRpc('call_accept', { p_call_id: callId }),
    'Could not accept call.'
  );
}

/** Callee: ringing → declined. */
export async function callDecline(callId) {
  if (!callId) return { data: null, error: 'Call ID is required.' };
  return wrap(
    await runCallRpc('call_decline', { p_call_id: callId }),
    'Could not decline call.'
  );
}

/** Caller: ringing → canceled. Passes p_reason to resolve PostgREST overload */
export async function callCancel(callId, reason = 'canceled') {
  if (!callId) return { data: null, error: 'Call ID is required.' };
  let res = await runCallRpc('call_cancel', { p_call_id: callId, p_reason: reason });
  if (res.error && res.error.includes('Could not choose the best candidate')) {
    res = await runCallRpc('call_cancel', { p_call_id: callId });
  }
  if (res.error) {
    // Fallback to call_hangup RPC which transitions the call to terminal status
    res = await runCallRpc('call_hangup', { p_call_id: callId, p_reason: reason });
  }
  return wrap(res, 'Could not cancel call.');
}

/** Either side, on pc.connectionState === 'connected'. */
export async function callConnected(callId, relayUsed = false) {
  if (!callId) return { data: null, error: 'Call ID is required.' };
  return wrap(
    await runCallRpc('call_connected', {
      p_call_id: callId,
      p_relay_used: !!relayUsed,
    }),
    'Could not mark call connected.'
  );
}

/** Either side hangs up. */
export async function callHangup(callId, reason = 'hangup') {
  if (!callId) return { data: null, error: 'Call ID is required.' };
  return wrap(
    await runCallRpc('call_hangup', {
      p_call_id: callId,
      p_reason: reason,
    }),
    'Could not end call.'
  );
}

/** Append one signaling row (offer / answer / ice / bye / renegotiate). */
export async function sendSignal(callId, kind, payload) {
  if (!callId || !kind) return { data: null, error: 'Invalid signal arguments.' };
  return wrap(
    await supabase.rpc('call_signal', {
      p_call_id: callId,
      p_kind: kind,
      p_payload: payload ?? {},
    }),
    'Signaling failed.'
  );
}

/**
 * Register push token for voice call notifications (migration 0033).
 */
export async function registerDeviceToken({ token, platform, kind = 'expo', app = 'rider' }) {
  if (!token) return { data: null, error: 'No token.' };
  return wrap(
    await supabase.rpc('register_device_token', {
      p_token: token,
      p_platform: platform,
      p_kind: kind,
      p_app: app,
    }),
    'Could not register for call notifications.'
  );
}

// --- Reads (RLS-scoped direct selects) ----------------------------------

/** One call row by id. RLS returns it only to a participant. */
export async function fetchCall(callId) {
  if (!callId) return { data: null, error: 'Call ID required' };
  const res = await supabase.from('calls').select('*').eq('id', callId).maybeSingle();
  if (res.error) return { data: null, error: res.error.message };
  return { data: res.data, error: null };
}

/**
 * Signaling backlog / delta for a call, ascending by id.
 */
export async function fetchSignals(callId, sinceId = 0) {
  if (!callId) return { data: [], error: null };
  let q = supabase
    .from('call_signals')
    .select('*')
    .eq('call_id', callId)
    .order('id', { ascending: true });
  if (sinceId) q = q.gt('id', sinceId);
  const res = await q;
  if (res.error) return { data: [], error: res.error.message };
  return { data: res.data ?? [], error: null };
}

// Backward compatible aliases for existing code
export const startOrderCall = async (orderId) => {
  const { data, error } = await callRing(orderId);
  if (error) throw new Error(error);
  return data;
};

export const acceptCall = async (callId) => {
  const { data, error } = await callAccept(callId);
  if (error) throw new Error(error);
  return data;
};

export const declineCall = async (callId) => {
  const { data, error } = await callDecline(callId);
  if (error) throw new Error(error);
  return data;
};

export const cancelCall = async (callId) => {
  const { data, error } = await callCancel(callId);
  if (error) throw new Error(error);
  return data;
};

export const markCallConnected = async (callId, relayUsed = false) => {
  const { data } = await callConnected(callId, relayUsed);
  return data;
};

export const hangupCall = async (callId, reason = 'hangup') => {
  const { data } = await callHangup(callId, reason);
  return data;
};

export const sendCallSignal = async (callId, kind, payload) => {
  const { data, error } = await sendSignal(callId, kind, payload);
  if (error) throw new Error(error);
  return data;
};

export const fetchCallSignals = async (callId) => {
  const { data } = await fetchSignals(callId, 0);
  return data || [];
};

/**
 * Subscribes to real-time status changes of a specific call and incoming signals.
 */
export function subscribeToCall(callId, { onCallUpdate, onSignal }) {
  if (!callId) return () => {};

  supabase.auth.getSession().then(({ data: { session } }) => {
    if (session?.access_token) {
      try {
        supabase.realtime.setAuth(session.access_token);
      } catch (_) {}
    }
  });

  const channel = supabase
    .channel(`call-channel-${callId}`)
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'calls',
        filter: `id=eq.${callId}`,
      },
      (payload) => {
        if (payload?.new && typeof onCallUpdate === 'function') {
          onCallUpdate(payload.new);
        }
      }
    )
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'call_signals',
        filter: `call_id=eq.${callId}`,
      },
      (payload) => {
        if (payload?.new && typeof onSignal === 'function') {
          onSignal(payload.new);
        }
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}

/**
 * Subscribes to incoming call invites for the rider across all active orders.
 */
export function subscribeToIncomingCalls(riderId, onIncomingCall) {
  if (!riderId) return () => {};

  supabase.auth.getSession().then(({ data: { session } }) => {
    if (session?.access_token) {
      try {
        supabase.realtime.setAuth(session.access_token);
      } catch (_) {}
    }
  });

  const channel = supabase
    .channel(`rider-incoming-calls-${riderId}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'calls',
        filter: `rider_id=eq.${riderId}`,
      },
      (payload) => {
        if (payload?.new && payload.new.status === 'ringing' && payload.new.initiator === 'customer') {
          if (typeof onIncomingCall === 'function') {
            onIncomingCall(payload.new);
          }
        }
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}
