import { supabase } from './supabaseClient';

function randomToken() {
  // Good enough for a client-side session token (billing grouping only,
  // not a security credential) — avoids pulling in a UUID dependency for
  // one throwaway string per search session.
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/**
 * Starts a new autocomplete "session" for billing purposes — call once when
 * the user starts a fresh search, reuse the same token for every keystroke
 * and the final details() call, then start a new one for the next search.
 */
export function newSessionToken() {
  return randomToken();
}

/**
 * @param {string} input
 * @param {string} sessionToken
 * @returns {Promise<{ suggestions: {placeId: string, mainText: string, secondaryText: string}[], error: string|null }>}
 */
export async function autocompletePlaces(input, sessionToken) {
  const { data, error } = await supabase.functions.invoke('places-proxy', {
    body: { action: 'autocomplete', input, sessionToken },
  });
  if (error) {
    return { suggestions: [], error: error.message ?? 'Search failed' };
  }
  return { suggestions: data?.suggestions ?? [], error: null };
}

/**
 * @param {string} placeId
 * @param {string} sessionToken
 * @returns {Promise<{ formattedAddress: string|null, latitude: number|null, longitude: number|null, error: string|null }>}
 */
export async function getPlaceDetails(placeId, sessionToken) {
  const { data, error } = await supabase.functions.invoke('places-proxy', {
    body: { action: 'details', placeId, sessionToken },
  });
  if (error) {
    return { formattedAddress: null, latitude: null, longitude: null, error: error.message ?? 'Could not get place details' };
  }
  return { ...data, error: null };
}
