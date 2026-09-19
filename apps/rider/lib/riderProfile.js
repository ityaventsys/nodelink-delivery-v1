import { session } from './session';
import { supabase } from './supabaseClient';
import { ensureRiderSession } from './authSession';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://kkwixixyzoywomnlbijm.supabase.co';
const ANON_KEY =
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imtrd2l4aXh5em95d29tbmxiaWptIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODc3NTAwNjUsImV4cCI6MjEwMzMyNjA2NX0.wSdUVZgwWVN_2USvFdiuZSrlZveujeXG1QzfCaYt6Cg';

/**
 * Invokes the rider-auth Edge Function securely.
 */
async function callRiderAuthApi(payload) {
  const url = `${SUPABASE_URL}/functions/v1/rider-auth`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: ANON_KEY,
      Authorization: `Bearer ${ANON_KEY}`,
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({}));
    throw new Error(errorBody.error || `Server responded with status ${res.status}`);
  }

  return res.json();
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
