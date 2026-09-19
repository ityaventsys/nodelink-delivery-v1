import { supabase } from './supabaseClient';

// Live rider GPS during delivery (portal migration 0050, order_rider_location
// — see supabase/PORTAL_REQUEST_order_lifecycle_and_gps_tracking.md). Only
// returns a row while the order is `picked_up`/`in_transit` and the rider
// has pinged at least once; empty otherwise (no rider yet, or delivery's
// over) — track-order.js doesn't need to duplicate that status check to
// decide whether to show a rider marker, this already tells it.
export const RIDER_LOCATION_POLL_MS = 20000; // default guess — see the
// portal doc's open question on matching the rider app's actual ping cadence

/**
 * `hasOtherJobs` / `stopsBeforeYou` (portal 0066): the rider is carrying other
 * jobs, and roughly how many of them they'll deliver BEFORE this order. It is
 * an ESTIMATE (nearest-dropoff-first, straight-line, from the last GPS ping) —
 * word it as "about N stops", never as an exact number or a time. Absent on
 * older servers → false / null.
 *
 * @returns {Promise<{ location: { lat: number, lng: number, lastPingAt: string, isStale: boolean, hasOtherJobs: boolean, stopsBeforeYou: number | null } | null, error: string | null }>}
 */
export async function getRiderLocation(orderId) {
  const { data, error } = await supabase.rpc('order_rider_location', { p_order_id: orderId });
  if (error) {
    return { location: null, error: error.message || 'Could not load rider location.' };
  }
  const row = data?.[0];
  if (!row) {
    return { location: null, error: null };
  }
  return {
    location: {
      lat: row.lat,
      lng: row.lng,
      lastPingAt: row.last_ping_at,
      isStale: row.is_gps_stale,
      hasOtherJobs: row.rider_has_other_jobs === true,
      stopsBeforeYou: Number.isFinite(row.stops_before_you) ? row.stops_before_you : null,
    },
    error: null,
  };
}
