import { Linking, Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

// Google Play's in-app updates (expo-in-app-updates, Play Core): Play itself
// knows a newer version is out, so nothing on our side has to be told.
// Only works on an install from Play — a dev build, an EAS preview APK or a
// sideload makes every call fail, which we treat as "no update".
//
// The REQUIRED case (portal 0101 min_version) is UpdateRequiredGate; this is
// the optional one. A flexible update downloads in the background, and the
// library installs it (restarting the app) as soon as it's downloaded.

const PLAY_URL = 'https://play.google.com/store/apps/details?id=ng.nodelink.client';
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
 * Offers Play's flexible update once a day per new version: Google's own
 * "Update available" sheet. Dismissing it waits a day before asking again.
 */
export async function offerStoreUpdate() {
  if (offering) return;
  offering = true;
  try {
    const info = await checkStoreUpdate();
    if (!info?.flexibleAllowed) return;
    const version = info.storeVersion ?? 'unknown';
    if (await dismissedRecently(version)) return;
    const subs = [];
    const stop = () => subs.splice(0).forEach((remove) => remove());
    subs.push(
      playUpdates().addUpdateListener('updateCancelled', () => {
        stop();
        rememberDismissed(version);
      }),
      playUpdates().addUpdateListener('updateDownloaded', stop)
    );
    const started = await playUpdates().startUpdate(false).catch(() => false);
    if (!started) stop();
  } finally {
    offering = false;
  }
}
