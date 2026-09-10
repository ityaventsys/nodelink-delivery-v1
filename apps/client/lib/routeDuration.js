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
  const { durationSeconds } = await getRouteDuration(originLat, originLng, destLat, destLng);
  return Number.isFinite(durationSeconds) && durationSeconds >= 0 ? durationSeconds : 0;
}
