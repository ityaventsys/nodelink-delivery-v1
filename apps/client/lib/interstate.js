// Interstate Standard (portal 0157/0158, PORTAL_NOTE_interstate_standard.md).
// A Standard drop-off in another state than the pickup node can't go through
// create_order: it's priced by quote_standard_interstate() and booked with
// create_interstate_order(). There's no rider — the order goes by a carrier
// from the origin host (matching_mode 'host') and is never offered to riders.
// Price is on chargeable kg = max(weight, L×W×H÷5000), so the size is required.
import { supabase } from './supabaseClient';

/** Typed size → whole-ish cm numbers, or null while any side is missing/invalid. */
export function packageDims(draft) {
  const l = parseFloat(draft.packageLengthCm);
  const w = parseFloat(draft.packageWidthCm);
  const h = parseFloat(draft.packageHeightCm);
  if (![l, w, h].every((n) => Number.isFinite(n) && n > 0)) return null;
  return { l, w, h };
}

/** The p_length_cm / p_width_cm / p_height_cm trio — nulls when no size. */
export function dimsArgs(draft) {
  const dims = packageDims(draft);
  return {
    p_length_cm: dims?.l ?? null,
    p_width_cm: dims?.w ?? null,
    p_height_cm: dims?.h ?? null,
  };
}

/**
 * quote_standard_interstate() for the draft. Same arguments Confirm sends to
 * create_interstate_order(), so the two prices match.
 * @returns {Promise<{quote: object|null, error: object|null}>}
 */
export async function fetchInterstateQuote(draft) {
  const { data, error } = await supabase.rpc('quote_standard_interstate', {
    p_pickup_node_id: draft.nodeId,
    p_dropoff_lat: draft.dropoffLat,
    p_dropoff_lng: draft.dropoffLng,
    p_package_weight_kg: parseFloat(draft.packageWeightKg),
    ...dimsArgs(draft),
    p_first_mile: !!draft.firstMile,
  });
  if (error) return { quote: null, error };
  const quote = Array.isArray(data) ? data[0] : data;
  return { quote: quote ?? null, error: quote ? null : { message: '' } };
}

/** First mile needs a real pickup position for the host's driver. */
export function canUseFirstMile(draft) {
  return draft.pickupLat != null && draft.pickupLng != null;
}

/** Last moment to hand the package to the origin host for `next_departure_at`. */
export function dropByAt(quote) {
  if (!quote?.next_departure_at) return null;
  const departs = new Date(quote.next_departure_at).getTime();
  if (!Number.isFinite(departs)) return null;
  return new Date(departs - (Number(quote.cutoff_mins) || 0) * 60000).toISOString();
}

/** "Mon 2 Nov, 2:00 pm" in Africa/Lagos, like formatLagosClockTime(). */
export function formatLagosDayTime(isoString) {
  if (!isoString) return '—';
  try {
    return new Date(isoString).toLocaleString('en-NG', {
      timeZone: 'Africa/Lagos',
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

export function friendlyInterstateError(error) {
  const msg = error?.message ?? '';
  if (/length|width|height|dimension/i.test(msg) && /required|must|greater/i.test(msg)) {
    return 'Enter the package size: length, width and height in cm.';
  }
  if (/package_weight_kg must be greater than zero/i.test(msg)) {
    return 'Enter a valid package weight.';
  }
  if (/first.?mile/i.test(msg) && /state|pickup/i.test(msg)) {
    return 'The host can only collect inside its own state. Drop the package at the host instead.';
  }
  if (/price/i.test(msg) && /(match|changed|quote)/i.test(msg)) {
    return 'The price has changed. Check the new total and confirm again.';
  }
  return msg || 'Could not get a price for this route. Try again.';
}

// Read separately from ORDER_COLUMNS (lib/orderColumns.js) and only for host
// orders, so that if the portal hasn't granted one of these yet only the
// interstate card loses its details, not every order query.
export const INTERSTATE_ORDER_COLUMNS =
  'id, interstate, origin_state, dropoff_state, first_mile, next_departure_at, ' +
  'expected_arrival_at, first_mile_kobo, origin_handling_kobo, line_haul_kobo, destination_fee_kobo';

/** An interstate order: handled by the hosts and a carrier, never by a rider. */
export function isHostHandled(order) {
  return order?.matching_mode === 'host';
}
