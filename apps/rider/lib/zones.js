import * as SecureStore from 'expo-secure-store';
import { supabase } from './supabaseClient';
import { ensureRiderSession } from './authSession';
import { getState } from './riderState';
import { fetchActiveNodes } from './nodes';
import { getCachedLocation, requestForegroundLocation } from './location';

const ACTIVE_ZONE_KEY = 'nodelink_rider_active_zone_v1';

// Common known dropoff zones for instant one-tap selection, grouped by the
// portal's service_nodes.state value so a rider only sees their own state.
const ZONES_BY_STATE = [
  {
    state: 'FCT (Abuja)',
    zones: [
      'Mpape, Abuja',
      'Gwagwalada, Abuja',
      'Wuse 2, Abuja',
      'Garki, Abuja',
      'Maitama, Abuja',
      'Jabi, Abuja',
      'Utako, Abuja',
      'Gwarinpa, Abuja',
      'Kubwa, Abuja',
      'Apo, Abuja',
      'Lugbe, Abuja',
      'Asokoro, Abuja',
      'Central Area, Abuja',
      'Karu, Abuja',
      'Nyanya, Abuja',
    ],
  },
  {
    state: 'Lagos',
    zones: [
      'Ikeja, Lagos',
      'Yaba, Lagos',
      'Lekki Phase 1, Lagos',
      'Victoria Island, Lagos',
      'Surulere, Lagos',
      'Maryland, Lagos',
      'Ikoyi, Lagos',
      'Oshodi, Lagos',
      'Ajah, Lagos',
      'Marina / Island, Lagos',
      'Festac, Lagos',
    ],
  },
];

function stateKey(state) {
  return String(state || '').toLowerCase().replace(/[^a-z]/g, '');
}

/** Popular zones for one state; empty when the state is unknown or unlisted. */
export function popularZonesForState(state) {
  const key = stateKey(state);
  if (!key) return [];
  return ZONES_BY_STATE.find((entry) => stateKey(entry.state) === key)?.zones || [];
}

function distanceMeters(aLat, aLng, bLat, bLng) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/**
 * The state the rider is working in: their checked-in node's state, else the
 * state of the active node nearest their GPS position. Null if neither is known.
 */
export async function resolveRiderState() {
  const current = getState().currentNode;
  if (current?.state) return current.state;

  const nodes = (await fetchActiveNodes().catch(() => [])) || [];
  const withState = nodes.filter((n) => n.state);
  // A node restored from presenceStore may predate the `state` field.
  const known = current?.id && withState.find((n) => n.id === current.id);
  if (known) return known.state;
  if (withState.length === 0) return null;

  let coords = getCachedLocation();
  if (!coords) {
    const { position } = await requestForegroundLocation();
    coords = position?.coords;
  }
  if (!coords) return null;

  let nearest = null;
  let best = Infinity;
  for (const node of withState) {
    const d = distanceMeters(coords.latitude, coords.longitude, node.lat, node.lng);
    if (d < best) {
      best = d;
      nearest = node;
    }
  }
  return nearest?.state || null;
}

const listeners = new Set();
let cachedZone = null;

function notifyListeners(zone) {
  cachedZone = zone;
  listeners.forEach((fn) => {
    try {
      fn(zone);
    } catch (_) {}
  });
}

/**
 * Loads the active zone preference from local SecureStore cache.
 * @returns {Promise<string|null>}
 */
export async function getActiveZone() {
  if (cachedZone !== null) return cachedZone;
  try {
    const val = await SecureStore.getItemAsync(ACTIVE_ZONE_KEY);
    cachedZone = val && val.trim() ? val.trim() : null;
    return cachedZone;
  } catch {
    return null;
  }
}

/**
 * Sets or clears the rider's active zone preference via RPC 'rider_set_active_zone'.
 * When set, orders dropping off in this zone are prioritized to this rider first at their node.
 *
 * @param {string|null} zone - Area name (e.g. 'Mpape, Abuja') or null/empty to clear
 * @returns {Promise<{ ok: boolean, zone: string|null }>}
 */
export async function setActiveZone(zone) {
  const cleanZone = zone && zone.trim() ? zone.trim() : null;

  await ensureRiderSession().catch(() => {});

  try {
    const { data, error } = await supabase.rpc('rider_set_active_zone', {
      p_zone: cleanZone,
    });

    if (error) {
      console.warn('[Zones] rider_set_active_zone RPC error:', error.message);
      // Even if offline/error, we cache preference locally
    }
  } catch (err) {
    console.warn('[Zones] rider_set_active_zone call exception:', err?.message);
  }

  // Update local SecureStore cache
  try {
    if (cleanZone) {
      await SecureStore.setItemAsync(ACTIVE_ZONE_KEY, cleanZone);
    } else {
      await SecureStore.deleteItemAsync(ACTIVE_ZONE_KEY);
    }
  } catch (_) {}

  notifyListeners(cleanZone);
  return { ok: true, zone: cleanZone };
}

/**
 * Clears the active zone preference.
 * @returns {Promise<{ ok: boolean }>}
 */
export async function clearActiveZone() {
  return setActiveZone(null);
}

/**
 * Subscribes to active zone preference changes across screens.
 * @param {(zone: string|null) => void} fn
 * @returns {() => void} Unsubscribe function
 */
export function subscribeActiveZone(fn) {
  listeners.add(fn);
  getActiveZone().then((z) => {
    try {
      fn(z);
    } catch (_) {}
  });
  return () => {
    listeners.delete(fn);
  };
}
