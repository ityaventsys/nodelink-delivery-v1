/**
 * Navigation bearing and route alignment utilities for NodeLink.
 * Calculates compass bearings along routes, movement vectors, and selects vehicle pin assets.
 */

/**
 * Calculates initial compass bearing (0-360) from point A to point B.
 * 0° = North, 90° = East, 180° = South, 270° = West.
 */
export function calculateBearing(lat1, lon1, lat2, lon2) {
  if (
    typeof lat1 !== 'number' ||
    typeof lon1 !== 'number' ||
    typeof lat2 !== 'number' ||
    typeof lon2 !== 'number'
  ) {
    return 0;
  }

  const toRad = (deg) => (deg * Math.PI) / 180;
  const toDeg = (rad) => (rad * 180) / Math.PI;

  const rLat1 = toRad(lat1);
  const rLat2 = toRad(lat2);
  const dLon = toRad(lon2 - lon1);

  const y = Math.sin(dLon) * Math.cos(rLat2);
  const x =
    Math.cos(rLat1) * Math.sin(rLat2) -
    Math.sin(rLat1) * Math.cos(rLat2) * Math.cos(dLon);

  const brng = toDeg(Math.atan2(y, x));
  return (brng + 360) % 360;
}

/**
 * Calculates approximate squared distance in degrees between two coordinates.
 */
function distSq(c1, c2) {
  const dLat = c1.latitude - c2.latitude;
  const dLng = c1.longitude - c2.longitude;
  return dLat * dLat + dLng * dLng;
}

/**
 * Finds the upcoming road segment heading along the route polyline closest to the vehicle.
 * Ensures the vehicle marker is directly facing along the road path ahead!
 *
 * @param {{ latitude: number, longitude: number }} currentCoords
 * @param {Array<{ latitude: number, longitude: number }>} routeCoordinates
 * @returns {number|null} Bearing in degrees (0-360) or null if route is empty/invalid
 */
export function getBearingAlongRoute(currentCoords, routeCoordinates) {
  if (!currentCoords || !Array.isArray(routeCoordinates) || routeCoordinates.length < 2) {
    return null;
  }

  // Find the closest point index on the polyline
  let closestIdx = 0;
  let minDistance = Infinity;

  for (let i = 0; i < routeCoordinates.length; i++) {
    const pt = routeCoordinates[i];
    if (!pt || typeof pt.latitude !== 'number' || typeof pt.longitude !== 'number') continue;
    const d = distSq(currentCoords, pt);
    if (d < minDistance) {
      minDistance = d;
      closestIdx = i;
    }
  }

  // Determine segment to look ahead along the road
  let fromPt;
  let toPt;

  if (closestIdx < routeCoordinates.length - 1) {
    fromPt = routeCoordinates[closestIdx];
    // Look ahead 1 to 2 segments if available for smoother road trajectory
    const lookAheadIdx = Math.min(closestIdx + 1, routeCoordinates.length - 1);
    toPt = routeCoordinates[lookAheadIdx];
  } else if (closestIdx > 0) {
    // At the end of the route, use incoming segment
    fromPt = routeCoordinates[closestIdx - 1];
    toPt = routeCoordinates[closestIdx];
  } else {
    return null;
  }

  return calculateBearing(
    fromPt.latitude,
    fromPt.longitude,
    toPt.latitude,
    toPt.longitude
  );
}

/**
 * Computes bearing between two sequential GPS positions if movement exceeds minDistanceMeters.
 */
export function getBearingBetweenCoords(prevCoords, currentCoords, minDistanceMeters = 2) {
  if (!prevCoords || !currentCoords) return null;
  const dLat = currentCoords.latitude - prevCoords.latitude;
  const dLng = currentCoords.longitude - prevCoords.longitude;
  // Approximate distance in meters: ~111,320m per degree latitude
  const latMeters = dLat * 111320;
  const lngMeters = dLng * 111320 * Math.cos((currentCoords.latitude * Math.PI) / 180);
  const distance = Math.sqrt(latMeters * latMeters + lngMeters * lngMeters);

  if (distance >= minDistanceMeters) {
    return calculateBearing(
      prevCoords.latitude,
      prevCoords.longitude,
      currentCoords.latitude,
      currentCoords.longitude
    );
  }
  return null;
}

/**
 * Intelligently resolves the vehicle marker heading so it smoothly faces the road path.
 *
 * @param {Object} params
 * @param {{ latitude: number, longitude: number, heading?: number, speed?: number }} [params.location]
 * @param {{ latitude: number, longitude: number }} [params.prevLocation]
 * @param {Array<{ latitude: number, longitude: number }>} [params.routeCoordinates]
 * @param {number} [params.lastHeading]
 * @returns {number} Heading in degrees (0-360)
 */
export function resolveVehicleHeading({ location, prevLocation, routeCoordinates, lastHeading = 0 }) {
  // 1. If actively following a route polyline, prioritize facing the road ahead
  if (location && routeCoordinates && routeCoordinates.length >= 2) {
    const routeBearing = getBearingAlongRoute(location, routeCoordinates);
    if (typeof routeBearing === 'number') {
      return Math.round(routeBearing);
    }
  }

  // 2. Hardware GPS heading if confident and moving (speed > 1.2 m/s / ~4.3 km/h)
  if (
    location &&
    typeof location.heading === 'number' &&
    location.heading >= 0 &&
    location.heading <= 360 &&
    location.speed > 1.2
  ) {
    return Math.round(location.heading);
  }

  // 3. Movement vector between consecutive GPS fixes
  if (prevLocation && location) {
    const motionBearing = getBearingBetweenCoords(prevLocation, location, 2.5);
    if (typeof motionBearing === 'number') {
      return Math.round(motionBearing);
    }
  }

  // 4. Hardware GPS heading fallback if > 0
  if (
    location &&
    typeof location.heading === 'number' &&
    location.heading > 0 &&
    location.heading <= 360
  ) {
    return Math.round(location.heading);
  }

  // 5. Retain last known heading to avoid resetting to North when stopped
  return typeof lastHeading === 'number' ? lastHeading : 0;
}

/**
 * Selects the top-down 3D vehicle pin based on rider's vehicle type.
 * Supports: motorcycle (default), car, and van.
 *
 * @param {string} [vehicleType]
 * @returns {any} Image require source
 */
export function getVehiclePin(vehicleType) {
  const type = String(vehicleType || '').toLowerCase().trim();
  if (type === 'car' || type === 'sedan') {
    return require('../assets/pins/car.png');
  }
  if (type === 'van' || type === 'bus' || type === 'truck') {
    return require('../assets/pins/van.png');
  }
  // Default to sleek delivery motorcycle
  return require('../assets/pins/rider.png');
}