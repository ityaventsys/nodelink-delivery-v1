import { supabase } from './supabaseClient';

export async function checkIn(riderSession, nodeId, lat, lng) {
  // rider_check_in(p_rider_id, …) is now service-role only (the portal's
  // node-agent screen) — a rider session can't call it, and the unguarded
  // legacy fallback got around the node geofence. rider_self_check_in
  // (p_lat, p_lng only) is the only path left for the app.
  if (lat == null || lng == null) {
    throw new Error('Could not check in to node: location is required.');
  }

  const { data, error } = await supabase.rpc('rider_self_check_in', {
    p_lat: lat,
    p_lng: lng,
  });
  if (error) throw error;
  return data;
}

export async function checkOut(riderSession) {
  // rider_exit_node(p_rider_id, …) is now service-role only (the portal's
  // node-agent screen) — a rider session can't call it, so the legacy
  // fallback below was dead weight. The no-p_rider_id overload (authenticated
  // session) is the only path.
  const { data, error } = await supabase.rpc('rider_exit_node', {
    p_exit_status: 'checked_out',
    p_order_id: null,
    p_agent_id: null,
    p_note: null,
  });
  if (!error) return data;

  const msg = (error?.message || '').toLowerCase();
  if (
    msg.includes('not active') ||
    msg.includes('no active') ||
    msg.includes('has not active') ||
    msg.includes('presence to close')
  ) {
    return { ok: true, alreadyClosed: true };
  }
  throw error;
}

/**
 * Pings current rider GPS coordinates to the server via the session-based
 * 'rider_location_ping(p_lat, p_lng)' RPC. Updates rider_node_presence last_seen
 * and service node proximity.
 *
 * @param {number} lat - Latitude
 * @param {number} lng - Longitude
 * @returns {Promise<Object|null>}
 */
export async function pingLocation(lat, lng) {
  if (lat == null || lng == null) return null;
  try {
    const { data, error } = await supabase.rpc('rider_location_ping', {
      p_lat: Number(lat),
      p_lng: Number(lng),
    });
    if (!error) return data;
  } catch (_) {}
  return null;
}
