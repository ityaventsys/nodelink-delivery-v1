import { supabase } from '../supabaseClient';
import { ICE_URL } from '../calls';

// TURN/STUN credentials for a call. The portal's route
// (`EXPO_PUBLIC_RTC_ICE_URL`) mints short-lived Cloudflare Realtime TURN creds
// per authenticated caller; we send the user's Supabase access token so it can
// authorise. Creds carry a ~1h TTL — re-fetch on a long call before an ICE
// restart (spec §3).
//
// Method: the spec disagreed with itself (§1 said POST, §3 diagram + §4.4 said
// GET) and the deployed route has 405'd on POST. So we try `ICE_METHOD` first
// and, on a 405 ("wrong verb"), retry with the other one — works either way.
const ICE_METHOD = 'GET';

// Last-resort fallback so a call can still attempt a direct P2P connection if
// the credential route is unreachable. Public STUN only — NO TURN relay, so a
// call that can't punch through NAT will fail to get audio.
const FALLBACK_ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

function fetchIce(method, token) {
  return fetch(ICE_URL, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
      ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
    },
    body: method === 'POST' ? '{}' : undefined,
  });
}

/**
 * @returns {Promise<{ iceServers: RTCIceServer[], fromFallback: boolean }>}
 */
export async function getIceServers() {
  if (!ICE_URL) {
    console.warn('[rtc/ice] EXPO_PUBLIC_RTC_ICE_URL not set — public STUN only, no relay');
    return { iceServers: FALLBACK_ICE_SERVERS, fromFallback: true };
  }

  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const token = session?.access_token;
    if (!token) throw new Error('no session');

    let res = await fetchIce(ICE_METHOD, token);
    if (res.status === 405) {
      const other = ICE_METHOD === 'POST' ? 'GET' : 'POST';
      console.warn(`[rtc/ice] ${ICE_METHOD} → 405, retrying ${other}`);
      res = await fetchIce(other, token);
    }
    if (!res.ok) throw new Error(`ice route ${res.status}`);

    const body = await res.json();
    // Accept either { iceServers: [...] } (RTCConfiguration) or a bare array.
    const iceServers = Array.isArray(body) ? body : body?.iceServers;
    if (!Array.isArray(iceServers) || iceServers.length === 0) {
      throw new Error('ice route returned no servers');
    }
    return { iceServers, fromFallback: false };
  } catch (e) {
    console.warn('[rtc/ice] falling back to public STUN (no relay):', e?.message || e);
    return { iceServers: FALLBACK_ICE_SERVERS, fromFallback: true };
  }
}
