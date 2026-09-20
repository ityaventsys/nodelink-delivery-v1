import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import * as Crypto from 'expo-crypto';
import * as Haptics from 'expo-haptics';
import * as Location from 'expo-location';
import { classifySosError, fetchMyActiveSos, markSosSafe, triggerSos as triggerSosRpc } from './api';
import { readState, updateState } from './storage';
import {
  endIncidentLocally,
  flushLocations,
  setIncidentEndedHandler,
  setLocationTickHandler,
  startSosLocationUpdates,
} from './locationTask';
import { processMediaQueue, startAudioRecording, stopAudioRecording } from './media';
import { ensureRiderSession } from '../authSession';
import { getCachedLocation } from '../location';
import { onNetworkRestored } from '../network';

// Orchestrates a rider SOS end to end. Spec:
// nodelink-portal/supabase/docs/2026-09-20_rider_sos_spec_for_mobile.md
//
// Rules that shape this file:
//  - One press = zero further input. Nothing here shows an error to the rider.
//  - A press is written to disk first, then sent; it is retried until the
//    server accepts it, across app restarts.
//  - Never wait for GPS. Send with whatever we have (or nothing).

// Record ambient audio in 45 s segments as soon as an incident starts. Flip to
// false if product wants recording to be opt-in from the rider's side.
const AUTO_RECORD_AUDIO = true;

const PRESS_DEBOUNCE_MS = 2_000;
const FIX_TIMEOUT_MS = 1_500;
const MAX_QUEUED_PRESSES = 3;
const POLL_MS = 60_000;

const INITIAL_VIEW = {
  active: false, // an incident exists on the server
  sending: false, // presses queued locally, not accepted yet
  acknowledged: false,
  markedSafe: false,
  justSent: false, // brief, subtle confirmation on the button
};

let view = INITIAL_VIEW;
const listeners = new Set();
let justSentTimer = null;

function setView(patch) {
  view = { ...view, ...patch };
  listeners.forEach((fn) => fn(view));
}

function viewFromState(s) {
  return {
    active: !!s.ticketId,
    sending: s.pendingPresses.length > 0,
    acknowledged: !!s.acknowledged,
    markedSafe: !!s.markedSafe,
  };
}

async function refreshView() {
  setView(viewFromState(await readState()));
}

export function getSosView() {
  return view;
}

export function subscribeSos(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useSosState() {
  const [snapshot, setSnapshot] = useState(view);
  useEffect(() => {
    setSnapshot(view);
    return subscribeSos(setSnapshot);
  }, []);
  return snapshot;
}

// ---------- press ----------

async function quickFix() {
  try {
    const perm = await Location.getForegroundPermissionsAsync();
    if (perm.status !== 'granted') return null;
    const fresh = Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    const timeout = new Promise((resolve) => setTimeout(() => resolve(null), FIX_TIMEOUT_MS));
    const pos = await Promise.race([fresh, timeout]);
    if (pos?.coords) return pos.coords;
    const last = await Location.getLastKnownPositionAsync({});
    return last?.coords || null;
  } catch {
    return null;
  }
}

let lastPressAt = 0;

/** Called when the rider completes the SOS gesture. Never throws, never blocks on the network. */
export async function pressSos() {
  const now = Date.now();
  if (now - lastPressAt < PRESS_DEBOUNCE_MS) return;
  lastPressAt = now;

  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});

  let coords = getCachedLocation();
  const press = {
    clientEventId: Crypto.randomUUID(),
    triggeredAt: new Date(now).toISOString(),
    lat: coords?.latitude ?? null,
    lng: coords?.longitude ?? null,
    accuracyM: coords?.accuracy ?? null,
  };

  // Disk first: if the app dies in the next second the press still goes out.
  await updateState((s) =>
    s.pendingPresses.length >= MAX_QUEUED_PRESSES
      ? s
      : { ...s, pendingPresses: [...s.pendingPresses, press] }
  );
  clearTimeout(justSentTimer);
  setView({ justSent: true, sending: true });
  justSentTimer = setTimeout(() => setView({ justSent: false }), 4_000);

  // The trail starts now, even before the ticket exists; points buffer until it does.
  startSosLocationUpdates().catch(() => {});

  if (press.lat == null) {
    coords = await quickFix();
    if (coords) {
      await updateState((s) => ({
        ...s,
        pendingPresses: s.pendingPresses.map((p) =>
          p.clientEventId === press.clientEventId
            ? { ...p, lat: coords.latitude, lng: coords.longitude, accuracyM: coords.accuracy ?? null }
            : p
        ),
      }));
    }
  }
  drain();
}

// ---------- send loop ----------

let draining = false;
let retryTimer = null;
let retryDelay = 2_000;

function scheduleDrain() {
  clearTimeout(retryTimer);
  retryTimer = setTimeout(drain, retryDelay);
  retryDelay = Math.min(retryDelay * 2, 30_000);
}

/** Sends queued presses, then a pending "I'm safe". Retries itself until everything is accepted. */
export async function drain() {
  if (draining) return;
  draining = true;
  let retry = false;
  try {
    for (;;) {
      const s = await readState();
      const press = s.pendingPresses[0];
      if (!press) break;
      try {
        const res = await triggerSosRpc({
          lat: press.lat,
          lng: press.lng,
          accuracyM: press.accuracyM,
          clientEventId: press.clientEventId,
          triggeredAt: press.triggeredAt,
        });
        await updateState((cur) => ({
          ...cur,
          ticketId: res.ticketId,
          incidentId: res.incidentId,
          triggeredAt: cur.triggeredAt || press.triggeredAt,
          // A press (new or repeat) re-rings the control room and resets both flags server-side.
          acknowledged: false,
          markedSafe: false,
          safePending: false,
          pendingPresses: cur.pendingPresses.filter((p) => p.clientEventId !== press.clientEventId),
        }));
        retryDelay = 2_000;
        startIncidentServices();
      } catch (err) {
        const kind = classifySosError(err);
        if (kind === 'coords') {
          await updateState((cur) => ({
            ...cur,
            pendingPresses: cur.pendingPresses.map((p) =>
              p.clientEventId === press.clientEventId ? { ...p, lat: null, lng: null, accuracyM: null } : p
            ),
          }));
          continue;
        }
        if (kind === 'auth') await ensureRiderSession(true);
        retry = true;
        break;
      }
    }

    const s = await readState();
    if (!retry && s.safePending && s.ticketId) {
      try {
        await markSosSafe(s.ticketId);
        await updateState((cur) => ({ ...cur, safePending: false }));
      } catch (err) {
        const kind = classifySosError(err);
        if (kind === 'inactive') await endIncidentLocally();
        else {
          if (kind === 'auth') await ensureRiderSession(true);
          retry = true;
        }
      }
    }
  } catch (err) {
    console.warn('[SOS] drain error:', err?.message || err);
    retry = true;
  } finally {
    draining = false;
  }
  await refreshView();
  if (retry) scheduleDrain();
}

// ---------- incident services ----------

let pollTimer = null;

function startIncidentServices() {
  startSosLocationUpdates().catch(() => {});
  if (AUTO_RECORD_AUDIO) startAudioRecording();
  flushLocations();
  processMediaQueue();
  if (!pollTimer) pollTimer = setInterval(pollServer, POLL_MS);
}

function stopIncidentServices() {
  clearInterval(pollTimer);
  pollTimer = null;
  stopAudioRecording().catch(() => {});
}

async function pollServer() {
  try {
    const row = await fetchMyActiveSos();
    const local = await readState();
    if (!row) {
      if (local.ticketId && !local.pendingPresses.length) await endIncidentLocally();
      return;
    }
    await updateState((cur) => ({
      ...cur,
      acknowledged: row.acknowledged,
      markedSafe: row.markedSafe || cur.safePending,
    }));
    await refreshView();
  } catch (_) {
    // offline — keep local state
  }
}

setIncidentEndedHandler(() => {
  stopIncidentServices();
  refreshView();
});
setLocationTickHandler(() => {
  drain();
});

// ---------- rider actions ----------

/** "I'm safe now — tell the team". Only adds a note; it never closes or silences the incident. */
export async function markSafe() {
  const s = await readState();
  if (!s.ticketId) return;
  await updateState((cur) => ({ ...cur, markedSafe: true, safePending: true }));
  await refreshView();
  drain();
}

// ---------- lifecycle ----------

let started = false;

/** Restores SOS state after a restart and wires retry triggers. Call once from the root layout. */
export async function initSos() {
  if (started) return;
  started = true;

  AppState.addEventListener('change', (next) => {
    if (next !== 'active') return;
    refreshView().then(() => {
      drain();
      processMediaQueue();
    });
  });
  onNetworkRestored(() => {
    drain();
    flushLocations();
    processMediaQueue();
  });

  await resumeSos();
}

/** Also call after login: picks up an incident opened before this session started. */
export async function resumeSos() {
  await refreshView();
  processMediaQueue();
  drain();

  const local = await readState();
  try {
    const row = await fetchMyActiveSos();
    if (row) {
      await updateState((cur) => ({
        ...cur,
        ticketId: row.ticketId,
        incidentId: row.incidentId,
        triggeredAt: row.triggeredAt,
        acknowledged: row.acknowledged,
        markedSafe: row.markedSafe || cur.safePending,
      }));
      await refreshView();
      startIncidentServices();
    } else if (local.ticketId && !local.pendingPresses.length) {
      await endIncidentLocally(); // staff closed it while we were away
    } else if (local.pendingPresses.length) {
      startSosLocationUpdates().catch(() => {});
    }
  } catch (_) {
    // Offline or session not ready: trust local state and keep going.
    if (local.ticketId) startIncidentServices();
    else if (local.pendingPresses.length) startSosLocationUpdates().catch(() => {});
  }
}
