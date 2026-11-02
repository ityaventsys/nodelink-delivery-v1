import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import * as SecureStore from 'expo-secure-store';

// Floating app icon over other apps while the rider app is in the background
// (Android only — iOS has no equivalent). Native side: modules/rider-overlay.
// Opt-in per sign-in: the choice is cleared on sign-out (see session.clear()).
const PREF_KEY = 'nodelink_overlay_bubble_enabled_v1';

// Null on iOS and on a binary built before the module existed.
const Native = Platform.OS === 'android' ? requireOptionalNativeModule('RiderOverlay') : null;

export function isOverlaySupported() {
  return Boolean(Native);
}

export function hasOverlayPermission() {
  try {
    return Boolean(Native?.canDrawOverlays());
  } catch (_) {
    return false;
  }
}

/**
 * The pill under the bubble icon: `text` as-is (an ETA), or a countdown the
 * native side keeps ticking when `deadlineAt` (ms) is given. Nothing clears
 * it. No-op on iOS and on a binary built before setStatus existed.
 * @param {{ text?: string|null, deadlineAt?: number|null } | null} status
 */
export function setOverlayStatus(status) {
  if (typeof Native?.setStatus !== 'function') return;
  try {
    Native.setStatus(status?.text ?? null, status?.deadlineAt > 0 ? status.deadlineAt : 0);
  } catch (_) {}
}

/** Opens Android's "Display over other apps" screen for this app. */
export function openOverlayPermissionSettings() {
  try {
    Native?.openPermissionSettings();
  } catch (_) {}
}

export async function getOverlayPreference() {
  try {
    return (await SecureStore.getItemAsync(PREF_KEY)) === '1';
  } catch (_) {
    return false;
  }
}

/**
 * @returns {Promise<'enabled'|'needs_permission'|'unsupported'>}
 */
export async function enableOverlay() {
  if (!Native) return 'unsupported';
  if (!hasOverlayPermission()) return 'needs_permission';
  Native.setEnabled(true);
  await SecureStore.setItemAsync(PREF_KEY, '1').catch(() => {});
  return 'enabled';
}

export async function disableOverlay() {
  setOverlayStatus(null);
  try {
    Native?.setEnabled(false);
  } catch (_) {}
  await SecureStore.deleteItemAsync(PREF_KEY).catch(() => {});
}

/** App launch: re-apply the rider's choice (native state doesn't survive a restart). */
export async function restoreOverlay() {
  if (!Native) return;
  if ((await getOverlayPreference()) && hasOverlayPermission()) {
    Native.setEnabled(true);
  }
}
