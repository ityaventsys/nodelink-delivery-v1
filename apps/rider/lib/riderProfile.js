import { session } from './session';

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

      return profile;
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
