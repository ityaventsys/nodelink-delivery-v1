import { supabase } from './supabaseClient';

// Supabase side of voice calls (portal migration 0033). Same shape as
// lib/chat.js: writes go through SECURITY DEFINER RPCs only, reads are direct
// selects that RLS scopes to the caller (participant of the call). Every
// function returns `{ data, error }` with a friendly string error.
//
// The state machine + vocabulary (CALL_STATUS, SIGNAL_KIND, callReducer) live
// in @nodelink/shared/calls — this file is only the network layer.

// The portal hands us the full URL of its TURN-credential route. Read once.
export const ICE_URL = process.env.EXPO_PUBLIC_RTC_ICE_URL || null;

// Defensive unwrap — PostgREST's wrapping for composite-returning functions
// isn't worth gambling on (same lesson as create_order / nearby_service_node).
const one = (data) => (Array.isArray(data) ? data[0] : data);

function wrap(res, fallback) {
  if (res.error) return { data: null, error: res.error.message || fallback };
  return { data: one(res.data), error: null };
}

// --- RPCs (writes) --------------------------------------------------------

/** Create the `ringing` row for an active order. Either participant may call. */
export async function callRing(orderId) {
  return wrap(
    await supabase.rpc('call_ring', { p_order_id: orderId }),
    'Could not start the call.'
  );
}

/** Callee: ringing → accepted. */
export async function callAccept(callId) {
  return wrap(await supabase.rpc('call_accept', { p_call_id: callId }), 'Could not accept the call.');
}

/** Callee: ringing → declined. */
export async function callDecline(callId) {
  return wrap(await supabase.rpc('call_decline', { p_call_id: callId }), 'Could not decline the call.');
}

/** Caller: ringing → canceled. Passes p_reason to resolve PostgREST overload */
export async function callCancel(callId, reason = 'canceled') {
  let res = await supabase.rpc('call_cancel', { p_call_id: callId, p_reason: reason });
  if (res.error && res.error.message?.includes('Could not choose the best candidate')) {
    res = await supabase.rpc('call_cancel', { p_call_id: callId });
  }
  if (res.error) {
    res = await supabase.rpc('call_hangup', { p_call_id: callId, p_reason: reason });
  }
  return wrap(res, 'Could not cancel the call.');
}

/** Either side, on pc.connectionState === 'connected'. */
export async function callConnected(callId, relayUsed) {
  return wrap(
    await supabase.rpc('call_connected', { p_call_id: callId, p_relay_used: !!relayUsed }),
    'Could not mark the call connected.'
  );
}

/** Either side. Idempotent server-side. `reason` is free text for the audit row. */
export async function callHangup(callId, reason = 'hangup') {
  return wrap(
    await supabase.rpc('call_hangup', { p_call_id: callId, p_reason: reason }),
    'Could not end the call.'
  );
}

/** Append one signaling row (offer / answer / ice / bye / renegotiate). */
export async function sendSignal(callId, kind, payload) {
  return wrap(
    await supabase.rpc('call_signal', { p_call_id: callId, p_kind: kind, p_payload: payload ?? {} }),
    'Signaling failed.'
  );
}

/**
 * Push-token registration (portal migration 0033). No-op-safe: called on
 * launch and on token refresh. The client app has no FCM/APNs yet, so this is
 * wired for the later native push work — `kind: 'expo'` for now.
 */
export async function registerDeviceToken({ token, platform, kind = 'expo', app = 'client' }) {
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
  const res = await supabase.from('calls').select('*').eq('id', callId).maybeSingle();
  if (res.error) return { data: null, error: res.error.message };
  return { data: res.data, error: null };
}

/**
 * The order's assigned rider (portal migration 0034). Array of 0/1 row:
 * `rider_id`, `name` (nullable — fall back to "Your rider"), `bike_make`,
 * `bike_model`, `plate_number`, `service_node_id`, `status`. Returns a row
 * only while the order is `assigned` / `picked_up` / `in_transit`. No phone
 * number by design — contact is the in-app call.
 */
export async function fetchAssignedRider(orderId) {
  if (!orderId) return { data: null, error: 'No order.' };
  return wrap(
    await supabase.rpc('order_assigned_rider', { p_order_id: orderId }),
    'Could not load rider details.'
  );
}

/**
 * Signaling backlog / delta for a call, ascending by id. Pass the last id you
 * applied as `sinceId` to fetch only newer rows (reconnect path, spec §3).
 */
export async function fetchSignals(callId, sinceId = 0) {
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
