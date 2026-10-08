import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { supabase } from './supabaseClient';
import { session } from './session';
import { ensureRiderSession, onSignOut } from './authSession';

// Rider discipline (portal migration 0088 — spec in the portal repo,
// supabase/docs/2026-10-03_rider_discipline_spec_for_mobile.md).
// The server enforces every block: a sanctioned rider can't check in or
// accept whatever the app does. This module only reads the rider's state so
// the app can explain it — what happened, until when, what's next, how to
// appeal. Login is never blocked.

// The spec's floor for routine refreshes. Pushes, a rider_blocked error and a
// finished countdown refresh straight away (`force`).
const MIN_REFRESH_MS = 60 * 1000;
const DISMISSED_WARNING_KEY = 'nodelink_rider_dismissed_warning_v1';

export const STEP_TEXT = {
  warning: 'Warning',
  coaching: 'Coaching session',
  '2h': '2-hour suspension',
  '6h': '6-hour suspension',
  '24h': '24-hour suspension',
  '7d': '7-day suspension',
  '15d': '15-day suspension',
  '30d': '30-day suspension',
  hold: 'Hold until cash is remitted',
  indefinite: 'Suspension pending review',
  deactivate: 'Deactivation',
};

export function stepText(step) {
  return STEP_TEXT[step] || step || '';
}

let state = {
  data: null, // last rider_my_discipline payload
  clockOffsetMs: 0, // server_time − phone clock, taken when `data` arrived
  dismissedWarningId: null,
  loaded: false,
};
let lastFetchAt = 0;
let loadedRiderId = null;
let inFlight = null;
let expiryTimer = null;

const listeners = new Set();

function emit() {
  listeners.forEach((fn) => fn(state));
}

function setState(patch) {
  state = { ...state, ...patch };
  emit();
}

export function getDiscipline() {
  return state;
}

export function subscribeDiscipline(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useDiscipline() {
  const [snapshot, setSnapshot] = useState(state);
  useEffect(() => subscribeDiscipline(setSnapshot), []);
  return snapshot;
}

/** The server's "now" — countdowns run against this, not the phone clock. */
export function serverNow() {
  return Date.now() + state.clockOffsetMs;
}

/** Milliseconds until `endsAt` on the server's clock; null when open-ended. */
export function msRemaining(endsAt) {
  if (!endsAt) return null;
  const end = Date.parse(endsAt);
  if (Number.isNaN(end)) return null;
  return Math.max(0, end - serverNow());
}

export function formatCountdown(ms) {
  if (ms == null) return '';
  const totalMin = Math.ceil(ms / 60000);
  if (totalMin < 1) return 'Less than a minute left';
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const mins = totalMin % 60;
  if (days > 0) return `${days} d ${hours} h left`;
  if (hours > 0) return `${hours} h ${mins} min left`;
  return `${mins} min left`;
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Africa/Lagos is UTC+1 all year (no DST), so shifting by an hour and reading
// the UTC fields gives Lagos time whatever timezone the phone is set to.
function lagosParts(iso) {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return new Date(t + 60 * 60 * 1000);
}

/** e.g. "Sat 03 Oct, 16:30" in Lagos time. */
export function formatLagosDateTime(iso) {
  const d = lagosParts(iso);
  if (!d) return '';
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${formatLagosDate(iso)}, ${hh}:${mm}`;
}

/** e.g. "Sat 03 Oct" in Lagos time. */
export function formatLagosDate(iso) {
  const d = lagosParts(iso);
  if (!d) return '';
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${DAYS[d.getUTCDay()]} ${day} ${MONTHS[d.getUTCMonth()]}`;
}

/** The sanction behind the current block, if the server recorded one. */
export function getBlockSanction(data = state.data) {
  const block = data?.block;
  if (!block) return null;
  const sanctions = Array.isArray(data.sanctions) ? data.sanctions : [];
  if (block.sanction_id) {
    return sanctions.find((s) => s.id === block.sanction_id) || null;
  }
  // Deactivated / legacy suspended carry no sanction_id: use the latest
  // matching record.
  if (block.kind === 'deactivated') {
    return sanctions.find((s) => s.step === 'deactivate') || null;
  }
  return null;
}

/** The warning the home banner is about (newest first from the server). */
export function getWarningSanction(data = state.data) {
  if (data?.state !== 'warning') return null;
  const sanctions = Array.isArray(data.sanctions) ? data.sanctions : [];
  return (
    sanctions.find((s) => s.status === 'recorded' && (s.step === 'warning' || s.step === 'coaching')) ||
    sanctions[0] ||
    null
  );
}

/** True for the error check-in / accept return for a blocked rider. */
export function isRiderBlockedError(error) {
  const hint = error?.hint;
  return typeof hint === 'string' && hint.startsWith('rider_blocked:');
}

function scheduleExpiryRefresh() {
  if (expiryTimer) {
    clearTimeout(expiryTimer);
    expiryTimer = null;
  }
  const remaining = msRemaining(state.data?.block?.ends_at);
  if (remaining == null) return;
  // No push is sent when a suspension runs out: re-read when the countdown
  // hits zero. If the server still shows it as running, try again in a minute.
  const delay = remaining > 0 ? remaining + 1500 : MIN_REFRESH_MS;
  expiryTimer = setTimeout(() => {
    expiryTimer = null;
    refreshDiscipline({ force: true }).catch(() => {});
  }, Math.min(delay, 2 ** 31 - 1));
}

/**
 * Reads the rider's discipline state (rider_my_discipline). Routine callers
 * are throttled to once a minute; pass `force` for a push, a rider_blocked
 * error or an expired countdown. Returns the payload, or the last known one
 * on failure.
 */
export async function refreshDiscipline({ force = false } = {}) {
  if (inFlight) return inFlight;

  inFlight = (async () => {
    try {
      const sess = await session.get();
      if (!sess?.riderId) {
        resetDiscipline();
        return null;
      }
      // A different rider signed in on this phone: drop the last rider's state.
      if (loadedRiderId && loadedRiderId !== sess.riderId) resetDiscipline();
      if (!force && state.loaded && Date.now() - lastFetchAt < MIN_REFRESH_MS) {
        return state.data;
      }
      await ensureRiderSession().catch(() => {});
      const { data, error } = await supabase.rpc('rider_my_discipline');
      if (error || !data || typeof data !== 'object') return state.data;

      lastFetchAt = Date.now();
      loadedRiderId = sess.riderId;
      const serverTime = Date.parse(data.server_time);
      setState({
        data,
        clockOffsetMs: Number.isNaN(serverTime) ? 0 : serverTime - Date.now(),
        loaded: true,
      });
      scheduleExpiryRefresh();
      return data;
    } catch (_) {
      return state.data;
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

/** Clears everything on sign-out so the next rider never sees stale state. */
export function resetDiscipline() {
  if (expiryTimer) {
    clearTimeout(expiryTimer);
    expiryTimer = null;
  }
  lastFetchAt = 0;
  loadedRiderId = null;
  setState({ data: null, clockOffsetMs: 0, loaded: false });
}

onSignOut(resetDiscipline);

export function dismissWarning(sanctionId) {
  if (!sanctionId) return;
  setState({ dismissedWarningId: sanctionId });
  SecureStore.setItemAsync(DISMISSED_WARNING_KEY, String(sanctionId)).catch(() => {});
}

/**
 * Submits a rider's appeal (rider_appeal_sanction). The server allows one per
 * sanction, inside the appeal window; its message is already rider-readable.
 * An appeal does not pause the suspension.
 */
export async function appealSanction(sanctionId, message) {
  const text = String(message || '').trim();
  if (text.length < 10) throw new Error('Explain what happened (at least 10 characters).');
  if (text.length > 2000) throw new Error('Keep your explanation under 2000 characters.');

  await ensureRiderSession().catch(() => {});
  const { data, error } = await supabase.rpc('rider_appeal_sanction', {
    p_sanction_id: sanctionId,
    p_message: text,
  });
  if (error) {
    const raw = String(error.message || '').replace(/^rider_appeal_sanction:\s*/i, '');
    throw new Error(raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : 'Could not send your appeal.');
  }
  await refreshDiscipline({ force: true });
  return data;
}

/**
 * Keeps the discipline state fresh for the life of the app: on start and each
 * time the app returns to the foreground. Returns a cleanup function.
 */
export function watchDiscipline() {
  SecureStore.getItemAsync(DISMISSED_WARNING_KEY)
    .then((id) => {
      if (id) setState({ dismissedWarningId: id });
    })
    .catch(() => {});

  refreshDiscipline().catch(() => {});
  const sub = AppState.addEventListener('change', (next) => {
    if (next === 'active') refreshDiscipline().catch(() => {});
  });

  return () => {
    sub.remove();
    if (expiryTimer) {
      clearTimeout(expiryTimer);
      expiryTimer = null;
    }
  };
}
