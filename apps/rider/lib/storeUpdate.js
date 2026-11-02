import { Linking, Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { getState } from './riderState';

// Google Play's in-app updates (expo-in-app-updates, Play Core): Play itself
// knows a newer version is out, so nothing on our side has to be told.
// Only works on an install from Play — a dev build, an EAS preview APK or a
// sideload makes every call fail, which we treat as "no update".
//
// The REQUIRED case (portal 0101 min_version) is UpdateRequiredGate; this is
// the optional one. A flexible update installs (restarting the app) the
// moment its background download ends, which could land mid-delivery, so the
// rider app only uses Play's immediate update, and only offers it while the
// rider holds no jobs.

const PLAY_URL = 'https://play.google.com/store/apps/details?id=ng.nodelink.rider';
const DISMISSED_KEY = 'nodelink_update_dismissed_v1'; // { version, at }
const ASK_AGAIN_MS = 24 * 3600_000;

// Loaded on first use: a build made before the module was added (an older dev
// client) has no native side, and requiring it would throw at launch.
let inAppUpdates;
function playUpdates() {
  if (inAppUpdates === undefined) {
    try {
      inAppUpdates = require('expo-in-app-updates');
    } catch (_) {
      inAppUpdates = null;
    }
  }
  return inAppUpdates;
}

/** Play's answer, or null when it can't be asked (not a Play install, offline, iOS). */
export async function checkStoreUpdate() {
  if (Platform.OS !== 'android' || !playUpdates()) return null;
  try {
    const info = await playUpdates().checkForUpdate();
    return info?.updateAvailable ? info : null;
  } catch (_) {
    return null;
  }
}

/**
 * "Update now": Play's full-screen (immediate) update when Play allows it,
 * else the store page.
 */
export async function openStoreUpdate(storeUrl) {
  const info = await checkStoreUpdate();
  if (info?.immediateAllowed) {
    try {
      if (await playUpdates().startUpdate(true)) return;
    } catch (_) {}
  }
  Linking.openURL(storeUrl || PLAY_URL).catch(() => {});
}

async function dismissedRecently(version) {
  try {
    const raw = await SecureStore.getItemAsync(DISMISSED_KEY);
    const saved = raw ? JSON.parse(raw) : null;
    return !!saved && String(saved.version) === String(version) && Date.now() - saved.at < ASK_AGAIN_MS;
  } catch (_) {
    return false;
  }
}

async function rememberDismissed(version) {
  await SecureStore.setItemAsync(DISMISSED_KEY, JSON.stringify({ version: String(version), at: Date.now() })).catch(
    () => {}
  );
}

let offering = false;

/**
 * Offers Play's immediate update once a day per new version, never while the
 * rider holds a job: Google's own full-screen "Update available". Backing out
 * of it waits a day before asking again.
 */
export async function offerStoreUpdate() {
  if (offering || getState().activeJobs.length > 0) return;
  offering = true;
  try {
    const info = await checkStoreUpdate();
    if (!info?.immediateAllowed) return;
    const version = info.storeVersion ?? 'unknown';
    if (await dismissedRecently(version)) return;
    const subs = [];
    const stop = () => subs.splice(0).forEach((remove) => remove());
    subs.push(
      playUpdates().addUpdateListener('updateCancelled', () => {
        stop();
        rememberDismissed(version);
      }),
      playUpdates().addUpdateListener('updateCompleted', stop)
    );
    const started = await playUpdates().startUpdate(true).catch(() => false);
    if (!started) stop();
  } finally {
    offering = false;
  }
}
