import { supabase } from './supabaseClient';
import { session } from './session';

let ensurePromise = null;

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

      if (!forceRefresh) {
        // Fast path: check if client already has an active session and current_rider_id() matches
        const { data: sessData } = await supabase.auth.getSession();
        if (sessData?.session?.access_token) {
          const { data: curRiderId, error: curErr } = await supabase.rpc('current_rider_id');
          if (!curErr && curRiderId && curRiderId === stored.riderId) {
            return true;
          }
        }
      }

      // Mint / refresh session via rider-auth Edge Function
      const { data, error } = await supabase.functions.invoke('rider-auth', {
        body: {
          action: 'ensure_rider_session',
          rider_id: stored.riderId,
          phone: stored.phone,
        },
      });

      if (error || !data?.ok || !data?.session) {
        console.warn('[authSession] Failed to ensure session:', data?.error || error?.message);
        return false;
      }

      // Attach minted session to Supabase client
      const setRes = await supabase.auth.setSession(data.session);
      if (setRes.error) {
        console.warn('[authSession] setSession error:', setRes.error.message);
        return false;
      }

      return true;
    } catch (err) {
      console.warn('[authSession] ensureRiderSession error:', err.message);
      return false;
    } finally {
      ensurePromise = null;
    }
  })();

  return ensurePromise;
}
