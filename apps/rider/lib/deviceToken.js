import * as Notifications from 'expo-notifications';
import { supabase } from './supabaseClient';

/**
 * Removes this phone's push token from the signed-in rider (portal 0090), so
 * a phone handed to another rider stops receiving the first rider's pushes.
 *
 * Must run BEFORE supabase.auth.signOut() — the RPC needs the session.
 * Best-effort: any failure (offline, session already gone) is swallowed and
 * the logout carries on; the next account to register this token takes it
 * over server-side anyway.
 */
export async function unregisterDeviceToken() {
  try {
    const res = await Notifications.getDevicePushTokenAsync();
    const token = res?.data;
    if (!token) return;
    await supabase.rpc('unregister_device_token', { p_token: token });
  } catch (_) {}
}
