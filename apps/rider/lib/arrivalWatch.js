import { AppState, Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import * as Notifications from 'expo-notifications';
import { supabase } from './supabaseClient';
import { getState, noteRiderLocation, subscribe } from './riderState';
import { getJobTarget } from './jobTarget';
import { formatOrderRef, pingHeldDeliveryLocation } from './orders';
import { fetchActiveNodes } from './nodes';
import { playArrivalChime } from './arrivalChime';
import { deliveryDueAt, updateBubbleStatus } from './bubbleStatus';
import { ARRIVAL_LOCATION_TASK, PRESENCE_LOCATION_TASK } from './locationTasks';

// Alerts the rider when they reach the pickup or dropoff of any held job —
// whatever screen they're on, and with the app in the background.
//
// Fed from three places: the job screen's and Home's GPS watchers (foreground,
// ~2s fixes), the presence heartbeat's background task while checked in, and
// this module's own background task otherwise (so there is only ever one
// location foreground service). The OS can run the background tasks headless
// with riderState empty, so targets and their arrived flags live on disk.
//
// Pickup arrival is also reported to the server (rider_mark_arrived, portal
// 0087), which alerts the node agent and chimes the customer. For pickups the
// server's verdict wins whenever we have a recent one; the local check only
// decides when the server is unreachable. Dropoff arrival is local only.

const DIR = `${FileSystem.documentDirectory}arrival/`;
const FILE = `${DIR}targets.json`;

const ARRIVE_METERS = 80;
// A coarse fix can put a rider 80m from a pickup they're nowhere near.
const MAX_ACCURACY_METERS = 50;
// Re-arm once the rider has clearly left, so coming back alerts again.
// Same as the server's 80m radius + 50m buffer, so the two never disagree.
const REARM_METERS = 130;

// rider_mark_arrived cadence: often near the pickup, rarely far from it
// (far-away calls only exist to clear an arrival if the rider left quickly).
const SERVER_NEAR_METERS = 1000;
const SERVER_NEAR_INTERVAL_MS = 12_000;
const SERVER_FAR_INTERVAL_MS = 60_000;
// How long a server verdict outranks the local check.
const SERVER_FRESH_MS = 60_000;
// Delivery-location pings from the background: often enough for the
// customer's map, rarely enough for the battery and the server.
const BACKGROUND_PING_GAP_MS = 10_000;

const lastReportAt = new Map(); // orderId -> ms
const serverVerdictAt = new Map(); // orderId -> ms of last successful answer
const reporting = new Set(); // orderIds with a call in flight
const notReportable = new Set(); // orderIds the server said aren't ours / aren't waiting

let cache = null; // [{ key, orderId, stage, lat, lng, ref, arrived, dueAt }]
let lastCoords = null; // latest usable fix, for the bubble when the targets change
let chain = Promise.resolve();
const listeners = new Set();
let watching = false;

function serialize(task) {
  const next = chain.then(task, task);
  chain = next.catch(() => {});
  return next;
}

async function load() {
  if (cache) return cache;
  try {
    const raw = await FileSystem.readAsStringAsync(FILE);
    const parsed = JSON.parse(raw);
    cache = Array.isArray(parsed) ? parsed : [];
  } catch {
    cache = [];
  }
  return cache;
}

async function save(list) {
  cache = list;
  try {
    await FileSystem.makeDirectoryAsync(DIR, { intermediates: true }).catch(() => {});
    await FileSystem.writeAsStringAsync(FILE, JSON.stringify(list));
  } catch (err) {
    console.warn('[Arrival] could not persist targets:', err?.message);
  }
}

function metersBetween(aLat, aLng, bLat, bLng) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/** Has the rider reached this job's current target? */
export function hasArrived(orderId, stage) {
  return Boolean(cache?.find((t) => t.orderId === orderId && t.stage === stage)?.arrived);
}

/** Called with the target ({ orderId, stage, arrived }) whenever an arrived flag flips. */
export function subscribeArrival(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function announce(target) {
  listeners.forEach((fn) => {
    try {
      fn(target);
    } catch (_) {}
  });
  if (!target.arrived) return;

  if (AppState.currentState === 'active') {
    playArrivalChime().catch(() => {});
    return;
  }
  const pickup = target.stage === 'pickup';
  const returning = target.stage === 'return';
  Notifications.scheduleNotificationAsync({
    content: {
      title: returning
        ? "You've arrived with the return"
        : pickup
        ? "You've arrived at the pickup"
        : "You've arrived at the drop-off",
      body: returning
        ? `Order ${target.ref}: hand the parcel back.`
        : pickup
        ? `Order ${target.ref}: collect the parcel from the sender.`
        : `Order ${target.ref}: hand the parcel to the receiver.`,
      sound: Platform.OS === 'ios' ? 'arrival_chime.wav' : undefined,
      channelId: 'arrivals',
      data: { type: 'arrival', orderId: target.orderId, stage: target.stage },
    },
    trigger: null,
  }).catch(() => {});
}

/**
 * Feed one GPS fix. Safe to call from anywhere, as often as you like —
 * each target alerts once per arrival.
 */
export function checkArrival(coords) {
  if (!coords || coords.latitude == null || coords.longitude == null) return Promise.resolve();
  if (Number.isFinite(coords.accuracy) && coords.accuracy > MAX_ACCURACY_METERS) return Promise.resolve();

  return serialize(async () => {
    const list = await load();
    lastCoords = coords;
    noteRiderLocation(coords);
    if (!list.length) return;
    // Keep the customer's map moving whatever screen the rider is on, or with
    // the app in the background (this runs from both background tasks too).
    // Carried orders first: the server only stores pings for those today.
    if (AppState.currentState !== 'active') {
      const ids = [...new Set([
        ...list.filter((t) => t.stage !== 'pickup').map((t) => t.orderId),
        ...list.filter((t) => t.stage === 'pickup').map((t) => t.orderId),
      ])];
      pingHeldDeliveryLocation(ids, coords, BACKGROUND_PING_GAP_MS).catch(() => {});
    }
    const flipped = [];
    const now = Date.now();
    const next = list.map((t) => {
      const d = metersBetween(coords.latitude, coords.longitude, t.lat, t.lng);
      if (t.stage === 'pickup') {
        reportPickup(t, coords, d);
        if (now - (serverVerdictAt.get(t.orderId) || 0) < SERVER_FRESH_MS) return t;
      }
      if (!t.arrived && d <= ARRIVE_METERS) {
        flipped.push({ ...t, arrived: true });
        return { ...t, arrived: true };
      }
      if (t.arrived && d > REARM_METERS) {
        flipped.push({ ...t, arrived: false });
        return { ...t, arrived: false };
      }
      return t;
    });
    updateBubbleStatus(next, coords);
    if (!flipped.length) return;
    await save(next);
    flipped.forEach(announce);
  });
}

function reportPickup(target, coords, distance) {
  const { orderId } = target;
  if (notReportable.has(orderId) || reporting.has(orderId)) return;
  const interval = distance <= SERVER_NEAR_METERS ? SERVER_NEAR_INTERVAL_MS : SERVER_FAR_INTERVAL_MS;
  if (Date.now() - (lastReportAt.get(orderId) || 0) < interval) return;

  lastReportAt.set(orderId, Date.now());
  reporting.add(orderId);
  supabase
    .rpc('rider_mark_arrived', { p_order_id: orderId, p_lat: coords.latitude, p_lng: coords.longitude })
    .then(({ data, error }) => {
      if (error) {
        const msg = (error.message || '').toLowerCase();
        // Reassigned, or already picked up / cancelled — the job list will
        // catch up; stop asking until it does.
        if (
          msg.includes('not assigned to you') ||
          msg.includes('not waiting for pickup') ||
          msg.includes('no pickup position')
        ) {
          notReportable.add(orderId);
        }
        return; // anything else (offline, auth): local check stays in charge
      }
      const row = Array.isArray(data) ? data[0] : data;
      if (!row || typeof row.arrived !== 'boolean') return;
      serverVerdictAt.set(orderId, Date.now());
      return applyServerVerdict(orderId, row.arrived);
    })
    .catch(() => {})
    .finally(() => reporting.delete(orderId));
}

function applyServerVerdict(orderId, arrived) {
  return serialize(async () => {
    const list = await load();
    const idx = list.findIndex((t) => t.orderId === orderId && t.stage === 'pickup');
    if (idx === -1 || list[idx].arrived === arrived) return;
    const updated = { ...list[idx], arrived };
    const next = list.slice();
    next[idx] = updated;
    await save(next);
    announce(updated);
  });
}

/**
 * The rider's "I've arrived" button: report a fresh fix now, skipping the
 * cadence. Resolves to the server row { arrived, arrived_at, notified,
 * distance_m, radius_m }; throws the RPC error (not assigned to you / not
 * waiting for pickup / location is required) for the caller to show.
 */
export async function markArrivedNow(orderId, coords) {
  const { data, error } = await supabase.rpc('rider_mark_arrived', {
    p_order_id: orderId,
    p_lat: coords.latitude,
    p_lng: coords.longitude,
  });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  lastReportAt.set(orderId, Date.now());
  if (typeof row?.arrived === 'boolean') {
    serverVerdictAt.set(orderId, Date.now());
    await applyServerVerdict(orderId, row.arrived);
  }
  return row;
}

TaskManager.defineTask(ARRIVAL_LOCATION_TASK, async ({ data, error }) => {
  if (error) {
    console.warn('[Arrival] location task error:', error.message);
    return;
  }
  const locations = data?.locations || [];
  const latest = locations[locations.length - 1];
  if (!latest?.coords) return;
  await checkArrival(latest.coords);
  if (!(await load()).length) await stopTask();
});

async function stopTask() {
  try {
    if (await Location.hasStartedLocationUpdatesAsync(ARRIVAL_LOCATION_TASK)) {
      await Location.stopLocationUpdatesAsync(ARRIVAL_LOCATION_TASK);
    }
  } catch (_) {}
}

/**
 * Runs our own background task only while there is something to arrive at
 * and the presence heartbeat's task (which also feeds us) isn't running.
 * Never prompts for background permission — check-in already asks.
 */
export async function refreshArrivalTask() {
  try {
    const hasTargets = (await load()).length > 0;
    const presenceRunning = await Location.hasStartedLocationUpdatesAsync(PRESENCE_LOCATION_TASK).catch(
      () => false
    );
    if (!hasTargets || presenceRunning) {
      await stopTask();
      return;
    }
    if (await Location.hasStartedLocationUpdatesAsync(ARRIVAL_LOCATION_TASK)) return;
    const bg = await Location.getBackgroundPermissionsAsync();
    if (bg.status !== 'granted') return; // foreground watchers still cover it
    await Location.startLocationUpdatesAsync(ARRIVAL_LOCATION_TASK, {
      accuracy: Location.Accuracy.High,
      timeInterval: 5000,
      distanceInterval: 10,
      pausesUpdatesAutomatically: false,
      showsBackgroundLocationIndicator: false,
      foregroundService: {
        notificationTitle: 'NodeLink Rider',
        notificationBody: 'On a delivery — you will be alerted when you arrive',
        notificationColor: '#111827',
      },
    });
  } catch (err) {
    console.warn('[Arrival] background location unavailable:', err?.message);
  }
}

/**
 * Rebuilds the target list from the held jobs. Keeps an arrived flag when
 * the target hasn't changed; a stage change (pickup → dropoff) is a new
 * target and starts un-arrived.
 */
export function syncArrivalTargets(jobs, nodes) {
  return serialize(async () => {
    const prev = await load();
    const next = [];
    for (const job of jobs || []) {
      const target = getJobTarget(job, nodes);
      if (!target || target.missing) continue;
      const key = `${job.id}:${target.stage}`;
      const old = prev.find((t) => t.key === key);
      next.push({
        key,
        orderId: job.id,
        stage: target.stage,
        lat: target.latitude,
        lng: target.longitude,
        ref: formatOrderRef(job),
        arrived: old ? old.arrived : false,
        // Countdown for the floating bubble (lib/bubbleStatus.js); drop-off only.
        dueAt: target.stage === 'dropoff' ? deliveryDueAt(job) : null,
      });
    }
    const keys = new Set(next.map((t) => t.key));
    for (const t of prev) {
      if (!keys.has(t.key)) {
        lastReportAt.delete(t.orderId);
        serverVerdictAt.delete(t.orderId);
        notReportable.delete(t.orderId);
      }
    }
    const same =
      next.length === prev.length &&
      next.every(
        (t, i) => t.key === prev[i].key && t.lat === prev[i].lat && t.lng === prev[i].lng && t.dueAt === prev[i].dueAt
      );
    if (!same) await save(next);
    updateBubbleStatus(next, lastCoords);
  }).then(refreshArrivalTask);
}

/** Keeps the targets in step with riderState's held jobs. Call once from the root layout. */
export function watchArrivals() {
  if (watching) return () => {};
  watching = true;
  let lastSig = null;
  let nodes = [];
  fetchActiveNodes()
    .then((list) => {
      nodes = list || [];
      lastSig = null; // re-sync now that the pickup-node fallback is available
      sync(getState());
    })
    .catch(() => {});

  let initial = true;
  const sync = ({ activeJobs, currentNode }) => {
    // At launch the held jobs aren't fetched yet; an empty list then would
    // wipe saved arrived flags and replay the chime for a rider already there.
    if (initial) {
      initial = false;
      if (activeJobs.length === 0) return;
    }
    const sig = JSON.stringify([
      currentNode?.id || null,
      activeJobs.map((j) => [j.id, j.status, j.pickup_lat, j.pickup_lng, j.dropoff_lat, j.dropoff_lng]),
    ]);
    if (sig === lastSig) return;
    lastSig = sig;
    syncArrivalTargets(activeJobs, nodes).catch(() => {});
  };
  sync(getState());
  const unsubscribe = subscribe(sync);
  return () => {
    unsubscribe();
    watching = false;
  };
}
