import { AppState, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import * as Haptics from 'expo-haptics';
import { disposePlayer, playOnce, setRiderAudioMode, startPlayer } from './audio';
import { supabase } from './supabaseClient';
import { normalizeOrder } from './orders';
import { registerDeviceToken } from './calls';
import { refreshDiscipline } from './discipline';
import { notifySizeExtraSettled } from './standardRecheck';

// 1. Configure default in-app notification handler (banner, sound, badge)
Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    // The server pushes every new offer (portal 0089). With the app on screen
    // the offer popup is already ringing — no banner or second sound on top.
    // Same for a chat-message push (portal 0091): globalMessageWatcher already
    // posts its own notification for that message while the app is running.
    const type = notification?.request?.content?.data?.type;
    const isRemote = notification?.request?.trigger?.type === 'push';
    const quiet =
      AppState.currentState === 'active' &&
      (type === 'order_offer' || (type === 'chat_message' && isRemote));
    return {
      shouldShowBanner: !quiet,
      shouldShowList: !quiet,
      shouldPlaySound: !quiet,
      shouldSetBadge: false,
    };
  },
});

let activeRingerSound = null;
let ringerTimer = null;

/**
 * Plays the urgent order alert chime once and triggers haptic vibrations.
 */
export async function playOrderAlertSound() {
  // 1. Trigger urgent haptic pulses
  try {
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    setTimeout(() => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }, 250);
  } catch (_) {}

  // 2. Play audio chime with high-priority audio mode
  try {
    await setRiderAudioMode().catch(() => {});

    playOnce(require('../assets/sounds/order_alert.wav'));
  } catch (err) {
    console.warn('[Notifications] Could not play alert sound:', err?.message || err);
  }
}

/**
 * Plays a crisp chime and haptic feedback for incoming chat or ticket messages.
 */
export async function playMessageChime() {
  try {
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setTimeout(() => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    }, 150);
  } catch (_) {}

  try {
    await setRiderAudioMode({ duck: true }).catch(() => {});

    playOnce(require('../assets/sounds/order_alert.wav'), { volume: 0.55 });
  } catch (err) {
    console.warn('[Notifications] Could not play message chime:', err?.message || err);
  }
}

/**
 * Starts continuous repeating order alert chime (Bolt / Uber Driver standard)
 * with native looping audio and synchronized urgent haptics until stopped.
 */
export async function startOrderAlertRinger() {
  stopOrderAlertRinger();

  try {
    // 1. High-priority audio mode: overrides silent switch, stays active in background
    await setRiderAudioMode().catch(() => {});

    // 2. Native audio looping for zero-gap continuous chime
    activeRingerSound = startPlayer(require('../assets/sounds/order_alert.wav'), { loop: true });

    // 3. Repeating urgent haptic vibration cycle
    const triggerHaptics = () => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      setTimeout(() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
      }, 320);
    };

    triggerHaptics();
    ringerTimer = setInterval(triggerHaptics, 1800);
  } catch (err) {
    console.warn('[Notifications] startOrderAlertRinger error:', err?.message || err);
  }
}

/**
 * Stops continuous repeating order alert chime immediately.
 */
export function stopOrderAlertRinger() {
  if (ringerTimer) {
    clearInterval(ringerTimer);
    ringerTimer = null;
  }
  if (activeRingerSound) {
    const s = activeRingerSound;
    activeRingerSound = null;
    disposePlayer(s);
  }
}

/**
 * Saves or updates the rider's push notification token in public.riders.
 *
 * @param {string} riderId
 * @param {string} pushToken
 * @param {string} [fcmToken]
 */
export async function saveRiderPushToken(riderId, pushToken, fcmToken = null) {
  if (!riderId || (!pushToken && !fcmToken)) return;

  try {
    // 1. Primary path: update via rider-auth Edge Function with service-role permissions
    try {
      const { data: edgeRes, error: edgeErr } = await supabase.functions.invoke('rider-auth', {
        body: {
          action: 'save_push_token',
          rider_id: riderId,
          push_token: pushToken || fcmToken,
          fcm_token: fcmToken || null,
        },
      });
      if (!edgeErr && edgeRes?.ok) {
        console.log('[Notifications] Push token successfully registered via rider-auth');
        return;
      }
    } catch (_) {}

    // 2. Direct database update fallback (if RLS allows)
    const updatePayload = {};
    if (pushToken) updatePayload.push_token = pushToken;
    if (fcmToken) updatePayload.fcm_token = fcmToken;

    const { error } = await supabase
      .from('riders')
      .update(updatePayload)
      .eq('id', riderId);

    if (error) {
      // If fcm_token column does not exist on riders table, retry with push_token only
      if (error.message?.includes('fcm_token')) {
        await supabase
          .from('riders')
          .update({ push_token: pushToken || fcmToken })
          .eq('id', riderId);
      }
      console.info('[Notifications] Push token registered locally; database sync will complete via service-role.');
    } else {
      console.log('[Notifications] Push token successfully registered for rider:', riderId);
    }
  } catch (err) {
    console.info('[Notifications] Note on push token registration:', err.message);
  }
}

/**
 * Requests push notification permissions, creates high-priority Android channels,
 * fetches the Expo Push Token, and persists it to the rider's profile.
 *
 * @param {string} [riderId]
 * @returns {Promise<string|null>} The generated Expo Push Token or null
 */
/**
 * Sets up high-priority notification channels on Android with NodeLink branding.
 * Uses MAX importance for incoming calls to pop heads-up banners over other apps.
 */
export async function ensureNotificationChannels() {
  if (Platform.OS !== 'android') return;
  try {
    // 1. Incoming Calls Channel: MAX Importance + Heads-up Banner over other apps
    await Notifications.setNotificationChannelAsync('incoming_calls', {
      name: 'NodeLink Incoming Calls',
      importance: Notifications.AndroidImportance.MAX,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      bypassDnd: true,
      sound: 'default',
      vibrationPattern: [0, 800, 400, 800, 400, 800],
      lightColor: '#10B981',
      enableLights: true,
      enableVibrate: true,
      showBadge: true,
    });

    // 2. Active Calls Channel: LOW Importance (pinned silent notification in shade while call is ongoing)
    await Notifications.setNotificationChannelAsync('active_calls', {
      name: 'NodeLink Active Calls',
      importance: Notifications.AndroidImportance.LOW,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      bypassDnd: false,
      enableVibrate: false,
      showBadge: false,
    });

    // 3. Orders Channel: MAX Importance
    await Notifications.setNotificationChannelAsync('orders', {
      name: 'NodeLink Order Alerts',
      importance: Notifications.AndroidImportance.MAX,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      bypassDnd: true,
      vibrationPattern: [0, 500, 250, 500],
      lightColor: '#10B981',
      sound: 'default',
      enableLights: true,
      enableVibrate: true,
      showBadge: true,
    });

    // 4. Messages Channel: MAX Importance
    await Notifications.setNotificationChannelAsync('arrivals', {
      name: 'NodeLink Arrival Alerts',
      importance: Notifications.AndroidImportance.MAX,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      vibrationPattern: [0, 300, 150, 300, 150, 300],
      lightColor: '#10B981',
      sound: 'arrival_chime.wav',
      enableLights: true,
      enableVibrate: true,
    });

    await Notifications.setNotificationChannelAsync('messages', {
      name: 'NodeLink Messages',
      importance: Notifications.AndroidImportance.MAX,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      vibrationPattern: [0, 250, 150, 250],
      lightColor: '#0284C7',
      sound: 'default',
      enableLights: true,
      enableVibrate: true,
      showBadge: true,
    });

    // 5. Default General Channel: HIGH Importance
    await Notifications.setNotificationChannelAsync('default', {
      name: 'NodeLink General',
      importance: Notifications.AndroidImportance.HIGH,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#10B981',
      sound: 'default',
      enableLights: true,
      enableVibrate: true,
      showBadge: true,
    });
  } catch (chanErr) {
    console.warn('[Notifications] Channel setup error:', chanErr.message);
  }
}

/**
 * Requests push notification permissions, creates high-priority Android channels,
 * fetches the device's FCM token, and registers it for the rider.
 *
 * @param {string} [riderId]
 * @returns {Promise<string|null>} The device push token or null
 */
export async function registerForPushNotificationsAsync(riderId) {
  let nativeFcmToken = null;

  // 1. Set up high-priority notification channels on Android with NodeLink branding
  await ensureNotificationChannels();
  await setupNotificationCategories();

  // 2. Check and request notification permissions FIRST so local heads-up banners work
  try {
    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;

    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }

    if (finalStatus !== 'granted') {
      console.info('[Notifications] Permission denied for push notifications.');
      return null;
    }
  } catch (permErr) {
    console.warn('[Notifications] Permission check error:', permErr.message);
  }

  // 3. Physical device check (emulators/simulators cannot receive remote APNs/FCM push)
  if (!Device.isDevice) {
    console.info('[Notifications] Running on simulator/emulator: Push tokens require a physical device.');
    return null;
  }

  // 4. Expo Go on Android does not support remote push notifications in SDK 53+
  const isExpoGo =
    Constants.appOwnership === 'expo' ||
    Constants.executionEnvironment === 'storeClient';

  if (isExpoGo && Platform.OS === 'android') {
    console.info(
      '[Notifications] Expo Go on Android detected. Native FCM remote notifications require a development build in SDK 53+. In-app chimes & local alerts remain active.'
    );
    return null;
  }

  // 5. (The Expo push token is no longer fetched or registered: every portal
  //    push goes through FCM, which rejects Expo tokens — portal 2026-10-03.)
  try {
    // 6. Retrieve native device FCM token on Android (configured via google-services.json)
    try {
      const nativeResponse = await Notifications.getDevicePushTokenAsync();
      nativeFcmToken = nativeResponse?.data || null;
      if (nativeFcmToken) {
        console.log('[Notifications] Obtained Native FCM Device Token:', nativeFcmToken);
      }
    } catch (fcmErr) {
      if (!fcmErr.message?.includes('FirebaseApp is not initialized')) {
        console.info('[Notifications] Native FCM token lookup note:', fcmErr.message);
      }
    }

    // 7. Persist the token to Supabase for call, order-offer and discipline pushes
    if (nativeFcmToken) {
      try {
        await registerDeviceToken({
          token: nativeFcmToken,
          platform: 'android',
          kind: 'fcm',
          app: 'rider',
        });
      } catch (fcmCallErr) {
        console.info('[Notifications] FCM call token registration note:', fcmCallErr?.message || fcmCallErr);
      }

      if (riderId) {
        await saveRiderPushToken(riderId, null, nativeFcmToken);
      }
    }
  } catch (err) {
    console.info('[Notifications] Push token registration skipped or unavailable:', err.message);
  }

  return nativeFcmToken;
}

/**
 * Registers interactive notification categories for calls (Accept / Decline / End).
 */
export async function setupNotificationCategories() {
  try {
    await Notifications.setNotificationCategoryAsync('incoming_call', [
      {
        identifier: 'accept_call',
        buttonTitle: '📞 Accept',
        options: {
          opensAppToForeground: true,
        },
      },
      {
        identifier: 'decline_call',
        buttonTitle: '✕ Decline',
        options: {
          opensAppToForeground: false,
        },
      },
    ]);

    await Notifications.setNotificationCategoryAsync('ongoing_call', [
      {
        identifier: 'end_call',
        buttonTitle: '✕ End Call',
        options: {
          opensAppToForeground: false,
        },
      },
    ]);
  } catch (err) {
    console.info('[Notifications] Notification categories note:', err.message);
  }
}

/**
 * Posts a high-priority heads-up notification for an incoming voice call.
 * Displays over other apps / on lock screen with Accept and Decline buttons.
 *
 * @param {Object} params
 * @param {string} params.callId
 * @param {string} [params.orderId]
 * @param {string} [params.callerName]
 * @param {string} [params.orderRef]
 * @returns {Promise<string|null>}
 */
export async function postIncomingCallNotification({ callId, orderId, callerName = 'Customer', orderRef }) {
  if (!callId) return null;
  try {
    // 1. Ensure notification channels and interactive categories are created
    await ensureNotificationChannels();
    await setupNotificationCategories();

    const callIdentifier = `incoming-call-${callId}`;
    const refText = orderRef ? ` • Order #${orderRef}` : '';

    await Notifications.scheduleNotificationAsync({
      identifier: callIdentifier,
      content: {
        title: 'NodeLink Rider • Incoming Voice Call',
        subtitle: 'Customer Calling',
        body: `📞 ${callerName} is calling${refText}. Tap or press Accept to answer.`,
        sound: 'default',
        priority: Notifications.AndroidNotificationPriority.MAX,
        categoryIdentifier: 'incoming_call',
        sticky: true,
        autoDismiss: false,
        data: {
          screen: 'incoming-call',
          type: 'incoming_call',
          callId,
          orderId,
        },
        channelId: 'incoming_calls',
        // Enable full-screen intent for WhatsApp-like behavior on Android
        android: {
          fullScreen: true,
          showWhenLocked: true,
          turnScreenOn: true,
          autoCancel: false,
        },
      },
      trigger: null,
    });
    console.log('[Notifications] Posted incoming call heads-up notification for:', callId);
    return callIdentifier;
  } catch (err) {
    console.warn('[Notifications] postIncomingCallNotification error:', err.message);
    return null;
  }
}

/**
 * Dismisses the incoming call notification banner once answered or declined.
 *
 * @param {string} [callId]
 */
export async function dismissIncomingCallNotification(callId) {
  try {
    if (callId) {
      await Notifications.dismissNotificationAsync(`incoming-call-${callId}`);
    } else {
      await Notifications.dismissAllNotificationsAsync();
    }
  } catch (_) {}
}

/**
 * Posts an ongoing notification pinned in Android notification shade while a call is active.
 *
 * @param {Object} params
 * @param {string} params.callId
 * @param {string} [params.callerName]
 * @param {string} [params.durationText]
 */
export async function postOngoingCallNotification({ callId, callerName = 'Customer', durationText }) {
  try {
    await Notifications.scheduleNotificationAsync({
      identifier: 'ongoing-call',
      content: {
        title: 'NodeLink Rider • Active Call',
        subtitle: 'HD Voice Call',
        body: `🟢 Connected with ${callerName}${durationText ? ` (${durationText})` : ''} • Tap to return to call`,
        priority: Notifications.AndroidNotificationPriority.LOW,
        categoryIdentifier: 'ongoing_call',
        sticky: true,
        autoDismiss: false,
        data: {
          screen: 'active-call',
          type: 'ongoing_call',
          callId,
        },
        channelId: 'active_calls',
      },
      trigger: null,
    });
  } catch (_) {}
}

/**
 * Dismisses the ongoing call notification when the call ends.
 */
export async function dismissOngoingCallNotification() {
  try {
    await Notifications.dismissNotificationAsync('ongoing-call');
  } catch (_) {}
}

/**
 * Heads-up alert for a new delivery offer while the app is not on screen —
 * the in-app popup and ringer can't be seen or (reliably) heard from there.
 * Tapping it just opens the app, where the offer popup is already waiting.
 */
export async function postOrderOfferNotification(order, body) {
  if (!order?.id) return;
  try {
    await ensureNotificationChannels();
    await Notifications.scheduleNotificationAsync({
      identifier: `order-offer-${order.id}`,
      content: {
        title: 'New delivery offer',
        body,
        sound: 'default',
        priority: Notifications.AndroidNotificationPriority.MAX,
        channelId: 'orders',
        data: { type: 'order_offer', orderId: order.id },
      },
      trigger: null,
    });
  } catch (err) {
    console.warn('[Notifications] postOrderOfferNotification error:', err?.message || err);
  }
}

export async function dismissOrderOfferNotification(orderId) {
  if (!orderId) return;
  try {
    await Notifications.dismissNotificationAsync(`order-offer-${orderId}`);
  } catch (_) {}
}

/**
 * Sets up foreground notification and tap response listeners.
 *
 * @param {Object} [handlers]
 * @param {(orderId: string) => void} [handlers.onOrderTap]
 * @param {(ticketId: string) => void} [handlers.onTicketTap]
 * @param {(orderId: string) => void} [handlers.onChatTap]
 * @param {(callId: string, orderId?: string) => void} [handlers.onCallAccept]
 * @param {(callId: string) => void} [handlers.onCallDecline]
 * @param {(orderId: string) => void} [handlers.onReceiverPhoneUpdated]
 * @param {(sanctionId: string) => void} [handlers.onDisciplineTap]
 * @param {(orderId: string) => void} [handlers.onOfferTap]
 * @param {(orderId: string, opts: { tapped: boolean }) => void} [handlers.onHandoverReceived]
 * @param {(orderId: string) => void} [handlers.onDeadlineTap]
 * @param {(nodeId?: string) => void} [handlers.onNearbyJobsTap]
 * @returns {() => void} cleanup function
 */
const isDisciplinePush = (data) =>
  typeof data?.type === 'string' && data.type.startsWith('discipline_');

const CLOSED_ORDER_PUSH_TYPES = [
  'order_cancelled',
  'order_returned',
  'order_return_claim_won',
  'order_return_claim_lost',
];

export function setupNotificationListeners({
  onOrderTap,
  onTicketTap,
  onChatTap,
  onCallAccept,
  onCallDecline,
  onReceiverPhoneUpdated,
  onDisciplineTap,
  onOfferTap,
  onClosedOrderTap,
  onHandoverReceived,
  onDeadlineTap,
  onNearbyJobsTap,
} = {}) {
  // Ensure categories are registered
  setupNotificationCategories().catch(() => {});

  // Foreground notification arrival
  const foregroundSubscription = Notifications.addNotificationReceivedListener((notification) => {
    const data = notification?.request?.content?.data;
    if (data?.type === 'incoming_call' || data?.type === 'ongoing_call') {
      // Audio is handled by WebRTC call sound manager
      return;
    }
    if (data?.type === 'arrival') {
      // arrivalWatch plays its own chime; not a new-order alert
      return;
    }
    if (data?.type === 'order_offer') {
      // OrderAlertModal is already ringing for this offer
      return;
    }
    if (data?.type === 'chat_message' && notification?.request?.trigger?.type === 'push') {
      // globalMessageWatcher's own notification chimes for this message
      return;
    }
    if (isDisciplinePush(data)) {
      // Sanction issued / lifted / appeal decided (portal 0088): re-read the
      // rider's state so Home updates. No order-alert sound.
      refreshDiscipline({ force: true }).catch(() => {});
      return;
    }
    if (data?.type === 'order_size_extra_settled') {
      // The sender accepted / paid the extra for a heavier parcel (portal
      // 0177): the re-weigh card refreshes and pickup is allowed. Not a new job.
      notifySizeExtraSettled(data.orderId || data.order_id);
      playMessageChime();
      return;
    }
    if (data?.type === 'order_handover_received') {
      // A node agent handed this rider a job they now carry (portal 0124).
      if (onHandoverReceived) onHandoverReceived(data.orderId || data.order_id, { tapped: false });
      playOrderAlertSound();
      return;
    }
    // Hourly "time left" reminder (portal 0122) and jobs waiting at a
    // neighbouring node (0142): neither is a new job, so no urgent alarm.
    if (
      data?.type === 'chat_message' ||
      data?.type === 'ticket_message' ||
      data?.type === 'order_delivery_time_left' ||
      data?.type === 'nearby_jobs_waiting'
    ) {
      playMessageChime();
    } else {
      playOrderAlertSound();
    }
  });

  // User taps on notification banner or interactive action buttons
  const responseSubscription = Notifications.addNotificationResponseReceivedListener(async (response) => {
    const data = response?.notification?.request?.content?.data;
    const actionId = response?.actionIdentifier;
    if (!data) return;

    // 1. Incoming Call Notification response
    if (data.type === 'incoming_call') {
      dismissIncomingCallNotification(data.callId).catch(() => {});
      if (actionId === 'decline_call') {
        if (onCallDecline && data.callId) {
          onCallDecline(data.callId);
        }
      } else {
        // Tapped banner or pressed 'Accept' button
        if (onCallAccept && data.callId) {
          onCallAccept(data.callId, data.orderId);
        }
      }
      return;
    }

    // 2. Ongoing Call Notification response
    if (data.type === 'ongoing_call') {
      if (actionId === 'end_call') {
        dismissOngoingCallNotification().catch(() => {});
        if (onCallDecline && data.callId) {
          onCallDecline(data.callId);
        }
      } else {
        if (onCallAccept && data.callId) {
          onCallAccept(data.callId, data.orderId);
        }
      }
      return;
    }

    // An offer isn't a held job yet. If it's still live the offer popup is
    // already up; if it has lapsed, the order is on the Jobs tab as a missed
    // offer (portal 0089) — so Jobs is the right place either way.
    if (data.type === 'order_offer') {
      if (onOfferTap) onOfferTap(data.orderId || data.order_id);
      return;
    }

    // The order behind these is closed (cancelled, returned, claim decided —
    // portal 0094/0095), so there is no active job screen to open.
    if (CLOSED_ORDER_PUSH_TYPES.includes(data.type)) {
      if (onClosedOrderTap) onClosedOrderTap(data.type, data.orderId || data.order_id);
      return;
    }

    if (data.type === 'order_handover_received') {
      if (onHandoverReceived) onHandoverReceived(data.orderId || data.order_id, { tapped: true });
      return;
    }

    if (data.type === 'order_size_extra_settled') {
      notifySizeExtraSettled(data.orderId || data.order_id);
      if (onOrderTap) onOrderTap(data.orderId || data.order_id);
      return;
    }

    if (data.type === 'order_delivery_time_left') {
      if (onDeadlineTap) onDeadlineTap(data.orderId || data.order_id);
      else if (onOrderTap) onOrderTap(data.orderId || data.order_id);
      return;
    }

    // No orderId: the jobs can only be taken by checking in at that node.
    if (data.type === 'nearby_jobs_waiting') {
      if (onNearbyJobsTap) onNearbyJobsTap(data.node_id);
      return;
    }

    // 3. Discipline notices open "My record"
    if (isDisciplinePush(data)) {
      if (onDisciplineTap) onDisciplineTap(data.sanction_id);
      return;
    }

    // 4. Order Chat navigation
    if (data.screen === 'order-chat' || data.type === 'chat_message') {
      if (onChatTap && data.orderId) {
        onChatTap(data.orderId);
      } else if (data.orderId && onOrderTap) {
        onOrderTap(data.orderId);
      }
    } else if (data.screen === 'ticket-detail' || data.type === 'ticket_message' || data.ticketId) {
      if (onTicketTap && data.ticketId) {
        onTicketTap(data.ticketId);
      }
    } else if (data.type === 'order_receiver_phone_updated') {
      // Receiver phone updated - trigger order refresh
      if (onReceiverPhoneUpdated && data.orderId) {
        onReceiverPhoneUpdated(data.orderId);
      } else if (data.orderId && onOrderTap) {
        onOrderTap(data.orderId);
      }
    } else if (data.orderId && onOrderTap) {
      onOrderTap(data.orderId);
    }
  });

  return () => {
    if (foregroundSubscription?.remove) {
      foregroundSubscription.remove();
    } else {
      Notifications.removeNotificationSubscription?.(foregroundSubscription);
    }
    if (responseSubscription?.remove) {
      responseSubscription.remove();
    } else {
      Notifications.removeNotificationSubscription?.(responseSubscription);
    }
  };
}

/**
 * Subscribes to real-time order assignments for the currently active rider.
 * Plays sound, vibrates, and triggers the callback when an order is assigned.
 *
 * @param {string} riderId
 * @param {(order: Object) => void} onOrderAssigned
 * @returns {() => void} cleanup function
 */
export function subscribeToAssignedOrders(riderId, onOrderAssigned) {
  if (!riderId) return () => {};

  const channelTopic = `rider-assigned-orders-${riderId}-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
  const channel = supabase
    .channel(channelTopic)
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'orders',
        filter: 'assigned_rider_id=eq.' + riderId,
      },
      (payload) => {
        if (payload.new && (payload.new.status === 'assigned' || payload.new.status === 'created')) {
          if (onOrderAssigned) {
            onOrderAssigned(normalizeOrder(payload.new));
          }
        }
      }
    )
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'orders',
        filter: 'assigned_rider_id=eq.' + riderId,
      },
      (payload) => {
        if (payload.new && (payload.new.status === 'assigned' || payload.new.status === 'created')) {
          if (onOrderAssigned) {
            onOrderAssigned(normalizeOrder(payload.new));
          }
        }
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel).catch(() => {});
  };
}
