import { supabase } from '../supabaseClient';
import { ICE_URL } from '../calls';

// TURN/STUN credentials for a call. The portal's route
// (`EXPO_PUBLIC_RTC_ICE_URL`) mints short-lived Cloudflare Realtime TURN creds
// per authenticated caller; we send the user's Supabase access token so it can
// authorise. Creds carry a ~1h TTL — re-fetch on a long call before an ICE
// restart (spec §3).
//
// Method: POST — confirmed by the portal reply 2026-09-10 ("Fetch ICE servers:
// POST <portal>/api/rtc/ice with the Supabase bearer token"). The earlier spec
// was self-contradictory (§4.4/diagram said GET, §1 said POST).
const ICE_METHOD = 'POST';

// Last-resort fallback so a call can still attempt a direct P2P connection if
// the credential route is unreachable. Public STUN only — no relay.
const FALLBACK_ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

/**
 * @returns {Promise<{ iceServers: RTCIceServer[], fromFallback: boolean }>}
 */
export async function getIceServers() {
  if (!ICE_URL) {
    console.warn('[rtc/ice] EXPO_PUBLIC_RTC_ICE_URL not set — using public STUN only');
    return { iceServers: FALLBACK_ICE_SERVERS, fromFallback: true };
  }

  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const token = session?.access_token;
    if (!token) throw new Error('no session');

    const res = await fetch(ICE_URL, {
      method: ICE_METHOD,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: ICE_METHOD === 'POST' ? '{}' : undefined,
    });
    if (!res.ok) throw new Error(`ice route ${res.status}`);

    const body = await res.json();
    // Accept either { iceServers: [...] } (RTCConfiguration) or a bare array.
    const iceServers = Array.isArray(body) ? body : body?.iceServers;
    if (!Array.isArray(iceServers) || iceServers.length === 0) {
      throw new Error('ice route returned no servers');
    }
    return { iceServers, fromFallback: false };
  } catch (e) {
    console.warn('[rtc/ice] falling back to public STUN:', e?.message || e);
    return { iceServers: FALLBACK_ICE_SERVERS, fromFallback: true };
  }
}
