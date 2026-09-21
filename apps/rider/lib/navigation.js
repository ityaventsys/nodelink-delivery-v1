import { Linking, Platform } from 'react-native';
import { getNavigationRoute } from './placesProxy';

/**
 * Calculates distance in meters between two lat/lng coordinates (Haversine formula).
 */
export function getMetersBetween(lat1, lon1, lat2, lon2) {
  if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) return Infinity;
  const R = 6371000; // Earth radius in meters
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

/**
 * Formats maneuver distance into readable string (e.g. "80 m", "350 m", "1.4 km").
 */
export function formatManeuverDistance(meters) {
  if (meters == null || !Number.isFinite(meters)) return '—';
  if (meters < 1000) {
    return `${Math.round(meters)} m`;
  }
  return `${(meters / 1000).toFixed(1)} km`;
}

/**
 * Maps an OSRM step into a human-readable maneuver instruction.
 */
function formatStepInstruction(step, isLast) {
  if (isLast || step.maneuver?.type === 'arrive') {
    return 'Arrive at destination';
  }

  const type = step.maneuver?.type;
  const modifier = step.maneuver?.modifier;
  const street = step.name?.trim() || '';

  if (type === 'depart') {
    return street ? `Head towards ${street}` : 'Head towards route';
  }
  if (type === 'roundabout') {
    return street ? `At roundabout, exit onto ${street}` : 'Enter roundabout';
  }

  let action = 'Continue';
  if (modifier === 'left') action = 'Turn left';
  else if (modifier === 'right') action = 'Turn right';
  else if (modifier === 'slight left') action = 'Slight left';
  else if (modifier === 'slight right') action = 'Slight right';
  else if (modifier === 'sharp left') action = 'Sharp left';
  else if (modifier === 'sharp right') action = 'Sharp right';
  else if (modifier === 'uturn') action = 'Make a U-turn';
  else if (type === 'fork') action = modifier ? `Keep ${modifier}` : 'Take fork';

  return street ? `${action} onto ${street}` : action;
}

/**
 * Maps maneuver modifier to an Ionicons icon name.
 */
export function getManeuverIcon(modifier, type) {
  if (type === 'arrive') return 'flag';
  if (type === 'roundabout') return 'refresh-outline';
  if (type === 'merge') return 'git-merge';
  if (modifier === 'left' || modifier === 'sharp left') return 'arrow-back';
  if (modifier === 'right' || modifier === 'sharp right') return 'arrow-forward';
  if (modifier === 'slight left') return 'arrow-undo';
  if (modifier === 'slight right') return 'arrow-redo';
  if (modifier === 'uturn') return 'return-down-back';
  return 'arrow-up';
}

// Rider farther than this (or the fix's own accuracy, if worse) from the route
// line counts as off-route. Generous on purpose: every reroute is a billed
// Routes call, and urban GPS drifts 30-50 m routinely.
const OFF_ROUTE_METERS = 80;
// A fetched Google route is reused (remounts, re-opening the screen) for this
// long while the rider is still on it.
const ROUTE_CACHE_MAX_AGE_MS = 30 * 60 * 1000;
// A maneuver flips from "upcoming" to "done" this many meters before its
// exact point, so GPS noise at the junction can't leave the banner stuck.
const MANEUVER_PASS_METERS = 10;
// Local snap window: normally the rider is within this many meters ahead of
// their last snapped position; a wider search only happens if it finds nothing.
const SNAP_LOOKAHEAD_METERS = 750;

const METERS_PER_DEG = (Math.PI / 180) * 6371000;

/**
 * Nearest point on the route polyline within segments [fromSeg, toSeg).
 * Uses a local flat-earth projection around the rider, which is accurate to
 * well under a meter at the scale of a single road segment.
 */
function snapToPolyline(point, coords, cumulative, fromSeg, toSeg) {
  const ky = METERS_PER_DEG;
  const kx = METERS_PER_DEG * Math.cos((point.latitude * Math.PI) / 180);
  let best = null;

  for (let i = Math.max(0, fromSeg); i < Math.min(toSeg, coords.length - 1); i++) {
    const ax = (coords[i].longitude - point.longitude) * kx;
    const ay = (coords[i].latitude - point.latitude) * ky;
    const bx = (coords[i + 1].longitude - point.longitude) * kx;
    const by = (coords[i + 1].latitude - point.latitude) * ky;
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, (-ax * dx - ay * dy) / len2));
    const distance = Math.hypot(ax + t * dx, ay + t * dy);

    if (!best || distance < best.distance) {
      best = {
        segIndex: i,
        along: cumulative[i] + t * (cumulative[i + 1] - cumulative[i]),
        distance,
      };
    }
  }
  return best;
}

/**
 * Turns a polyline + raw maneuvers into a route the progress tracker can work
 * with: cumulative distance along the line, and for every step the distance
 * along the line at which its maneuver happens (`alongMeters`). Always ends
 * with an `arrive` step.
 *
 * @param {Array<{ latitude: number, longitude: number }>} coordinates
 * @param {Array<any>} rawSteps  steps with `location` = where the maneuver happens
 * @param {{ latitude: number, longitude: number }} destination
 */
function buildRoute(coordinates, rawSteps, destination) {
  const cumulative = [0];
  for (let i = 1; i < coordinates.length; i++) {
    cumulative.push(
      cumulative[i - 1] +
        getMetersBetween(
          coordinates[i - 1].latitude,
          coordinates[i - 1].longitude,
          coordinates[i].latitude,
          coordinates[i].longitude
        )
    );
  }
  const totalMeters = cumulative[cumulative.length - 1] || 0;

  const steps = rawSteps.filter((s) => s.type !== 'arrive');
  if (steps.length === 0) {
    steps.push({
      instruction: 'Head towards destination',
      distanceMeters: totalMeters,
      durationSeconds: 0,
      modifier: 'straight',
      type: 'depart',
      location: coordinates[0],
    });
  }
  steps.push({
    instruction: 'Arrive at destination',
    distanceMeters: 0,
    durationSeconds: 0,
    modifier: 'straight',
    type: 'arrive',
    location: destination || coordinates[coordinates.length - 1],
  });

  // Snap each maneuver onto the line, moving forward only so a route that
  // doubles back past an earlier turn can't reorder the steps.
  let searchFrom = 0;
  let lastAlong = 0;
  const builtSteps = steps.map((s, idx) => {
    let along;
    if (idx === 0) {
      along = 0;
    } else if (idx === steps.length - 1) {
      along = totalMeters;
    } else if (s.location) {
      const snap = snapToPolyline(s.location, coordinates, cumulative, searchFrom, coordinates.length);
      along = snap ? snap.along : lastAlong;
      if (snap) searchFrom = snap.segIndex;
    } else {
      along = lastAlong;
    }
    along = Math.max(along, lastAlong);
    lastAlong = along;
    return { ...s, id: `step-${idx}`, alongMeters: along };
  });

  return { coordinates, cumulative, totalMeters, steps: builtSteps };
}

/**
 * Maps a Google Routes maneuver enum to the modifier/type pair the HUD icon
 * mapping understands.
 */
function mapGoogleManeuver(maneuver) {
  switch (maneuver) {
    case 'TURN_LEFT': return { modifier: 'left', type: 'turn' };
    case 'TURN_RIGHT': return { modifier: 'right', type: 'turn' };
    case 'TURN_SLIGHT_LEFT': return { modifier: 'slight left', type: 'turn' };
    case 'TURN_SLIGHT_RIGHT': return { modifier: 'slight right', type: 'turn' };
    case 'TURN_SHARP_LEFT': return { modifier: 'sharp left', type: 'turn' };
    case 'TURN_SHARP_RIGHT': return { modifier: 'sharp right', type: 'turn' };
    case 'UTURN_LEFT':
    case 'UTURN_RIGHT': return { modifier: 'uturn', type: 'turn' };
    case 'RAMP_LEFT':
    case 'FORK_LEFT': return { modifier: 'slight left', type: 'fork' };
    case 'RAMP_RIGHT':
    case 'FORK_RIGHT': return { modifier: 'slight right', type: 'fork' };
    case 'ROUNDABOUT_LEFT': return { modifier: 'left', type: 'roundabout' };
    case 'ROUNDABOUT_RIGHT': return { modifier: 'right', type: 'roundabout' };
    case 'MERGE': return { modifier: 'straight', type: 'merge' };
    case 'DEPART': return { modifier: 'straight', type: 'depart' };
    default: return { modifier: 'straight', type: 'continue' };
  }
}

async function fetchGoogleRoute(origin, destination) {
  const res = await getNavigationRoute(
    origin.latitude,
    origin.longitude,
    destination.latitude,
    destination.longitude
  );
  if (res.error || res.coordinates.length < 2) return null;

  const rawSteps = res.steps.map((s) => ({
    ...mapGoogleManeuver(s.maneuver),
    instruction: s.instruction?.trim() || 'Continue',
    distanceMeters: s.distanceMeters || 0,
    durationSeconds: s.durationSeconds || 0,
    location:
      s.startLat != null && s.startLng != null ? { latitude: s.startLat, longitude: s.startLng } : null,
  }));

  return {
    route: buildRoute(res.coordinates, rawSteps, destination),
    distanceMeters: res.distanceMeters,
    durationSeconds: res.durationSeconds,
  };
}

async function fetchOsrmRoute(origin, destination) {
  const url = `https://router.project-osrm.org/route/v1/driving/${origin.longitude},${origin.latitude};${destination.longitude},${destination.latitude}?overview=full&geometries=geojson&steps=true`;
  const res = await fetch(url);
  const json = await res.json();
  if (json.code !== 'Ok' || !(json.routes?.[0]?.geometry?.coordinates?.length > 0)) return null;

  const osrmRoute = json.routes[0];
  const coords = osrmRoute.geometry.coordinates.map(([lng, lat]) => ({ latitude: lat, longitude: lng }));
  const osrmSteps = osrmRoute.legs?.[0]?.steps || [];
  const rawSteps = osrmSteps.map((s, idx) => {
    const isLast = idx === osrmSteps.length - 1;
    const loc = s.maneuver?.location;
    return {
      instruction: formatStepInstruction(s, isLast),
      distanceMeters: s.distance || 0,
      durationSeconds: s.duration || 0,
      modifier: s.maneuver?.modifier || 'straight',
      type: s.maneuver?.type || 'turn',
      location: loc ? { latitude: loc[1], longitude: loc[0] } : null,
    };
  });

  return {
    route: buildRoute(coords, rawSteps, destination),
    distanceMeters: osrmRoute.distance || 0,
    durationSeconds: osrmRoute.duration || 0,
  };
}

// One entry: the rider only ever navigates one leg at a time.
let routeCache = null;

function routeCacheKey(destination) {
  return `${destination.latitude.toFixed(5)},${destination.longitude.toFixed(5)}`;
}

function getReusableRoute(origin, destination) {
  if (!routeCache) return null;
  if (routeCache.key !== routeCacheKey(destination)) return null;
  if (Date.now() - routeCache.fetchedAt > ROUTE_CACHE_MAX_AGE_MS) return null;

  const { route } = routeCache.result;
  const snap = snapToPolyline(origin, route.coordinates, route.cumulative, 0, route.coordinates.length);
  return snap && snap.distance <= OFF_ROUTE_METERS ? routeCache.result : null;
}

/**
 * Fetches a driving route with turn-by-turn steps. Google (via the
 * places-proxy edge function) is the primary source so the maneuvers match
 * what Google Maps shows; OSRM is only a fallback for when the proxy is
 * unreachable or rate-limited, and a straight line is the last resort.
 *
 * Google results are cached: asking again for the same destination while the
 * rider is still on the cached route costs no API call. Pass `force` (reroute)
 * to skip the cache.
 *
 * `route` is what getNavigationProgress consumes; the remaining fields are
 * for drawing the line and the summary.
 *
 * @param {{ latitude: number, longitude: number }} origin
 * @param {{ latitude: number, longitude: number }} destination
 * @param {{ force?: boolean }} [options]
 */
export async function fetchNavRoute(origin, destination, { force = false } = {}) {
  if (!origin?.latitude || !destination?.latitude) {
    return { coordinates: [], steps: [], route: null, distanceKm: '0.0', durationMins: 0, source: 'none' };
  }

  if (!force) {
    const cached = getReusableRoute(origin, destination);
    if (cached) return { ...cached, cached: true };
  }

  const sources = [
    ['google', fetchGoogleRoute],
    ['osrm', fetchOsrmRoute],
  ];
  for (const [name, source] of sources) {
    try {
      const result = await source(origin, destination);
      if (result) {
        const { route } = result;
        const distanceMeters = result.distanceMeters || route.totalMeters;
        const durationSeconds = result.durationSeconds || 0;
        const built = {
          coordinates: route.coordinates,
          steps: route.steps,
          route,
          distanceKm: (distanceMeters / 1000).toFixed(1),
          durationMins: Math.max(1, Math.round(durationSeconds / 60)),
          source: name,
        };
        // Only cache Google: a fallback result should be retried against
        // Google next time, not pinned for half an hour.
        if (name === 'google') {
          routeCache = { key: routeCacheKey(destination), result: built, fetchedAt: Date.now() };
        }
        return built;
      }
    } catch (err) {
      console.warn(`[Navigation] ${name} route failed:`, err.message);
    }
  }

  // Direct line fallback
  const meters = getMetersBetween(origin.latitude, origin.longitude, destination.latitude, destination.longitude);
  const route = buildRoute([origin, destination], [], destination);
  return {
    coordinates: route.coordinates,
    steps: route.steps,
    route,
    distanceKm: (meters / 1000).toFixed(1),
    durationMins: 5,
    source: 'direct',
  };
}

/**
 * Where the rider is on the route and what the next maneuver is.
 *
 * Distances are measured along the route line (the rider is snapped onto it),
 * not straight-line, and the maneuver reported is the *upcoming* one — its
 * icon, instruction and distance — the way Google Maps does.
 *
 * @param {{ latitude: number, longitude: number, accuracy?: number }} riderLocation
 * @param {ReturnType<typeof buildRoute> | null} route
 * @param {{ segIndex: number, alongMeters: number } | null} prev  progress from the previous fix
 * @param {{ latitude: number, longitude: number }} destination
 */
export function getNavigationProgress(riderLocation, route, prev, destination) {
  if (!riderLocation || !destination) {
    return {
      currentStepIndex: 0,
      activeStep: null,
      nextStep: null,
      distanceToNextMeters: 0,
      distanceToDestinationMeters: Infinity,
      remainingMeters: null,
      isArrived: false,
      isOffRoute: false,
      offRouteMeters: 0,
      segIndex: 0,
      alongMeters: 0,
    };
  }

  const distToDest = getMetersBetween(
    riderLocation.latitude,
    riderLocation.longitude,
    destination.latitude,
    destination.longitude
  );

  // Within 80 meters of destination counts as arrived
  const isArrived = distToDest <= 80;

  if (!route || route.steps.length === 0 || route.coordinates.length < 2) {
    return {
      currentStepIndex: 0,
      activeStep: null,
      nextStep: null,
      distanceToNextMeters: distToDest,
      distanceToDestinationMeters: distToDest,
      remainingMeters: null,
      isArrived,
      isOffRoute: false,
      offRouteMeters: 0,
      segIndex: 0,
      alongMeters: 0,
    };
  }

  const { coordinates, cumulative, totalMeters, steps } = route;
  const offRouteLimit = Math.max(OFF_ROUTE_METERS, riderLocation.accuracy || 0);

  // Snap: search just ahead of the last position first (cheap, and immune to
  // the route crossing itself), widening to the whole line only if that misses.
  const prevSeg = prev?.segIndex ?? 0;
  const prevAlong = prev?.alongMeters ?? 0;
  let windowEnd = prevSeg;
  while (windowEnd < coordinates.length - 1 && cumulative[windowEnd] < prevAlong + SNAP_LOOKAHEAD_METERS) {
    windowEnd++;
  }
  let snap = snapToPolyline(riderLocation, coordinates, cumulative, prevSeg - 2, windowEnd + 1);
  if (snap) {
    // Never slide backwards along the route on GPS jitter.
    snap = { ...snap, along: Math.max(snap.along, prevAlong) };
  }
  if (!snap || snap.distance > offRouteLimit) {
    const full = snapToPolyline(riderLocation, coordinates, cumulative, 0, coordinates.length);
    if (full && (!snap || full.distance < snap.distance)) snap = full;
  }

  const along = snap.along;
  const isOffRoute = snap.distance > offRouteLimit;

  // Upcoming maneuver = first step (after the depart step) still ahead of the rider.
  let upcomingIdx = Math.min(1, steps.length - 1);
  while (upcomingIdx < steps.length - 1 && steps[upcomingIdx].alongMeters - along <= MANEUVER_PASS_METERS) {
    upcomingIdx++;
  }

  return {
    currentStepIndex: Math.max(0, upcomingIdx - 1),
    activeStep: steps[upcomingIdx] || null,
    nextStep: steps[upcomingIdx + 1] || null,
    distanceToNextMeters: Math.max(0, steps[upcomingIdx].alongMeters - along),
    distanceToDestinationMeters: distToDest,
    remainingMeters: Math.max(0, totalMeters - along),
    isArrived,
    isOffRoute,
    offRouteMeters: snap.distance,
    segIndex: snap.segIndex,
    alongMeters: along,
  };
}

/**
 * Hands the trip over to Google Maps turn-by-turn (voice guidance, lane
 * guidance, alternate routes), starting from the rider's current position.
 * Falls back to the Google Maps web link, which opens the app when installed
 * and the browser otherwise.
 */
export function openExternalNavigation(lat, lng) {
  if (lat == null || lng == null) return;
  const webUrl = `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`;
  const nativeUrl = Platform.select({
    // Opens Google Maps straight into navigation mode.
    android: `google.navigation:q=${lat},${lng}&mode=d`,
    ios: `comgooglemaps://?daddr=${lat},${lng}&directionsmode=driving`,
  });

  // No canOpenURL pre-check: on Android 11+ / iOS it needs manifest/plist
  // declarations and reports false even when Google Maps is installed.
  Linking.openURL(nativeUrl).catch(() => Linking.openURL(webUrl).catch(() => {}));
}
