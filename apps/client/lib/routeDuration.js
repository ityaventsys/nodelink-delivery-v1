import { getRouteDuration } from './placesProxy';

/**
 * Road-time estimate for quote_price()'s p_duration_seconds, with a safe
 * fallback to 0 on any failure. 0 is a portal-confirmed valid value, not a
 * guess: route-matched quotes (TIER 1/2) ignore duration entirely, and the
 * TIER 3 fallback's time term just comes out as 0 — so a flaky directions
 * call degrades pricing accuracy slightly, it never blocks a quote.
 *
 * @returns {Promise<number>} whole seconds, >= 0
 */
export async function estimateDurationSeconds(originLat, originLng, destLat, destLng) {
  const seconds = await routeDurationSecondsOrNull(originLat, originLng, destLat, destLng);
  return seconds ?? 0;
}

/**
 * Same Directions lookup, but null on failure instead of 0 — for
 * quote_delivery_options()/create_order()'s p_route_mins, where null makes
 * the server estimate drive time from straight-line distance. 0 there would
 * read as "no drive at all" (only floored by the server's 100 km/h check).
 *
 * @returns {Promise<number|null>} whole seconds, or null
 */
export async function routeDurationSecondsOrNull(originLat, originLng, destLat, destLng) {
  const { durationSeconds } = await getRouteDuration(originLat, originLng, destLat, destLng);
  return Number.isFinite(durationSeconds) && durationSeconds >= 0 ? durationSeconds : null;
}

/** Directions seconds → create_order()'s p_route_mins (rounded up, per spec). */
export function routeMinsFromSeconds(seconds) {
  return Number.isFinite(seconds) ? Math.ceil(seconds / 60) : null;
}
