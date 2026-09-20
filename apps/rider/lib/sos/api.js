import { supabase } from '../supabaseClient';

// Thin wrappers over the portal's rider SOS RPCs (migration 0071).
// Spec: nodelink-portal/supabase/docs/2026-09-20_rider_sos_spec_for_mobile.md

/**
 * Buckets a Supabase error into what the caller should do next. The RPCs
 * signal problems with RAISE EXCEPTION text, so we string-match the message.
 *
 *  - inactive : incident closed / not ours → stop and clear local SOS state
 *  - closed   : too late for new reports → drop the item, stop retrying it
 *  - auth     : session expired → refresh and retry, keep the queued item
 *  - coords   : bad coordinates → retry without them
 *  - retry    : anything else (offline, 5xx) → keep and retry with backoff
 */
export function classifySosError(err) {
  const msg = String(err?.message || err || '').toLowerCase();
  if (msg.includes('incident is no longer active') || msg.includes('not your incident')) {
    return 'inactive';
  }
  if (
    msg.includes('this incident is not open for new reports') ||
    msg.includes('media path must live under the ticket folder') ||
    msg.includes('kind must be audio, video or image')
  ) {
    return 'closed';
  }
  if (msg.includes('no authenticated rider session')) return 'auth';
  if (msg.includes('send both lat and lng') || msg.includes('coordinates out of range')) {
    return 'coords';
  }
  return 'retry';
}

export async function triggerSos({ lat, lng, accuracyM, clientEventId, triggeredAt }) {
  const hasCoords = Number.isFinite(lat) && Number.isFinite(lng);
  const { data, error } = await supabase.rpc('rider_trigger_sos', {
    p_lat: hasCoords ? lat : null,
    p_lng: hasCoords ? lng : null,
    p_accuracy_m: hasCoords && Number.isFinite(accuracyM) ? accuracyM : null,
    p_client_event_id: clientEventId,
    p_triggered_at: triggeredAt,
  });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.ticket_id) throw new Error('rider_trigger_sos returned no ticket');
  return { ticketId: row.ticket_id, incidentId: row.incident_id, isNew: !!row.is_new };
}

export async function sendLocationBatch(ticketId, points) {
  const { data, error } = await supabase.rpc('rider_sos_location_batch', {
    p_ticket_id: ticketId,
    p_points: points,
  });
  if (error) throw error;
  return data;
}

export async function postSosMedia({ ticketId, path, kind, durationMs, mime, sizeBytes }) {
  const { data, error } = await supabase.rpc('rider_sos_post_media', {
    p_ticket_id: ticketId,
    p_media_path: path,
    p_kind: kind,
    p_duration_ms: durationMs ?? null,
    p_mime: mime ?? null,
    p_size_bytes: sizeBytes ?? null,
    p_caption: null,
  });
  if (error) throw error;
  return data;
}

export async function markSosSafe(ticketId, note = null) {
  const { error } = await supabase.rpc('rider_sos_mark_safe', {
    p_ticket_id: ticketId,
    p_note: note,
  });
  if (error) throw error;
}

/** @returns {Promise<null | {ticketId, incidentId, triggeredAt, acknowledged, markedSafe}>} */
export async function fetchMyActiveSos() {
  const { data, error } = await supabase.rpc('rider_my_active_sos');
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.ticket_id) return null;
  return {
    ticketId: row.ticket_id,
    incidentId: row.incident_id,
    triggeredAt: row.triggered_at,
    acknowledged: !!row.acknowledged,
    markedSafe: !!row.marked_safe,
  };
}
