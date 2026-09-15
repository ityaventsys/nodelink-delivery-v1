import { Platform } from 'react-native';
import messaging from '@react-native-firebase/messaging';
import { registerDeviceToken } from './calls';
import RNCallKeep, { setupCallKeep } from './callKeep';
import { showIncomingCallNotification, showMissedCallNotification } from './incomingCallNotification';

// Android only for now (2026-09-14 product decision — iOS needs PushKit/
// APNs, a separate build, not started). Gets a real FCM registration token
// and registers it with `register_device_token` — previously wired but
// never actually called (kind: 'expo' placeholder only). See
// supabase/PORTAL_REQUEST_call_push_notifications.md for the backend
// contract this expects (payload shape, token kinds).

let started = false;

/**
 * Call once, after the notification permission has already been requested
 * (lib/permissions.js) — getToken() on Android 13+ works either way, but
 * a token nobody can be notified with with isn't useful to register.
 * Safe to call more than once (e.g. every Home mount, same convention as
 * requestAppPermissions()) — registerDeviceToken()'s upsert
 * (`on conflict (auth_user_id, token) do update`) makes a repeat
 * registration of the same token a no-op server-side.
 */
export async function initPush() {
  if (Platform.OS !== 'android' || started) return;
  started = true;

  try {
    const token = await messaging().getToken();
    if (token) {
      const { error } = await registerDeviceToken({ token, platform: 'android', kind: 'fcm' });
      if (error) console.warn('[push] registerDeviceToken failed:', error);
    }
  } catch (e) {
    console.warn('[push] getToken failed:', e?.message || e);
  }

  messaging().onTokenRefresh(async (token) => {
    const { error } = await registerDeviceToken({ token, platform: 'android', kind: 'fcm' });
    if (error) console.warn('[push] registerDeviceToken (refresh) failed:', error);
  });

  // A data-only FCM message still reaches onMessage() even when the app is
  // foregrounded (unlike a `notification`-payload message, which the OS
  // would show/suppress on its own). We don't need to do anything with it
  // here for `incoming_call` — the existing Realtime `calls` INSERT
  // subscription (callContext.js) already handles the foreground case
  // correctly, and double-handling would mean a second ring path racing
  // the first. Logged only, for debugging delivery.
  messaging().onMessage(async (remoteMessage) => {
    console.log('[push] foreground message:', remoteMessage?.data?.type);
  });
}

/**
 * Registered from index.js, OUTSIDE the React tree, before the app
 * registers — Firebase's own requirement for background/killed delivery.
 * Runs in a short-lived headless JS context with no mounted CallProvider,
 * so this can only touch RPCs/native modules directly, never a React hook.
 */
export function registerBackgroundHandler() {
  messaging().setBackgroundMessageHandler(async (remoteMessage) => {
    const payload = remoteMessage?.data;
    if (!payload?.call_id) return;

    if (payload.type === 'incoming_call') {
      await setupCallKeep();
      RNCallKeep.displayIncomingCall(
        payload.call_id,
        payload.caller_phone || payload.call_id,
        payload.caller_name || 'NodeLink',
        'generic',
        false
      );
      await showIncomingCallNotification(payload);
      return;
    }

    if (payload.type === 'missed_call') {
      await showMissedCallNotification(payload);
    }
  });
}
