// Interstate Standard (portal 0157/0158, PORTAL_NOTE_interstate_standard.md).
// A Standard drop-off in another state than the pickup node can't go through
// create_order: it's priced by quote_standard_interstate() and booked with
// create_interstate_order(). There's no rider — the order goes by a carrier
// from the origin host (matching_mode 'host') and is never offered to riders.
// Price is on chargeable kg. Since portal 0177 the customer gives only the
// weight (no size), so chargeable kg = the entered kg; the origin host
// re-weighs on arrival and charges the difference at +20% or more.
//
// First mile (0164): "Host collects from me" is priced like a Scheduled trip
// from the sender's collection address (the pickup point) to the origin host,
// from Google's drive. The host's position only comes back in a quote, so we
// quote, route address → host, and quote again with the drive. The same drive
// goes to create_interstate_order, which re-checks the price from it.
//
// Hosts (0165–0175): a route joins one origin host to one destination host.
// The quote picks the destination host nearest the drop-off, and the origin
// host nearest the sender (the collection address with first mile, else the
// pickup node) — so switching first mile on or off is a new quote.
import { supabase } from './supabaseClient';
import { getRouteDuration } from './placesProxy';

/** Typed size → whole-ish cm numbers, or null while any side is missing/invalid. */
export function packageDims(draft) {
  const l = parseFloat(draft.packageLengthCm);
  const w = parseFloat(draft.packageWidthCm);
  const h = parseFloat(draft.packageHeightCm);
  if (![l, w, h].every((n) => Number.isFinite(n) && n > 0)) return null;
  return { l, w, h };
}

/**
 * The p_length_cm / p_width_cm / p_height_cm trio for Standard. Always nulls
 * since portal 0177: the customer no longer gives a size (the server prices
 * on the weight, and the host or van driver re-weighs). Kept as the one place
 * that decides, so every quote and create sends the same thing.
 */
// eslint-disable-next-line no-unused-vars
export function dimsArgs(draft) {
  return { p_length_cm: null, p_width_cm: null, p_height_cm: null };
}

/** First mile needs the sender's collection address: the pickup point. */
export function canUseFirstMile(draft) {
  return draft.pickupLat != null && draft.pickupLng != null;
}

// Google drives already asked for, by "from → to" — the Dropoff quote re-runs
// on every edit and Confirm quotes again, so don't pay for the same route twice.
const driveCache = new Map();

/** Road drive collection address → host: { distanceM, mins }, or null when Google can't say. */
async function firstMileDrive(fromLat, fromLng, toLat, toLng) {
  const key = [fromLat, fromLng, toLat, toLng].map((n) => Number(n).toFixed(5)).join(',');
  if (driveCache.has(key)) return driveCache.get(key);
  const { distanceMeters, durationSeconds, error } = await getRouteDuration(fromLat, fromLng, toLat, toLng);
  if (error || distanceMeters == null || durationSeconds == null) return null;
  const drive = { distanceM: Math.round(distanceMeters), mins: Math.max(1, Math.round(durationSeconds / 60)) };
  driveCache.set(key, drive);
  return drive;
}

async function quoteOnce(draft, drive) {
  const collect = canUseFirstMile(draft);
  const { data, error } = await supabase.rpc('quote_standard_interstate', {
    p_pickup_node_id: draft.nodeId,
    p_dropoff_lat: draft.dropoffLat,
    p_dropoff_lng: draft.dropoffLng,
    p_package_weight_kg: parseFloat(draft.packageWeightKg),
    ...dimsArgs(draft),
    p_first_mile: !!draft.firstMile && collect,
    // Sent whenever we have it, so the quote can offer first mile.
    p_collect_lat: collect ? draft.pickupLat : null,
    p_collect_lng: collect ? draft.pickupLng : null,
    p_collect_distance_m: drive?.distanceM ?? null,
    p_collect_route_mins: drive?.mins ?? null,
  });
  if (error) return { quote: null, error };
  const quote = Array.isArray(data) ? data[0] : data;
  return { quote: quote ?? null, error: quote ? null : { message: '' } };
}

/**
 * quote_standard_interstate() for the draft, with Google's drive from the
 * collection address to the origin host when there is one. Confirm calls
 * this again and sends the returned `drive` to create_interstate_order, so
 * the two prices match. Without a drive the server estimates it from the
 * straight line (the price may differ slightly).
 * @returns {Promise<{ quote: object|null, drive: { distanceM: number, mins: number }|null, error: object|null }>}
 */
export async function fetchInterstateQuote(draft) {
  const first = await quoteOnce(draft, null);
  if (first.error || !canUseFirstMile(draft)) return { ...first, drive: null };
  const { origin_host_lat: hostLat, origin_host_lng: hostLng } = first.quote;
  if (hostLat == null || hostLng == null) return { ...first, drive: null };
  const drive = await firstMileDrive(draft.pickupLat, draft.pickupLng, hostLat, hostLng);
  if (!drive) return { ...first, drive: null };
  const second = await quoteOnce(draft, drive);
  return second.error ? { ...second, drive: null } : { ...second, drive };
}

/** create_interstate_order's drive arguments: the same ones the quote got. */
export function firstMileDriveArgs(drive) {
  return {
    p_first_mile_distance_m: drive?.distanceM ?? null,
    p_first_mile_route_mins: drive?.mins ?? null,
  };
}

/** "Gboko, Benue" — who delivers at the far end (the host nearest the drop-off). */
export function destinationHostText(quote) {
  return [quote?.destination_host_name, quote?.destination_host_city].filter(Boolean).join(', ') || null;
}

/** The host's name from an order's pickup_label ("<host name>, <host address>"). */
export function hostNameFromLabel(label) {
  return label ? String(label).split(',')[0].trim() || null : null;
}

// Portal 0175: an interstate parcel is late after expected_arrival_at + 2
// days, or booking + 2 days when the route has no bus time.
const LATE_AFTER_MS = 2 * 24 * 3600_000;

/** When an interstate order counts as late (ISO), for any "deliver by" text. */
export function interstateDeliverBy(order) {
  const base = Date.parse(order?.expected_arrival_at || order?.created_at);
  return Number.isFinite(base) ? new Date(base + LATE_AFTER_MS).toISOString() : null;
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
  if (/price/i.test(msg) && /(match|changed|quote)/i.test(msg)) {
    return 'The price has changed. Check the new total and confirm again.';
  }
  // Everything else is the server's own sentence ("No partner host delivers to
  // that part of Benue yet: …", "First mile needs the address…") — show it as it is.
  return msg || 'Could not get a price for this route. Try again.';
}

// Read separately from ORDER_COLUMNS (lib/orderColumns.js) and only for host
// orders, so that if the portal hasn't granted one of these yet only the
// interstate card loses its details, not every order query.
export const INTERSTATE_ORDER_COLUMNS =
  'id, interstate, origin_state, dropoff_state, first_mile, next_departure_at, ' +
  'expected_arrival_at, first_mile_kobo, origin_handling_kobo, line_haul_kobo, destination_fee_kobo, ' +
  // 0164: when a collected parcel is due at the host; 0165–0175: host bookings and the hosts' steps.
  'first_mile_due_at, booked_at_host_id, host_received_at, host_loaded_at, host_bus_note, ' +
  'host_arrived_at, host_delivered_at';

/** An interstate order: handled by the hosts and a carrier, never by a rider. */
export function isHostHandled(order) {
  return order?.matching_mode === 'host';
}
