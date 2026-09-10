import { supabase } from './supabaseClient';
import { ensureRiderSession } from './authSession';

/**
 * Executes a call RPC with automatic session verification and retry.
 */
async function runCallRpc(rpcName, params) {
  await ensureRiderSession();
  let res = await supabase.rpc(rpcName, params);
  if (res.error && (res.error.message?.includes('not a participant') || res.error.message?.includes('authenticated') || res.error.message?.includes('permission denied'))) {
    console.log(`[Calls] Session mismatch in ${rpcName}. Refreshing auth session and retrying...`);
    const reauthed = await ensureRiderSession(true);
    if (reauthed) {
      res = await supabase.rpc(rpcName, params);
    }
  }
  return res;
}

/**
 * Initiates an in-app WebRTC voice call to the customer for an active order.
 * Calls RPC 'call_ring(p_order_id)'.
 *
 * @param {string} orderId - UUID of the active order
 * @returns {Promise<Object>} The calls row in 'ringing' status
 */
export async function startOrderCall(orderId) {
  if (!orderId) throw new Error('Order ID is required to start a call.');

  const { data, error } = await runCallRpc('call_ring', {
    p_order_id: orderId,
  });

  if (error) {
    throw new Error(error.message || 'Could not place voice call.');
  }

  return data;
}

/**
 * Accepts an incoming call from the customer.
 *
 * @param {string} callId
 * @returns {Promise<Object>}
 */
export async function acceptCall(callId) {
  if (!callId) throw new Error('Call ID is required.');

  const { data, error } = await runCallRpc('call_accept', {
    p_call_id: callId,
  });

  if (error) {
    throw new Error(error.message || 'Could not accept call.');
  }

  return data;
}

/**
 * Declines an incoming call.
 *
 * @param {string} callId
 * @returns {Promise<Object>}
 */
export async function declineCall(callId) {
  if (!callId) throw new Error('Call ID is required.');

  const { data, error } = await runCallRpc('call_decline', {
    p_call_id: callId,
  });

  if (error) {
    throw new Error(error.message || 'Could not decline call.');
  }

  return data;
}

/**
 * Cancels a ringing call before the callee answers.
 *
 * @param {string} callId
 * @returns {Promise<Object>}
 */
export async function cancelCall(callId) {
  if (!callId) throw new Error('Call ID is required.');

  const { data, error } = await runCallRpc('call_cancel', {
    p_call_id: callId,
  });

  if (error) {
    throw new Error(error.message || 'Could not cancel call.');
  }

  return data;
}

/**
 * Reports that the call media path is successfully connected.
 *
 * @param {string} callId
 * @param {boolean} [relayUsed=false]
 * @returns {Promise<Object>}
 */
export async function markCallConnected(callId, relayUsed = false) {
  if (!callId) return null;

  const { data, error } = await runCallRpc('call_connected', {
    p_call_id: callId,
    p_relay_used: relayUsed,
  });

  if (error) {
    console.warn('[Calls] call_connected warning:', error.message);
  }

  return data;
}

/**
 * Ends/hangs up a call.
 *
 * @param {string} callId
 * @param {'hangup'|'failed'|'user_busy'|'declined'} [reason='hangup']
 * @returns {Promise<Object>}
 */
export async function hangupCall(callId, reason = 'hangup') {
  if (!callId) return null;

  const { data, error } = await runCallRpc('call_hangup', {
    p_call_id: callId,
    p_reason: reason,
  });

  if (error) {
    console.warn('[Calls] call_hangup warning:', error.message);
  }

  return data;
}

/**
 * Sends a WebRTC signal payload (offer, answer, ice, bye, renegotiate) to the call session.
 *
 * @param {string} callId
 * @param {'offer'|'answer'|'ice'|'bye'|'renegotiate'} kind
 * @param {Object} payload
 * @returns {Promise<number>}
 */
export async function sendCallSignal(callId, kind, payload) {
  if (!callId || !kind || !payload) return null;

  const { data, error } = await supabase.rpc('call_signal', {
    p_call_id: callId,
    p_kind: kind,
    p_payload: payload,
  });

  if (error) {
    throw new Error(error.message || 'Could not send call signal.');
  }

  return data;
}

/**
 * Fetches backlog of call signals for a call session.
 *
 * @param {string} callId
 * @returns {Promise<Array>}
 */
export async function fetchCallSignals(callId) {
  if (!callId) return [];

  const { data, error } = await supabase
    .from('call_signals')
    .select('*')
    .eq('call_id', callId)
    .order('created_at', { ascending: true });

  if (error) {
    console.warn('[Calls] fetchCallSignals error:', error.message);
    return [];
  }

  return data || [];
}

/**
 * Subscribes to real-time status changes of a specific call and incoming signals.
 *
 * @param {string} callId
 * @param {Object} callbacks
 * @param {Function} callbacks.onCallUpdate - (callRow) => void
 * @param {Function} callbacks.onSignal - (signalRow) => void
 * @returns {Function} cleanup unsubscribe callback
 */
export function subscribeToCall(callId, { onCallUpdate, onSignal }) {
  if (!callId) return () => {};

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
 *
 * @param {string} riderId - UUID of the rider
 * @param {Function} onIncomingCall - (callRow) => void
 * @returns {Function} cleanup callback
 */
export function subscribeToIncomingCalls(riderId, onIncomingCall) {
  if (!riderId) return () => {};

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
