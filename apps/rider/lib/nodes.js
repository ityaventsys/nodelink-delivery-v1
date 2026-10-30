import { supabase } from './supabaseClient';
import * as SecureStore from 'expo-secure-store';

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
    state: row.state || null,
    status: row.status,
    lat,
    lng,
    // radius_m is the check-in radius: the server generates it as
    // geofence_radius_meters + 100 m grace. geofence_m is the node's own edge,
    // only used to tell a rider they're in the grace band.
    radius_m: radius,
    geofence_m: Math.min(radius, numberValue(row.geofence_radius_meters) ?? radius),
  };
}

const NODES_CACHE_KEY = 'nodelink_service_nodes_cache_v1';

export async function fetchActiveNodes() {
  // 1. Fetch from Supabase with timeout
  try {
    const fetchPromise = supabase
      .from('service_nodes')
      .select('*')
      .eq('status', 'active');
    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Network timeout loading service nodes')), 6000)
    );

    const { data, error } = await Promise.race([fetchPromise, timeoutPromise]);
    if (!error && Array.isArray(data) && data.length > 0) {
      const normalized = data.map(normalizeNode).filter(Boolean);
      // Cache successful response locally
      try {
        await SecureStore.setItemAsync(NODES_CACHE_KEY, JSON.stringify(normalized));
      } catch (_) {}
      return normalized;
    }
  } catch (err) {
    console.warn('[Nodes] Failed to fetch active nodes from remote, attempting cache:', err?.message);
  }

  // 2. Fallback to cached service nodes if network is slow or offline
  try {
    const cached = await SecureStore.getItemAsync(NODES_CACHE_KEY);
    if (cached) {
      const parsed = JSON.parse(cached);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch (_) {}

  return [];
}

