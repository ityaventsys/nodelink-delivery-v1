import { supabase } from './supabaseClient';
import { decodePolyline } from './polyline';

function randomToken() {
  // Good enough for a client-side session token (billing grouping only,
  // not a security credential) — avoids pulling in a UUID dependency for
  // one throwaway string per search session.
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/**
 * Starts a new autocomplete "session" for billing purposes — call once when
 * the user starts a fresh search, reuse the same token for every keystroke
 * and the final details() call, then start a new one for the next search.
 */
export function newSessionToken() {
  return randomToken();
}

/**
 * @param {string} input
 * @param {string} sessionToken
 * @returns {Promise<{ suggestions: {placeId: string, mainText: string, secondaryText: string}[], error: string|null }>}
 */
export async function autocompletePlaces(input, sessionToken) {
  const { data, error } = await supabase.functions.invoke('places-proxy', {
    body: { action: 'autocomplete', input, sessionToken },
  });
  if (error) {
    return { suggestions: [], error: error.message ?? 'Search failed' };
  }
  return { suggestions: data?.suggestions ?? [], error: null };
}

/**
 * @param {string} placeId
 * @param {string} sessionToken
 * @returns {Promise<{ formattedAddress: string|null, latitude: number|null, longitude: number|null, city: string|null, error: string|null }>}
 */
export async function getPlaceDetails(placeId, sessionToken) {
  const { data, error } = await supabase.functions.invoke('places-proxy', {
    body: { action: 'details', placeId, sessionToken },
  });
  if (error) {
    return { formattedAddress: null, latitude: null, longitude: null, city: null, error: error.message ?? 'Could not get place details' };
  }
  return { ...data, error: null };
}

/**
 * Road-time estimate for the pickup-node → dropoff leg, for quote_price()'s
 * p_duration_seconds. Best-effort — callers should fall back to 0 on error
 * rather than block pricing on it (the portal's guide confirms 0 is a safe,
 * documented fallback: route-matched quotes ignore duration entirely, and
 * the fallback tier's time term just comes out as 0).
 *
 * @returns {Promise<{ durationSeconds: number|null, distanceMeters: number|null, error: string|null }>}
 */
export async function getRouteDuration(originLat, originLng, destLat, destLng) {
  const { data, error } = await supabase.functions.invoke('places-proxy', {
    body: { action: 'directions', originLat, originLng, destLat, destLng },
  });
  if (error) {
    return { durationSeconds: null, distanceMeters: null, error: error.message ?? 'Could not get route duration' };
  }
  return { ...data, error: null };
}

/**
 * Best-effort locality/neighbourhood string for a dropoff point (e.g.
 * "Mpape, Abuja"), for create_order()'s optional p_dropoff_zone. Nullable by
 * design — callers should just omit p_dropoff_zone on any error rather than
 * block order creation on it (see portal's delivery-options/zones spec, §3).
 *
 * @returns {Promise<{ zone: string|null, error: string|null }>}
 */
export async function reverseGeocodeZone(lat, lng) {
  const { data, error } = await supabase.functions.invoke('places-proxy', {
    body: { action: 'reverse-geocode', lat, lng },
  });
  if (error) {
    return { zone: null, error: error.message ?? 'Could not resolve dropoff zone' };
  }
  return { zone: data?.zone ?? null, error: data?.ok === false ? data?.error ?? null : null };
}

/**
 * Road-following route geometry for the pickup → dropoff leg, for drawing an
 * actual routed line on a map (track-order.js) rather than a straight geodesic.
 * Same `directions` action / proxy as getRouteDuration — just also reads back
 * the encoded polyline. Best-effort: callers should fall back to a straight
 * two-point line when `coordinates` comes back empty.
 *
 * @returns {Promise<{ coordinates: {latitude: number, longitude: number}[], distanceMeters: number|null, durationSeconds: number|null, error: string|null }>}
 */
export async function getRoutePolyline(originLat, originLng, destLat, destLng) {
  const { data, error } = await supabase.functions.invoke('places-proxy', {
    body: { action: 'directions', originLat, originLng, destLat, destLng },
  });
  if (error) {
    return { coordinates: [], distanceMeters: null, durationSeconds: null, error: error.message ?? 'Could not get route' };
  }
  return {
    coordinates: decodePolyline(data?.encodedPolyline),
    distanceMeters: data?.distanceMeters ?? null,
    durationSeconds: data?.durationSeconds ?? null,
    error: null,
  };
}

/**
 * Google turn-by-turn route (polyline + maneuver steps) for the rider's
 * in-app navigation. Separate proxy action from getRoutePolyline because
 * requesting steps bills at a higher Routes tier.
 *
 * @returns {Promise<{ coordinates: {latitude: number, longitude: number}[], steps: Array<{maneuver: string|null, instruction: string|null, distanceMeters: number, durationSeconds: number, startLat: number|null, startLng: number|null}>, distanceMeters: number|null, durationSeconds: number|null, error: string|null }>}
 */
export async function getNavigationRoute(originLat, originLng, destLat, destLng) {
  const { data, error } = await supabase.functions.invoke('places-proxy', {
    body: { action: 'navigation-route', originLat, originLng, destLat, destLng },
  });
  if (error || !data?.encodedPolyline) {
    return {
      coordinates: [],
      steps: [],
      distanceMeters: null,
      durationSeconds: null,
      error: error?.message ?? data?.error ?? 'Could not get navigation route',
    };
  }
  return {
    coordinates: decodePolyline(data.encodedPolyline),
    steps: data.steps ?? [],
    distanceMeters: data.distanceMeters ?? null,
    durationSeconds: data.durationSeconds ?? null,
    error: null,
  };
}
