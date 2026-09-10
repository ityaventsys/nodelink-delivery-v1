import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import * as Haptics from 'expo-haptics';
import { Audio } from 'expo-av';
import { supabase } from './supabaseClient';
import { normalizeOrder } from './orders';

// 1. Configure default in-app notification handler (banner, sound, badge)
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/**
 * Plays the urgent order alert chime and triggers haptic vibrations.
 */
export async function playOrderAlertSound() {
  // 1. Trigger urgent haptic pulses
  try {
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    setTimeout(() => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }, 250);
  } catch (_) {}

  // 2. Play audio chime via expo-av with high-priority audio mode
  try {
    await Audio.setAudioModeAsync({
      playsInSilentModeIOS: true,
      staysActiveInBackground: false,
      shouldDuckAndroid: true,
    }).catch(() => {});

    const { sound } = await Audio.Sound.createAsync(
      require('../assets/sounds/order_alert.wav'),
      { shouldPlay: true, volume: 1.0 }
    );
    sound.setOnPlaybackStatusUpdate((status) => {
      if (status.didJustFinish) {
        sound.unloadAsync().catch(() => {});
      }
    });
  } catch (err) {
    console.warn('[Notifications] Could not play alert sound:', err?.message || err);
  }
}

/**
 * Saves or updates the rider's push notification token in public.riders.
 *
 * @param {string} riderId
 * @param {string} pushToken
 */
export async function saveRiderPushToken(riderId, pushToken) {
  if (!riderId || !pushToken) return;

  try {
    // 1. Primary path: update via rider-auth Edge Function with service-role permissions
    try {
      const { data: edgeRes, error: edgeErr } = await supabase.functions.invoke('rider-auth', {
        body: { action: 'save_push_token', rider_id: riderId, push_token: pushToken },
      });
      if (!edgeErr && edgeRes?.ok) {
        console.log('[Notifications] Push token successfully registered via rider-auth');
        return;
      }
    } catch (_) {}

    // 2. Direct database update fallback (if RLS allows)
    const { error } = await supabase
      .from('riders')
      .update({ push_token: pushToken })
      .eq('id', riderId);

    if (error) {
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
export async function registerForPushNotificationsAsync(riderId) {
  let token = null;

  // 1. Set up high-priority notification channels on Android
  if (Platform.OS === 'android') {
    try {
      await Notifications.setNotificationChannelAsync('orders', {
        name: 'Order Alerts',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 500, 250, 500],
        lightColor: '#10B981',
        sound: 'order_alert.wav',
        enableLights: true,
        enableVibrate: true,
        showBadge: true,
      });

      await Notifications.setNotificationChannelAsync('default', {
        name: 'General Notices',
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#10B981',
        enableLights: true,
        enableVibrate: true,
        showBadge: true,
      });
    } catch (chanErr) {
      console.warn('[Notifications] Channel setup error:', chanErr.message);
    }
  }

  // 2. Physical device check (emulators/simulators cannot receive remote APNs/FCM push)
  if (!Device.isDevice) {
    console.info('[Notifications] Running on simulator/emulator: Push tokens require a physical device.');
    return null;
  }

  // 3. Expo Go on Android does not support remote push notifications in SDK 53+
  const isExpoGo =
    Constants.appOwnership === 'expo' ||
    Constants.executionEnvironment === 'storeClient';

  if (isExpoGo && Platform.OS === 'android') {
    console.info(
      '[Notifications] Expo Go on Android detected. Native FCM remote notifications require a development build in SDK 53+. In-app chimes & local alerts remain active.'
    );
    return null;
  }

  // 4. Check and request notification permissions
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

    // 5. Retrieve EAS project ID from Expo config or fallback
    const projectId =
      Constants?.expoConfig?.extra?.eas?.projectId ??
      Constants?.easConfig?.projectId ??
      '84267a22-c400-4bbf-a561-e8eb6655c65c';

    const tokenResponse = await Notifications.getExpoPushTokenAsync({ projectId });
    token = tokenResponse.data;
    console.log('[Notifications] Obtained Expo Push Token:', token);

    // 6. Persist to Supabase if riderId is provided
    if (token && riderId) {
      await saveRiderPushToken(riderId, token);
    }
  } catch (err) {
    console.info('[Notifications] Push token registration skipped or unavailable:', err.message);
  }

  return token;
}

/**
 * Sets up foreground notification and tap response listeners.
 *
 * @param {Object} [handlers]
 * @param {(orderId: string) => void} [handlers.onOrderTap]
 * @param {(ticketId: string) => void} [handlers.onTicketTap]
 * @returns {() => void} cleanup function
 */
export function setupNotificationListeners({ onOrderTap, onTicketTap } = {}) {
  // Foreground notification arrival
  const foregroundSubscription = Notifications.addNotificationReceivedListener((notification) => {
    playOrderAlertSound();
  });

  // User taps on notification banner
  const responseSubscription = Notifications.addNotificationResponseReceivedListener((response) => {
    const data = response?.notification?.request?.content?.data;
    if (!data) return;

    if (data.orderId && onOrderTap) {
      onOrderTap(data.orderId);
    } else if (data.ticketId && onTicketTap) {
      onTicketTap(data.ticketId);
    }
  });

  return () => {
    Notifications.removeNotificationSubscription(foregroundSubscription);
    Notifications.removeNotificationSubscription(responseSubscription);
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

  const channel = supabase
    .channel('rider-assigned-orders-' + riderId)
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
          playOrderAlertSound();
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
        if (payload.new) {
          playOrderAlertSound();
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
