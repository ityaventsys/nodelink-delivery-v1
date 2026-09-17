import { supabase } from './supabaseClient';

// Search service nodes by state (+ optional name/address text) — for a
// customer who isn't physically at the pickup location, so
// nearby_service_node's nearest-to-a-point search doesn't apply (portal
// migration 0051 — see supabase/PORTAL_REQUEST_third_party_pickup_order.md).
// p_state is required (exact match, the same fixed NIGERIA_STATES values);
// p_query is an optional case-insensitive substring match against name/address.
// Omitting p_query browses every active node in the state.
export async function searchServiceNodes(state, query) {
  const { data, error } = await supabase.rpc('search_service_nodes', {
    p_state: state,
    p_query: query || null,
  });
  if (error) {
    return { nodes: [], error: error.message || 'Could not search service nodes.' };
  }
  return { nodes: data ?? [], error: null };
}
