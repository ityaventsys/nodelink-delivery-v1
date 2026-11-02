import { setOverlayStatus } from './overlayBubble';

// What the floating bubble's pill says (lib/overlayBubble.js). Fed by the
// arrival watcher with its held-job targets and each GPS fix, so it keeps up
// in the background too.
//
// - Something on board: the next drop-off — the nearest one, the same
//   nearest-first order the customer's "stops before you" uses (portal 0066).
//   Scheduled / Same-day count down to the deadline the hourly push uses
//   (portal 0122); Instant / Standard have none, so they get an ETA.
// - Nothing on board yet: an ETA to the nearest pickup. There is no pickup
//   deadline on the server, so it's an estimate, never a countdown.
//
// The ETA is the customer app's rule (track-order.js): straight line × 1.25
// road factor at 24 km/h — so rider and customer see roughly the same number.

const ROAD_FACTOR = 1.25;
const CITY_KMH = 24;

// Portal 0122: the late-delivery report limit, counted from when the order was placed.
const DELIVERY_LIMIT_HOURS = { SCHEDULED: 6, SAME_DAY: 9 };

/** Deadline (ms) to deliver `job`, or null when its option has none. */
export function deliveryDueAt(job) {
  const hours = DELIVERY_LIMIT_HOURS[String(job?.delivery_option || '').toUpperCase()];
  const placed = Date.parse(job?.created_at);
  if (!hours || !Number.isFinite(placed)) return null;
  return placed + hours * 3600_000;
}

function kmBetween(aLat, aLng, bLat, bLng) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function etaMinutes(km) {
  return Math.max(1, Math.round(((km * ROAD_FACTOR) / CITY_KMH) * 60));
}

function formatMins(mins) {
  if (mins < 60) return `${mins}m`;
  return `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, '0')}m`;
}

const STAGE_LABEL = { pickup: 'Pickup', dropoff: 'Drop', return: 'Return' };
const ARRIVED_LABEL = { pickup: 'At pickup', dropoff: 'At drop-off', return: 'At return' };

let lastSent = null;

function send(status) {
  const sig = JSON.stringify(status);
  if (sig === lastSent) return;
  lastSent = sig;
  setOverlayStatus(status);
}

/**
 * @param {Array<{ stage: 'pickup'|'dropoff'|'return', lat: number, lng: number, arrived: boolean, dueAt?: number|null }>} targets
 * @param {{ latitude: number, longitude: number } | null} coords latest fix, if any
 */
export function updateBubbleStatus(targets, coords) {
  const list = targets || [];
  if (!list.length) {
    send(null);
    return;
  }
  const carried = list.filter((t) => t.stage !== 'pickup');
  const pool = carried.length ? carried : list;
  const withKm = pool.map((t) => ({
    t,
    km: coords ? kmBetween(coords.latitude, coords.longitude, t.lat, t.lng) : null,
  }));
  if (coords) withKm.sort((a, b) => a.km - b.km);
  const { t: next, km } = withKm[0];

  if (next.stage === 'dropoff' && next.dueAt) {
    send({ deadlineAt: next.dueAt });
    return;
  }
  if (next.arrived) {
    send({ text: ARRIVED_LABEL[next.stage] });
    return;
  }
  if (km == null) {
    send(null);
    return;
  }
  send({ text: `${STAGE_LABEL[next.stage]} ~${formatMins(etaMinutes(km))}` });
}
