/**
 * Service to fetch driving directions and route polyline from Google Directions API
 */

function decodePolyline(encoded) {
  if (!encoded) return [];
  const points = [];
  let index = 0;
  const len = encoded.length;
  let lat = 0;
  let lng = 0;

  while (index < len) {
    let b;
    let shift = 0;
    let result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    const dlat = ((result & 1) !== 0 ? ~(result >> 1) : (result >> 1));
    lat += dlat;

    shift = 0;
    result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    const dlng = ((result & 1) !== 0 ? ~(result >> 1) : (result >> 1));
    lng += dlng;

    points.push({
      latitude: lat / 1e5,
      longitude: lng / 1e5,
    });
  }

  return points;
}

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

  // 1. If Google Maps API key is configured, attempt Google Directions API
  if (apiKey) {
    try {
      const url = `https://maps.googleapis.com/maps/api/directions/json?origin=${origin.latitude},${origin.longitude}&destination=${destination.latitude},${destination.longitude}&mode=driving&key=${apiKey}`;
      const res = await fetch(url);
      const json = await res.json();

      if (json.status === 'OK' && json.routes?.[0]?.overview_polyline?.points) {
        const decoded = decodePolyline(json.routes[0].overview_polyline.points);
        const leg = json.routes[0].legs?.[0];
        const distanceMeters = leg?.distance?.value || 0;
        const durationSeconds = leg?.duration?.value || 0;

        return {
          coordinates: decoded,
          distanceKm: distanceMeters ? (distanceMeters / 1000).toFixed(1) : null,
          durationMins: durationSeconds ? Math.max(1, Math.round(durationSeconds / 60)) : null,
        };
      }
    } catch (err) {
      console.warn('[Directions] Google Directions API request failed:', err.message);
    }
  }

  // 2. High-accuracy road-following driving routing via OSRM (free, no API key needed, follows real Nigerian roads)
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
