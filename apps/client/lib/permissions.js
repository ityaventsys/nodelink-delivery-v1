import * as Location from 'expo-location';
import * as ImagePicker from 'expo-image-picker';
import { requestRecordingPermissionsAsync } from 'expo-audio';
import notifee from '@notifee/react-native';

// Every runtime permission the app needs, requested once up front from Home
// (see app/(main)/index.js) instead of lazily wherever a screen first needs
// it — a permission dialog popping up mid-flow (tapping "Use my location" on
// Pickup, hitting record on a voice note, opening the camera from chat)
// reads as the app breaking, not asking. Individual screens only ever
// *check* status after this (Location.getForegroundPermissionsAsync(),
// ImagePicker.getCameraPermissionsAsync(), getRecordingPermissionsAsync()),
// never request — see pickup.js, edit-business-address.js, contact-agent.js,
// lib/attachment.js, lib/voiceNote.js.
//
// One mic permission covers both voice notes (expo-audio) and calls
// (react-native-webrtc's getUserMedia) — same OS-level microphone grant
// either way, so there's no separate "call" permission to request.
//
// Safe to call every time Home mounts: once the user has answered a given
// permission, the OS no-ops a repeat request (returns the existing status,
// no dialog) — this never re-prompts someone who already said no.
export async function requestAppPermissions() {
  const location = await safeRequest(() => Location.requestForegroundPermissionsAsync());
  const camera = await safeRequest(() => ImagePicker.requestCameraPermissionsAsync());
  const mediaLibrary = await safeRequest(() => ImagePicker.requestMediaLibraryPermissionsAsync());
  const microphone = await safeRequest(() => requestRecordingPermissionsAsync());
  // Android 13+'s POST_NOTIFICATIONS — needed for the incoming-call
  // notification (lib/incomingCallNotification.js) to show at all.
  // notifee.requestPermission() is the one cross-platform call for this
  // (also covers iOS, though that side isn't wired up yet) rather than a
  // separate PermissionsAndroid call for just this one permission.
  const notifications = await safeRequest(() => notifee.requestPermission());
  return { location, camera, mediaLibrary, microphone, notifications };
}

async function safeRequest(fn) {
  try {
    return await fn();
  } catch {
    return { granted: false, canAskAgain: false };
  }
}
