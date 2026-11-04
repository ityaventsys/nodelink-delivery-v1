import { Alert, AppState, Platform } from 'react-native';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import * as Notifications from 'expo-notifications';
import { pingLocation } from './presence';
import { presenceStore } from './presenceStore';
import { getState, subscribe, clearPresence, checkInToNode } from './riderState';
import { fetchActiveNodes } from './nodes';
import { requestForegroundLocation } from './location';
import { PRESENCE_LOCATION_TASK } from './locationTasks';
import { checkArrival, refreshArrivalTask } from './arrivalWatch';

// Keeps rider_location_ping going the whole time a rider is checked in.
// Portal matching offers orders last to a rider whose last position is older
// than 5 minutes, and the same ping is what auto-checks a rider out when they
// leave the node's geofence — so it has to keep running with the app in the
// background or on another tab, not only while Home is on screen.
//
// Like the SOS trail, the task is defined at module scope (this file is
// imported from the root layout): the OS can wake the app for a background
// fix with no UI mounted, in a JS context where riderState is empty. The task
// therefore pings unconditionally — it only runs while started, and it is
// only started while checked in. The server's answer decides when it stops.

export { PRESENCE_LOCATION_TASK };

const PING_INTERVAL_MS = 30_000;
const MIN_PING_GAP_MS = 25_000; // iOS ignores timeInterval, so throttle here too
// A coarse network fix near the node's edge can land outside the geofence and
// auto-check-out a rider who never moved. Skipping it only costs one ping.
const MAX_ACCURACY_M = 200;

let lastPingAt = 0;
let inFlight = null;
let foregroundTimer = null;
let watching = false;
const checkOutListeners = new Set();

/** Called with { nodeName } when the server checks the rider out on its own. */
export function onAutoCheckOut(fn) {
  checkOutListeners.add(fn);
  return () => checkOutListeners.delete(fn);
}

function usableCoords(coords) {
  if (!coords || coords.latitude == null || coords.longitude == null) return false;
  return !(Number.isFinite(coords.accuracy) && coords.accuracy > MAX_ACCURACY_M);
}

async function sendPing(coords) {
  if (!usableCoords(coords)) return null;
  if (inFlight) return inFlight;
  if (Date.now() - lastPingAt < MIN_PING_GAP_MS) return null;

  lastPingAt = Date.now();
  inFlight = (async () => {
    const data = await pingLocation(coords.latitude, coords.longitude);
    const row = Array.isArray(data) ? data[0] : data;
    // null = network/auth failure: keep going, the next tick retries.
    // dispatched (portal 0176): the rider is carrying a job and either rode
    // off or ran out of time to take more. Quiet, like not_checked_in.
    if (
      row?.action === 'auto_checked_out' ||
      row?.action === 'not_checked_in' ||
      row?.action === 'dispatched'
    ) {
      await handleServerCheckOut(row.action);
    } else if (row?.node_id && getState().currentNode && row.node_id !== getState().currentNode.id) {
      // The server holds the rider at a different node from the one on
      // screen. The server's node is the one offers come from, so show that.
      await adoptServerNode(row.node_id);
    }
    return row;
  })().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

/**
 * Make the app's checked-in node the one the server actually checked the rider
 * into. rider_self_check_in picks the node itself from the position, and every
 * ping answers with that node, so the app's own pick is only a guess. Falls
 * back to `fallback` if the node isn't in the list.
 */
export async function adoptServerNode(nodeId, fallback = null) {
  let node = null;
  if (nodeId) {
    const nodes = await fetchActiveNodes().catch(() => []);
    node = nodes.find((n) => n.id === nodeId) || null;
  }
  node = node || fallback;
  if (!node) return null;
  checkInToNode(node);
  await presenceStore.set(node).catch(() => {});
  return node;
}

async function handleServerCheckOut(action) {
  const nodeName = getState().currentNode?.name || (await presenceStore.get())?.name || null;
  await stopPresenceHeartbeat();
  await presenceStore.clear().catch(() => {});
  clearPresence();

  // not_checked_in / dispatched are expected (out delivering, or checked out
  // elsewhere) — only a geofence exit with nothing loaded is news.
  if (action !== 'auto_checked_out') return;
  checkOutListeners.forEach((fn) => fn({ nodeName }));
  if (AppState.currentState !== 'active') {
    Notifications.scheduleNotificationAsync({
      content: {
        title: 'Checked out of service node',
        body: nodeName
          ? `You left ${nodeName}, so you've been checked out. Check in again to receive orders.`
          : "You left the service node, so you've been checked out. Check in again to receive orders.",
        channelId: 'orders',
      },
      trigger: null,
    }).catch(() => {});
  }
}

/**
 * Feed a position the UI already has (e.g. Home's map watcher). Throttled, and
 * a no-op unless the rider is checked in.
 */
export function notePresencePosition(coords) {
  if (!getState().currentNode) return;
  sendPing(coords).catch(() => {});
}

/**
 * Manual refresh: ping straight away, skipping the 25s throttle, so the
 * server's inside/outside verdict (and any auto-checkout) shows up now.
 * Resolves to the ping row, or null when not checked in or it failed.
 */
export async function pingPresenceNow(coords) {
  if (!getState().currentNode) return null;
  if (inFlight) await inFlight.catch(() => {});
  lastPingAt = 0;
  return sendPing(coords).catch(() => null);
}

TaskManager.defineTask(PRESENCE_LOCATION_TASK, async ({ data, error }) => {
  if (error) {
    console.warn('[Presence] location task error:', error.message);
    return;
  }
  const locations = data?.locations || [];
  const latest = locations[locations.length - 1];
  if (!latest?.coords) return;
  // While this task runs, it is also the arrival watcher's background feed.
  checkArrival(latest.coords).catch(() => {});
  await sendPing(latest.coords).catch(() => {});
});

async function foregroundTick() {
  if (inFlight || Date.now() - lastPingAt < MIN_PING_GAP_MS) return;
  const { position } = await requestForegroundLocation();
  await sendPing(position?.coords).catch(() => {});
}

async function startBackgroundUpdates() {
  try {
    if (await Location.hasStartedLocationUpdatesAsync(PRESENCE_LOCATION_TASK)) return true;
    const bg = await Location.getBackgroundPermissionsAsync();
    if (bg.status !== 'granted') return false;
    await Location.startLocationUpdatesAsync(PRESENCE_LOCATION_TASK, {
      accuracy: Location.Accuracy.High,
      timeInterval: PING_INTERVAL_MS,
      distanceInterval: 0,
      pausesUpdatesAutomatically: false,
      showsBackgroundLocationIndicator: false,
      foregroundService: {
        notificationTitle: 'NodeLink Rider',
        notificationBody: 'Checked in — sharing your location for order matching',
        notificationColor: '#111827',
      },
    });
    return true;
  } catch (err) {
    console.warn('[Presence] background location unavailable:', err?.message);
    return false;
  }
}

/**
 * Starts (or upgrades to background) the heartbeat. Idempotent. The
 * foreground timer always runs too: it covers riders who declined
 * background location, and iOS, which may deliver no fixes while stationary.
 */
export async function startPresenceHeartbeat() {
  if (!foregroundTimer) {
    foregroundTimer = setInterval(() => {
      if (AppState.currentState === 'active') foregroundTick().catch(() => {});
    }, PING_INTERVAL_MS);
  }
  const started = await startBackgroundUpdates();
  refreshArrivalTask().catch(() => {}); // hand over: only one location service at a time
  return started;
}

export async function stopPresenceHeartbeat() {
  if (foregroundTimer) {
    clearInterval(foregroundTimer);
    foregroundTimer = null;
  }
  try {
    if (await Location.hasStartedLocationUpdatesAsync(PRESENCE_LOCATION_TASK)) {
      await Location.stopLocationUpdatesAsync(PRESENCE_LOCATION_TASK);
    }
  } catch (_) {}
  refreshArrivalTask().catch(() => {}); // arrival watcher takes over its own feed
}

/**
 * Right after a successful check-in: the check-in itself already stored the
 * rider's position, so the next ping isn't due for a full interval.
 */
export function markCheckedInNow() {
  lastPingAt = Date.now();
}

/**
 * Asks for "Allow all the time" location, explaining why first. Without it
 * the heartbeat only runs while the app is open, and a rider who locks their
 * phone at the node drops to the back of the queue after 5 minutes.
 */
export async function requestBackgroundPresencePermission() {
  try {
    const current = await Location.getBackgroundPermissionsAsync();
    if (current.status === 'granted') return startPresenceHeartbeat();
    if (!current.canAskAgain) return false;
  } catch (_) {
    return false;
  }

  const accepted = await new Promise((resolve) => {
    // Google Play's "prominent disclosure" for background location: it must
    // name every use declared in Play Console and say "even when the app is
    // closed or not in use", before the system prompt.
    Alert.alert(
      'Stay first in line for orders',
      'NodeLink Rider collects your location to offer you nearby delivery jobs, show customers where their parcel is, detect when you arrive at a pickup, and send your position to NodeLink if you press SOS. This happens while you are checked in or on a delivery, even when the app is closed or not in use. Riders whose location stops updating are offered orders last.\n\n' +
        (Platform.OS === 'android'
          ? 'On the next screen, choose "Allow all the time".'
          : 'Choose "Change to Always Allow" when asked.'),
      [
        { text: 'Not now', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Continue', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) }
    );
  });
  if (!accepted) return false;

  try {
    const { status } = await Location.requestBackgroundPermissionsAsync();
    if (status !== 'granted') return false;
  } catch (_) {
    return false;
  }
  return startPresenceHeartbeat();
}

/**
 * Runs the heartbeat whenever riderState says the rider is checked in —
 * fresh check-in, or restored from presenceStore on launch (the first ping
 * then goes out immediately and reconciles with the server). Call once from
 * the root layout.
 */
export function watchPresenceHeartbeat() {
  if (watching) return () => {};
  watching = true;
  let running = false;
  const sync = ({ currentNode }) => {
    if (currentNode && !running) {
      running = true;
      startPresenceHeartbeat()
        .then(() => foregroundTick())
        .catch(() => {});
    } else if (!currentNode && running) {
      running = false;
      stopPresenceHeartbeat().catch(() => {});
    }
  };
  sync(getState());
  const unsubscribe = subscribe(sync);
  return () => {
    unsubscribe();
    watching = false;
  };
}
