import { session } from './session';
import { supabase } from './supabaseClient';
import { ensureRiderSession, handleUnauthenticated } from './authSession';

/**
 * Invokes the rider-auth Edge Function securely, using the rider's own
 * session token (portal 2026-09-23 lockdown made the anon key insufficient).
 */
async function callRiderAuthApi(payload) {
  const { data, error } = await supabase.functions.invoke('rider-auth', { body: payload });

  if (error) {
    if (error.context?.status === 401) {
      handleUnauthenticated().catch(() => {});
    }
    throw new Error(error.message || 'Server request failed.');
  }

  return data;
}

/**
 * The rider's own score (portal migration 0065 `rider_my_rating()` — needs the
 * rider's Supabase auth session). `rating` already includes the 4.0 starting
 * weight, so a brand-new rider reads 4.0 with `rating_count: 0`. Returns null
 * on any failure so callers keep showing "unknown", never a made-up number.
 *
 * @returns {Promise<{ rating: number, rating_count: number }|null>}
 */
export async function fetchRiderRating() {
  try {
    await ensureRiderSession();
    const { data, error } = await supabase.rpc('rider_my_rating');
    if (error) {
      console.warn('[riderProfile] rider_my_rating failed:', error.message);
      return null;
    }
    const row = Array.isArray(data) ? data[0] : data;
    if (row?.rating == null) return null;
    return { rating: Number(row.rating), rating_count: Number(row.rating_count) || 0 };
  } catch (err) {
    console.warn('[riderProfile] rider_my_rating error:', err?.message);
    return null;
  }
}

/**
 * Fetches the authentic, live rider profile from the production database
 * via rider-auth Edge Function (which bypasses client RLS).
 *
 * @param {string} [riderId]
 * @param {string} [phone]
 * @returns {Promise<{
 *   id: string,
 *   first_name: string|null,
 *   last_name: string|null,
 *   full_name: string|null,
 *   phone: string|null,
 *   rating: number|null,
 *   rating_count: number|null,
 *   status: string,
 *   completed_trips: number
 * }>}
 */
export async function fetchRiderLiveProfile(riderId, phone) {
  const sess = await session.get();
  const targetId = riderId || sess?.riderId;
  const targetPhone = phone || sess?.phone;

  if (!targetId && !targetPhone) {
    return {
      id: null,
      first_name: null,
      last_name: null,
      full_name: null,
      phone: null,
      rating: null,
      rating_count: null,
      status: 'offline',
      completed_trips: 0,
    };
  }

  try {
    const res = await callRiderAuthApi({
      action: 'get_rider_profile',
      rider_id: targetId,
      phone: targetPhone,
    });

    if (res?.ok && res.profile) {
      const profile = res.profile;

      // Sync resolved real name to local session if present
      if (profile.full_name || profile.first_name) {
        const bestName = profile.full_name || profile.first_name;
        await session.set({
          ...sess,
          riderId: profile.id || targetId,
          phone: profile.phone || targetPhone,
          name: bestName,
        });
      }

      // The edge function doesn't return rating — the RPC is the source.
      const live = await fetchRiderRating();
      return { ...profile, rating: live?.rating ?? null, rating_count: live?.rating_count ?? null };
    }
  } catch (err) {
    console.warn('[riderProfile] Error fetching live profile:', err?.message);
  }

  // Fallback to existing stored session if offline
  return {
    id: targetId,
    first_name: sess?.name || null,
    last_name: null,
    full_name: sess?.name || null,
    phone: targetPhone,
    rating: null,
    rating_count: null,
    status: 'active',
    completed_trips: 0,
  };
}

/**
 * Updates the rider's real name in the database and local session.
 *
 * @param {string} riderId
 * @param {string} newName
 * @returns {Promise<{ ok: boolean, full_name: string }>}
 */
export async function updateRiderLiveName(riderId, newName) {
  const cleanName = (newName || '').trim();
  if (!cleanName) throw new Error('Name cannot be empty.');

  const res = await callRiderAuthApi({
    action: 'update_rider_name',
    rider_id: riderId,
    name: cleanName,
  });

  if (res?.ok) {
    const sess = await session.get();
    await session.set({
      ...sess,
      name: cleanName,
    });
    return res;
  }

  throw new Error(res?.error || 'Could not update profile name.');
}
