import { Platform } from 'react-native';
import { router } from 'expo-router';
import messaging from '@react-native-firebase/messaging';
import { registerDeviceToken } from './calls';
import { supabase } from './supabaseClient';
import { isChatOrderCovered } from './chatForeground';
import RNCallKeep, { setupCallKeep } from './callKeep';
import { showIncomingCallNotification, showMissedCallNotification } from './incomingCallNotification';
import { showOrderStatusNotification } from './orderStatusNotification';
import { orderNotificationRoute } from './orderNotificationRoute';
import {
  RIDER_ARRIVED_PUSH_TYPE,
  ensureRiderArrivedChannel,
  handleForegroundRiderArrived,
} from './riderArrived';

const ORDER_STATUS_TYPES = ['order_delivered', 'order_failed'];
// Cash notices to the sender (portal 0108): the rider says the sender paid
// them, took that back, reported being paid short, or NodeLink accepted that
// report and the sender owes the difference. Each opens the order.
const ORDER_CASH_TYPES = [
  'order_cash_received',
  'order_cash_received_withdrawn',
  'order_cash_shortfall_reported',
  'order_cash_shortfall_charge',
];
// Standard re-weigh (portal 0177): the parcel came in 20%+ heavier and the
// sender owes an extra; and the extra was paid. Each opens the order.
const ORDER_SIZE_TYPES = ['order_size_recheck_charge', 'order_size_extra_paid'];
// A node opened where this customer asked for one (portal 0178). No order:
// the tap opens the pickup screen (lib/orderNotificationRoute.js).
const NODE_OPENED_TYPE = 'order_node_opened';
// Pushes whose tap opens the order (tracking, or rating for delivered).
// A new message from the rider on an order's chat (portal 0091).
const CHAT_MESSAGE_PUSH_TYPE = 'chat_message';
const ORDER_TAP_TYPES = [
  ...ORDER_STATUS_TYPES,
  ...ORDER_CASH_TYPES,
  ...ORDER_SIZE_TYPES,
  NODE_OPENED_TYPE,
  RIDER_ARRIVED_PUSH_TYPE,
  CHAT_MESSAGE_PUSH_TYPE,
];

// Tap on an order push that FCM itself displayed (app backgrounded/killed —
// notifee never sees these, so lib/orderWatcher.js can't route them).
function openOrderFromPush(remoteMessage) {
  if (!ORDER_TAP_TYPES.includes(remoteMessage?.data?.type)) return;
  const route = orderNotificationRoute(remoteMessage.data);
  if (!route) return;
  try {
    router.push(route);
  } catch (e) {
    console.warn('[push] order notification navigation failed:', e?.message || e);
  }
}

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
  if (Platform.OS !== 'android') return;

  // Registered on EVERY call, not once per launch: sign-out removes the token
  // (unregisterPushToken), so the next sign-in in the same app session has to
  // put it back. The upsert makes a repeat a no-op.
  try {
    const token = await messaging().getToken();
    if (token) {
      const { error } = await registerDeviceToken({ token, platform: 'android', kind: 'fcm' });
      if (error) console.warn('[push] registerDeviceToken failed:', error);
    }
  } catch (e) {
    console.warn('[push] getToken failed:', e?.message || e);
  }

  // Listeners and channels are set up once.
  if (started) return;
  started = true;

  // The rider-arrived push only plays its chime if this channel already exists.
  ensureRiderArrivedChannel();

  messaging().onNotificationOpenedApp(openOrderFromPush);
  messaging()
    .getInitialNotification()
    .then((initial) => {
      if (initial) setTimeout(() => openOrderFromPush(initial), 500);
    })
    .catch(() => {});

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
  // the first.
  //
  // order_delivered/order_failed are the opposite case: order-notify sends
  // a real `notification` payload so background/killed delivery is fully
  // automatic (registerBackgroundHandler below does nothing for these, by
  // design), but Android suppresses that auto-display while the app is
  // foregrounded — remoteMessage.notification still carries the title/body
  // order-notify built server-side, so it's shown as-is, not reconstructed
  // from remoteMessage.data (which only has type/order_id/reference).
  messaging().onMessage(async (remoteMessage) => {
    const type = remoteMessage?.data?.type;
    if (type === RIDER_ARRIVED_PUSH_TYPE) {
      await handleForegroundRiderArrived(remoteMessage);
      return;
    }
    if (
      (ORDER_STATUS_TYPES.includes(type) ||
        ORDER_CASH_TYPES.includes(type) ||
        ORDER_SIZE_TYPES.includes(type) ||
        type === NODE_OPENED_TYPE) &&
      remoteMessage?.notification
    ) {
      await showOrderStatusNotification(
        remoteMessage.data,
        remoteMessage.notification.title,
        remoteMessage.notification.body
      );
      return;
    }
    // Rider-chat message (portal 0091): shown unless the chat screen or Track
    // is already showing it for this order (lib/chatForeground.js).
    if (type === CHAT_MESSAGE_PUSH_TYPE && remoteMessage?.notification) {
      const chatOrderId = remoteMessage.data?.orderId || remoteMessage.data?.order_id;
      if (!isChatOrderCovered(chatOrderId)) {
        await showOrderStatusNotification(
          remoteMessage.data,
          remoteMessage.notification.title,
          remoteMessage.notification.body
        );
      }
      return;
    }
    console.log('[push] foreground message:', type);
  });
}

/**
 * Removes this phone's push token from the signed-in customer (portal 0090).
 * Call BEFORE supabase.auth.signOut() — the RPC needs the session.
 * Best-effort: a failure never blocks the logout.
 */
export async function unregisterPushToken() {
  try {
    const token = await messaging().getToken();
    if (token) await supabase.rpc('unregister_device_token', { p_token: token });
  } catch (_) {}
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
    // Also correctly no-ops for order_delivered/order_failed: those are a
    // real `notification` payload (order-notify), which the Android FCM
    // SDK auto-displays in the system tray while backgrounded/killed
    // before this handler even runs — nothing for us to do here for them.
    // See onMessage() above for the one state that needs custom handling
    // (foregrounded).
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
