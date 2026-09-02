import { distanceMeters } from './geo';

/**
 * TEMPORARY stub, client-side only. Replace with a call to the
 * `find_service_node` RPC once supabase/migrations exists (see
 * DEVELOPMENT.md → "Not implemented yet"). Keeping the shape close to
 * what that RPC should eventually return (id, name, riderCount) so the
 * swap is mostly a fetch call instead of a rewrite.
 */
export const STUB_SERVICE_NODES = [
  {
    id: 'stub-gra',
    name: 'GRA Node',
    lat: 4.8156,
    lng: 7.0498,
    radiusMeters: 600,
    riderCount: 3,
  },
];

/**
 * Returns the closest stub node to a point, plus whether the point falls
 * inside that node's geofence radius.
 */
export function findNearestStubNode(lat, lng) {
  let nearest = null;
  let nearestDistance = Infinity;

  for (const node of STUB_SERVICE_NODES) {
    const distance = distanceMeters(lat, lng, node.lat, node.lng);
    if (distance < nearestDistance) {
      nearest = node;
      nearestDistance = distance;
    }
  }

  if (!nearest) return { node: null, distanceMeters: Infinity, inside: false };

  return {
    node: nearest,
    distanceMeters: nearestDistance,
    inside: nearestDistance <= nearest.radiusMeters,
  };
}
