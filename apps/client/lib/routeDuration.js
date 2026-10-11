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

const wholeOrNull = (n) => (Number.isFinite(n) && n >= 0 ? Math.round(n) : null);

/**
 * One route lookup for a quote (portal 0092, 0110): pickup position →
 * drop-off, giving the three values quote_price() is charged on. Retried once; anything
 * still missing comes back null — never 0 — so the server falls back to the
 * straight line × 1.3 instead of charging nothing for it.
 *
 * `durationSeconds` is the drive time WITHOUT traffic (route rules and the
 * Scheduled price are judged on it); `trafficSeconds` is the time in current
 * traffic. Look this up once and reuse it on every screen: traffic moves
 * minute to minute, and a second lookup would change the price.
 *
 * @returns {Promise<{ durationSeconds: number|null, distanceMeters: number|null, trafficSeconds: number|null }>}
 */
export async function lookupQuoteRoute(originLat, originLng, destLat, destLng) {
  let res = await getRouteDuration(originLat, originLng, destLat, destLng, { traffic: true });
  if (res.error || !Number.isFinite(res.durationSeconds)) {
    res = await getRouteDuration(originLat, originLng, destLat, destLng, { traffic: true });
  }
  return {
    durationSeconds: wholeOrNull(res.durationSeconds),
    distanceMeters: wholeOrNull(res.distanceMeters),
    trafficSeconds: wholeOrNull(res.trafficDurationSeconds),
  };
}

/** True when the draft has a pickup position to measure the trip from. */
export function hasPickupPosition(draft) {
  return draft.pickupLat != null && draft.pickupLng != null;
}

/**
 * Where the quoted route starts (portal 0110): the pickup position. The node
 * centre only when there is no pickup position, which is also when
 * pickupPositionArgs() sends nothing and the server measures from the node.
 */
export function quoteRouteOrigin(draft) {
  return hasPickupPosition(draft)
    ? { lat: draft.pickupLat, lng: draft.pickupLng }
    : { lat: draft.nodeLat, lng: draft.nodeLng };
}

/**
 * p_pickup_lat/p_pickup_lng for every quote function (portal 0110), so the
 * trip is priced pickup position → drop-off. Both or neither: the server
 * refuses one alone.
 */
export function pickupPositionArgs(draft) {
  return hasPickupPosition(draft)
    ? { p_pickup_lat: draft.pickupLat, p_pickup_lng: draft.pickupLng }
    : {};
}

/**
 * create_order()'s p_priced_from_pickup (portal 0110). Sent exactly when the
 * quotes were given the pickup position; a mismatch is refused.
 */
export function createOrderPricedFromPickupArg(draft) {
  return hasPickupPosition(draft) ? { p_priced_from_pickup: true } : {};
}

/**
 * quote_price()/quote_price_details() arguments for an Instant quote, built
 * the same way on Dropoff and Confirm so both screens get the same price.
 */
export function instantQuoteArgs(draft, weightKg) {
  return {
    p_pickup_node_id: draft.nodeId,
    ...pickupPositionArgs(draft),
    p_dropoff_lat: draft.dropoffLat,
    p_dropoff_lng: draft.dropoffLng,
    p_package_weight_kg: weightKg,
    // 0 = "no drive time": the server then estimates it (40 km/h over the
    // straight line × 1.3, portal 0093). 0 rather than null, which raised
    // before 0093.
    p_duration_seconds: draft.routeDurationSeconds ?? 0,
    p_dropoff_city: draft.dropoffCity || null,
    p_length_cm: null,
    p_width_cm: null,
    p_height_cm: null,
    p_vehicle_type: draft.vehicleType || 'BIKE',
    p_distance_meters: draft.routeDistanceMeters ?? null,
    p_traffic_duration_seconds: draft.routeTrafficSeconds ?? null,
  };
}

/**
 * The trip arguments quote_scheduled_price()/quote_same_day_price()/
 * quote_standard_price() need to charge for distance (portal 0104). Without
 * them the server prices no distance at all and create_order() then refuses
 * the order. The road distance is left out when the lookup failed, so the
 * server charges on the straight line × 1.3 instead.
 */
export function distanceQuoteArgs(draft) {
  return {
    p_pickup_node_id: draft.nodeId,
    ...pickupPositionArgs(draft),
    p_dropoff_lat: draft.dropoffLat,
    p_dropoff_lng: draft.dropoffLng,
    ...createOrderDistanceArg(draft),
  };
}

/** create_order()'s p_distance_meters — the SAME number the quote was given. */
export function createOrderDistanceArg(draft) {
  return draft.routeDistanceMeters != null ? { p_distance_meters: draft.routeDistanceMeters } : {};
}

/**
 * True when an Instant price is an estimate, probably lower than a rider
 * expects: the road route couldn't be measured (charged on the straight
 * line), or the server had to estimate the drive time itself because it got
 * none (portal 0093, `time_estimated`). Not when the minimum fare set the price.
 */
export function isEstimatedQuote(details) {
  if (!details || details.minimum_fare_applied !== false) return false;
  return details.distance_basis === 'straight_line' || details.time_estimated === true;
}
