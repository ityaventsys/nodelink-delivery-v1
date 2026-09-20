import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { classifySosError, sendLocationBatch } from './api';
import {
  MAX_BUFFERED_POINTS,
  EMPTY_STATE,
  readLocations,
  readState,
  updateLocations,
  updateState,
} from './storage';
import { ensureRiderSession } from '../authSession';

// Location trail for an active SOS incident. The task is defined at module
// scope (imported from the root layout) because TaskManager needs the
// definition to exist before the OS wakes the app for a background fix —
// which can happen with no UI mounted at all.

export const SOS_LOCATION_TASK = 'nodelink-rider-sos-location';

const POINT_INTERVAL_MS = 10_000;
const MIN_POINT_GAP_MS = 4_000; // iOS ignores timeInterval, so throttle here too
const MAX_POINTS_PER_CALL = 100; // server limit

let onIncidentEnded = null;
export function setIncidentEndedHandler(fn) {
  onIncidentEnded = fn;
}

// Lets the manager retry queued presses whenever the OS wakes us for a fix,
// even if the app was killed while offline.
let onTick = null;
export function setLocationTickHandler(fn) {
  onTick = fn;
}

let foregroundWatch = null;

function toPoint(loc) {
  const c = loc.coords;
  return {
    lat: c.latitude,
    lng: c.longitude,
    accuracy_m: Number.isFinite(c.accuracy) ? Math.round(c.accuracy) : null,
    speed_mps: Number.isFinite(c.speed) && c.speed >= 0 ? Number(c.speed.toFixed(1)) : null,
    at: new Date(loc.timestamp || Date.now()).toISOString(),
  };
}

export async function ingestLocations(locations) {
  const points = (locations || []).map(toPoint);
  if (!points.length) return;
  await updateLocations((buffer) => {
    const merged = [...buffer];
    for (const p of points.sort((a, b) => (a.at < b.at ? -1 : 1))) {
      const last = merged[merged.length - 1];
      if (last && Date.parse(p.at) - Date.parse(last.at) < MIN_POINT_GAP_MS) continue;
      merged.push(p);
    }
    return merged.length > MAX_BUFFERED_POINTS ? merged.slice(-MAX_BUFFERED_POINTS) : merged;
  });
  await flushLocations();
}

let flushing = null;
/** Sends buffered points in batches of 100. Safe to call from anywhere, any time. */
export function flushLocations() {
  if (!flushing) {
    flushing = doFlush()
      .catch((err) => console.warn('[SOS] location flush failed:', err?.message || err))
      .finally(() => {
        flushing = null;
      });
  }
  return flushing;
}

async function doFlush() {
  const { ticketId } = await readState();
  if (!ticketId) return; // press still queued — points wait in the buffer

  for (;;) {
    const buffer = await readLocations();
    if (!buffer.length) return;
    const batch = buffer.slice(0, MAX_POINTS_PER_CALL);
    try {
      await sendLocationBatch(ticketId, batch);
    } catch (err) {
      const kind = classifySosError(err);
      if (kind === 'inactive') {
        await endIncidentLocally();
      } else if (kind === 'auth') {
        await ensureRiderSession(true);
      }
      return; // anything else: keep the points, next tick retries
    }
    // Appends only ever go on the back, so the sent batch is still the front.
    await updateLocations((cur) => cur.slice(batch.length));
  }
}

/** Staff closed the incident (or it isn't ours): stop pinging and forget it. */
export async function endIncidentLocally() {
  await stopSosLocationUpdates();
  await updateLocations(() => []);
  await updateState((s) => ({ ...EMPTY_STATE, pendingPresses: s.pendingPresses }));
  if (onIncidentEnded) onIncidentEnded();
}

TaskManager.defineTask(SOS_LOCATION_TASK, async ({ data, error }) => {
  if (error) {
    console.warn('[SOS] location task error:', error.message);
    return;
  }
  const state = await readState();
  if (!state.ticketId && !state.pendingPresses.length) {
    await stopSosLocationUpdates();
    return;
  }
  await ingestLocations(data?.locations);
  if (onTick) onTick();
});

export async function startSosLocationUpdates() {
  try {
    if (await Location.hasStartedLocationUpdatesAsync(SOS_LOCATION_TASK)) return true;
  } catch (_) {}

  const options = {
    accuracy: Location.Accuracy.High,
    timeInterval: POINT_INTERVAL_MS,
    distanceInterval: 0,
    pausesUpdatesAutomatically: false,
    showsBackgroundLocationIndicator: false,
    // Android requires a persistent notification for this service. Keep it bland.
    foregroundService: {
      notificationTitle: 'NodeLink Rider',
      notificationBody: 'Running',
      notificationColor: '#111827',
    },
  };

  try {
    await Location.startLocationUpdatesAsync(SOS_LOCATION_TASK, options);
    return true;
  } catch (firstErr) {
    // Usually a missing background permission. Ask once and retry.
    try {
      const { status } = await Location.requestBackgroundPermissionsAsync();
      if (status === 'granted') {
        await Location.startLocationUpdatesAsync(SOS_LOCATION_TASK, options);
        return true;
      }
    } catch (_) {}
    console.warn('[SOS] background location unavailable, using foreground watch:', firstErr?.message);
  }

  // Degraded mode: still streams while the app is open.
  try {
    if (!foregroundWatch) {
      foregroundWatch = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, timeInterval: POINT_INTERVAL_MS, distanceInterval: 0 },
        (loc) => {
          ingestLocations([loc]).catch(() => {});
        }
      );
    }
  } catch (err) {
    console.warn('[SOS] foreground location watch failed:', err?.message);
  }
  return false;
}

export async function stopSosLocationUpdates() {
  try {
    if (foregroundWatch) {
      foregroundWatch.remove();
      foregroundWatch = null;
    }
    if (await Location.hasStartedLocationUpdatesAsync(SOS_LOCATION_TASK)) {
      await Location.stopLocationUpdatesAsync(SOS_LOCATION_TASK);
    }
  } catch (_) {}
}
