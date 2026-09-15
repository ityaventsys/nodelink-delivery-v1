import { decodePolyline } from './polyline';
import { getRoutePolyline } from './placesProxy';

/**
 * Fetches driving route coordinates between origin and destination
 * @param {{ latitude: number, longitude: number }} origin
 * @param {{ latitude: number, longitude: number }} destination
 * @returns {Promise<{ coordinates: Array<{ latitude: number, longitude: number }>, distanceKm: string, durationMins: number } | null>}
 */
async function fetchOsrmRoute(origin, destination) {
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${origin.longitude},${origin.latitude};${destination.longitude},${destination.latitude}?overview=full&geometries=geojson`;
    const res = await fetch(url);
    const json = await res.json();

    if (json.code === 'Ok' && json.routes?.[0]?.geometry?.coordinates?.length > 0) {
      const coords = json.routes[0].geometry.coordinates.map(([lng, lat]) => ({
        latitude: lat,
        longitude: lng,
      }));
      const distanceMeters = json.routes[0].distance || 0;
      const durationSeconds = json.routes[0].duration || 0;

      return {
        coordinates: coords,
        distanceKm: (distanceMeters / 1000).toFixed(1),
        durationMins: Math.max(1, Math.round(durationSeconds / 60)),
      };
    }
  } catch (err) {
    console.warn('[Directions] Road routing lookup error:', err.message);
  }
  return null;
}

/**
 * Fetches driving route coordinates between origin and destination
 * @param {{ latitude: number, longitude: number }} origin
 * @param {{ latitude: number, longitude: number }} destination
 * @param {string} [apiKey]
 * @returns {Promise<{ coordinates: Array<{ latitude: number, longitude: number }>, distanceKm: string|null, durationMins: number|null }>}
 */
export async function getDirectionsRoute(origin, destination, apiKey) {
  if (!origin || !destination) {
    return { coordinates: [], distanceKm: null, durationMins: null };
  }

  // 1. Try shared places-proxy edge function directions (Google Maps backend, zero client key needed)
  try {
    const proxyResult = await getRoutePolyline(
      origin.latitude,
      origin.longitude,
      destination.latitude,
      destination.longitude
    );
    if (proxyResult && proxyResult.coordinates && proxyResult.coordinates.length > 0) {
      return {
        coordinates: proxyResult.coordinates,
        distanceKm: proxyResult.distanceMeters ? (proxyResult.distanceMeters / 1000).toFixed(1) : null,
        durationMins: proxyResult.durationSeconds ? Math.max(1, Math.round(proxyResult.durationSeconds / 60)) : null,
      };
    }
  } catch (err) {
    console.warn('[Directions] places-proxy directions error:', err?.message);
  }

  // 2. High-accuracy road-following driving routing via OSRM (fallback, free, follows real Nigerian roads)
  const roadResult = await fetchOsrmRoute(origin, destination);
  if (roadResult && roadResult.coordinates.length > 0) {
    return roadResult;
  }

  // 3. Fallback
  return {
    coordinates: [
      { latitude: origin.latitude, longitude: origin.longitude },
      { latitude: destination.latitude, longitude: destination.longitude },
    ],
    distanceKm: null,
    durationMins: null,
  };
}
