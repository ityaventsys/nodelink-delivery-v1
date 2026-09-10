import { supabase } from './supabaseClient';

function numberValue(...values) {
  const value = values.find((item) => item !== undefined && item !== null && item !== '');
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function coordinatesFromLocation(location) {
  if (!location) return {};
  if (Array.isArray(location) && location.length >= 2) {
    return { lng: numberValue(location[0]), lat: numberValue(location[1]) };
  }
  if (typeof location === 'string') {
    try {
      return coordinatesFromLocation(JSON.parse(location));
    } catch {
      return {};
    }
  }
  if (location.coordinates) return coordinatesFromLocation(location.coordinates);
  return {
    lat: numberValue(location.lat, location.latitude),
    lng: numberValue(location.lng, location.lon, location.longitude),
  };
}

export function normalizeNode(row) {
  const location = coordinatesFromLocation(row.location || row.center || row.coordinates || row.geofence);
  const lat = numberValue(row.lat, row.latitude, location.lat);
  const lng = numberValue(row.lng, row.lon, row.longitude, location.lng);
  const radius = numberValue(
    row.radius_m,
    row.radius,
    row.geofence_radius,
    row.geofence_radius_meters,
    row.geofence?.radius_m,
  );

  if (!row.id || lat === null || lng === null || radius === null) return null;
  return {
    id: row.id,
    name: row.name || 'Service node',
    city: row.city,
    status: row.status,
    lat,
    lng,
    radius_m: radius,
  };
}

export async function fetchActiveNodes() {
  const { data, error } = await supabase
    .from('service_nodes')
    .select('*')
    .eq('status', 'active');

  if (error) throw error;
  return (data || []).map(normalizeNode).filter(Boolean);
}

