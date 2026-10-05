import Constants from 'expo-constants';
import { isVersionBelow } from '@nodelink/shared';
import { supabase } from './supabaseClient';

export const APP_VERSION = Constants.expoConfig?.version || null;

/**
 * Portal 0101 `app_min_version('client')` — works without a session. Returns
 * null unless this build is older than the minimum the portal supports; any
 * failure also returns null, so a network problem never locks a customer out.
 *
 * @returns {Promise<{ message: string|null, storeUrl: string|null }|null>}
 */
export async function checkUpdateRequired() {
  try {
    const { data, error } = await supabase.rpc('app_min_version', { p_app: 'client' });
    if (error || !data) return null;
    const row = Array.isArray(data) ? data[0] : data;
    if (!row || !isVersionBelow(APP_VERSION, row.min_version)) return null;
    return { message: row.message || null, storeUrl: row.store_url || null };
  } catch (_) {
    return null;
  }
}
