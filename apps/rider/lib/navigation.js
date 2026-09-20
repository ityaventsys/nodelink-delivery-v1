import { Linking, Platform } from 'react-native';
import { getRoutePolyline } from './placesProxy';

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
  if (modifier === 'left' || modifier === 'sharp left') return 'arrow-back';
  if (modifier === 'right' || modifier === 'sharp right') return 'arrow-forward';
  if (modifier === 'slight left') return 'arrow-up-left';
  if (modifier === 'slight right') return 'arrow-up-right';
  if (modifier === 'uturn') return 'return-down-back';
  return 'arrow-up';
}

/**
 * Fetches driving route with full turn-by-turn steps using OSRM with Google Places proxy fallback.
 *
 * @param {{ latitude: number, longitude: number }} origin
 * @param {{ latitude: number, longitude: number }} destination
 * @returns {Promise<{ coordinates: Array<{ latitude: number, longitude: number }>, steps: Array<any>, distanceKm: string, durationMins: number }>}
 */
export async function fetchNavRoute(origin, destination) {
  if (!origin?.latitude || !destination?.latitude) {
    return { coordinates: [], steps: [], distanceKm: '0.0', durationMins: 0 };
  }

  // 1. High-accuracy turn-by-turn road route via OSRM
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${origin.longitude},${origin.latitude};${destination.longitude},${destination.latitude}?overview=full&geometries=geojson&steps=true`;
    const res = await fetch(url);
    const json = await res.json();

    if (json.code === 'Ok' && json.routes?.[0]?.geometry?.coordinates?.length > 0) {
      const route = json.routes[0];
      const coords = route.geometry.coordinates.map(([lng, lat]) => ({
        latitude: lat,
        longitude: lng,
      }));

      const rawSteps = route.legs?.[0]?.steps || [];
      const steps = rawSteps.map((s, idx) => {
        const isLast = idx === rawSteps.length - 1;
        const loc = s.maneuver?.location;
        return {
          id: `step-${idx}`,
          instruction: formatStepInstruction(s, isLast),
          distanceMeters: s.distance || 0,
          durationSeconds: s.duration || 0,
          modifier: s.maneuver?.modifier || 'straight',
          type: s.maneuver?.type || 'turn',
          location: loc ? { latitude: loc[1], longitude: loc[0] } : null,
        };
      });

      const distanceMeters = route.distance || 0;
      const durationSeconds = route.duration || 0;

      return {
        coordinates: coords,
        steps,
        distanceKm: (distanceMeters / 1000).toFixed(1),
        durationMins: Math.max(1, Math.round(durationSeconds / 60)),
      };
    }
  } catch (err) {
    console.warn('[Navigation] Turn-by-turn OSRM routing lookup error:', err.message);
  }

  // 2. Fallback: Google routes polyline from places-proxy
  try {
    const proxyResult = await getRoutePolyline(
      origin.latitude,
      origin.longitude,
      destination.latitude,
      destination.longitude
    );
    if (proxyResult?.coordinates?.length > 0) {
      const distanceKm = proxyResult.distanceMeters ? (proxyResult.distanceMeters / 1000).toFixed(1) : '0.0';
      const durationMins = proxyResult.durationSeconds ? Math.max(1, Math.round(proxyResult.durationSeconds / 60)) : 1;

      return {
        coordinates: proxyResult.coordinates,
        steps: [
          {
            id: 'step-0',
            instruction: 'Follow route to destination',
            distanceMeters: proxyResult.distanceMeters || 0,
            durationSeconds: proxyResult.durationSeconds || 0,
            modifier: 'straight',
            type: 'depart',
            location: origin,
          },
          {
            id: 'step-1',
            instruction: 'Arrive at destination',
            distanceMeters: 0,
            durationSeconds: 0,
            modifier: 'straight',
            type: 'arrive',
            location: destination,
          },
        ],
        distanceKm,
        durationMins,
      };
    }
  } catch (_) {}

  // 3. Direct line fallback
  return {
    coordinates: [origin, destination],
    steps: [
      {
        id: 'step-0',
        instruction: 'Head towards destination',
        distanceMeters: getMetersBetween(origin.latitude, origin.longitude, destination.latitude, destination.longitude),
        durationSeconds: 300,
        modifier: 'straight',
        type: 'depart',
        location: origin,
      },
    ],
    distanceKm: (getMetersBetween(origin.latitude, origin.longitude, destination.latitude, destination.longitude) / 1000).toFixed(1),
    durationMins: 5,
  };
}

/**
 * Calculates current active navigation step and remaining progress.
 *
 * @param {{ latitude: number, longitude: number }} riderLocation
 * @param {Array<any>} steps
 * @param {number} currentStepIndex
 * @param {{ latitude: number, longitude: number }} destination
 */
export function getNavigationProgress(riderLocation, steps, currentStepIndex, destination) {
  if (!riderLocation || !destination) {
    return {
      currentStepIndex: 0,
      activeStep: null,
      nextStep: null,
      distanceToNextMeters: 0,
      distanceToDestinationMeters: Infinity,
      isArrived: false,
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

  if (!steps || steps.length === 0) {
    return {
      currentStepIndex: 0,
      activeStep: null,
      nextStep: null,
      distanceToNextMeters: distToDest,
      distanceToDestinationMeters: distToDest,
      isArrived,
    };
  }

  let idx = Math.min(Math.max(0, currentStepIndex), steps.length - 1);
  const activeStep = steps[idx];

  // If active step has a maneuver location, check if rider passed it
  let distToNext = 0;
  if (activeStep?.location) {
    distToNext = getMetersBetween(
      riderLocation.latitude,
      riderLocation.longitude,
      activeStep.location.latitude,
      activeStep.location.longitude
    );

    // If within 30 meters of turn, automatically advance to next step
    if (distToNext <= 35 && idx < steps.length - 1) {
      idx += 1;
      distToNext = steps[idx]?.location
        ? getMetersBetween(
            riderLocation.latitude,
            riderLocation.longitude,
            steps[idx].location.latitude,
            steps[idx].location.longitude
          )
        : 0;
    }
  }

  return {
    currentStepIndex: idx,
    activeStep: steps[idx] || null,
    nextStep: steps[idx + 1] || null,
    distanceToNextMeters: distToNext,
    distanceToDestinationMeters: distToDest,
    isArrived,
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
