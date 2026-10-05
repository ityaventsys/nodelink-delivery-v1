import { router } from 'expo-router';
import { supabase } from './supabaseClient';
import { unregisterDeviceToken } from './deviceToken';
import { session } from './session';
import { presenceStore } from './presenceStore';
import { clearPresence } from './riderState';

let ensurePromise = null;

const signOutListeners = new Set();

/**
 * Registers a callback run at the end of forceSignOut(), so modules holding
 * per-rider state can clear it without authSession importing them (which
 * would be a require cycle, since they import ensureRiderSession from here).
 */
export function onSignOut(fn) {
  signOutListeners.add(fn);
  return () => signOutListeners.delete(fn);
}

/**
 * Ensures the rider's Supabase client has an active, valid Auth session
 * whose public.current_rider_id() correctly resolves to the rider's ID.
 *
 * @param {boolean} [forceRefresh=false]
 * @returns {Promise<boolean>}
 */
export async function ensureRiderSession(forceRefresh = false) {
  if (ensurePromise && !forceRefresh) {
    return ensurePromise;
  }

  ensurePromise = (async () => {
    try {
      const stored = await session.get();
      if (!stored?.riderId && !stored?.phone) {
        return false;
      }

      // 1. Check if client already has an active session
      const { data: sessData } = await supabase.auth.getSession();
      let activeSession = sessData?.session;

      if (!activeSession || forceRefresh) {
        // Attempt session refresh via refresh_token
        const { data: refreshData, error: refreshErr } = await supabase.auth.refreshSession();
        if (!refreshErr && refreshData?.session) {
          activeSession = refreshData.session;
        }
      }

      if (!activeSession) {
        console.warn('[authSession] No active Supabase phone session found.');
        return false;
      }

      // 2. Verify current_rider_id() resolves from this authenticated session
      const { data: curRiderId, error: curErr } = await supabase.rpc('current_rider_id');
      if (!curErr && curRiderId) {
        if (stored.riderId && curRiderId !== stored.riderId) {
          console.warn('[authSession] Resolved rider_id mismatch:', curRiderId, stored.riderId);
        }
        return true;
      }

      if (curErr) {
        console.warn('[authSession] current_rider_id check returned error:', curErr.message);
      }

      return !!activeSession;
    } catch (err) {
      console.warn('[authSession] ensureRiderSession error:', err?.message);
      return false;
    } finally {
      ensurePromise = null;
    }
  })();

  return ensurePromise;
}

/**
 * Tears down local auth/session state after ensureRiderSession() has confirmed
 * the Supabase session is no longer valid. Callers are still responsible for
 * closing any open UI and redirecting to the login screen.
 */
export async function forceSignOut() {
  await unregisterDeviceToken();
  await supabase.auth.signOut().catch(() => {});
  await presenceStore.clear().catch(() => {});
  clearPresence(); // stops the presence heartbeat
  await session.clear();
  signOutListeners.forEach((fn) => {
    try {
      fn();
    } catch {}
  });
}

/**
 * rider-auth answers 401 `{ code: "unauthenticated" }` when the session token
 * it received is missing/expired (portal 2026-09-23 lockdown). Callers that
 * invoke it should route here instead of surfacing the raw 401 as an error.
 */
export async function handleUnauthenticated() {
  await forceSignOut();
  router.replace('/(auth)/welcome');
}
