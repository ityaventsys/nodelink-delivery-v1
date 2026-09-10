import { supabase } from './supabaseClient';

function requireRiderId(riderSession) {
  if (!riderSession?.riderId) {
    throw new Error('Your rider profile is not linked yet. Please contact support.');
  }
  return riderSession.riderId;
}

export async function checkIn(riderSession, nodeId, lat, lng) {
  // 1. Try new no-p_rider_id overload (authenticated session)
  if (lat != null && lng != null) {
    try {
      const { data, error } = await supabase.rpc('rider_self_check_in', {
        p_lat: lat,
        p_lng: lng,
      });
      if (!error) return data;
    } catch (_) {}
  }

  try {
    const { data, error } = await supabase.rpc('rider_check_in', {
      p_node_id: nodeId,
      p_agent_id: null,
    });
    if (!error) return data;
  } catch (_) {}

  // 2. Legacy fallback with p_rider_id
  const riderId = riderSession?.riderId;
  if (riderId) {
    const { data, error } = await supabase.rpc('rider_check_in', {
      p_rider_id: riderId,
      p_node_id: nodeId,
      p_agent_id: null,
    });
    if (error) throw error;
    return data;
  }

  throw new Error('Could not check in to node.');
}

export async function checkOut(riderSession) {
  // 1. Try new no-p_rider_id overload (authenticated session)
  try {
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
  } catch (_) {}

  // 2. Legacy fallback with p_rider_id
  const riderId = riderSession?.riderId;
  if (riderId) {
    const { data, error } = await supabase.rpc('rider_exit_node', {
      p_rider_id: riderId,
      p_exit_status: 'checked_out',
      p_order_id: null,
      p_agent_id: null,
      p_note: null,
    });
    if (error) {
      const msg = (error.message || '').toLowerCase();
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
    return data;
  }

  return { ok: true, alreadyClosed: true };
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
