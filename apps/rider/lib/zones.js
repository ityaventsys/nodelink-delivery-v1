import * as SecureStore from 'expo-secure-store';
import { supabase } from './supabaseClient';
import { ensureRiderSession } from './authSession';

const ACTIVE_ZONE_KEY = 'nodelink_rider_active_zone_v1';

// Common known dropoff zones in Abuja and Lagos for instant one-tap selection
export const POPULAR_ZONES = [
  // Abuja Zones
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
  // Lagos Zones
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
];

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
