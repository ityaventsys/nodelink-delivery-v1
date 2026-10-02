import notifee, { AndroidImportance, AndroidVisibility } from '@notifee/react-native';
import { createAudioPlayer } from 'expo-audio';

// "Your rider has arrived" (portal 0087). The rider app reports arrival via
// rider_mark_arrived; the server sets orders.rider_arrived_at and order-notify
// pushes type `order_rider_arrived` on channel `rider_arrived`. One sound
// (assets/sounds/rider_arrived.wav, copied to res/raw by
// plugins/withRiderArrivedSound.js) for both the push and the in-app chime.

export const RIDER_ARRIVED_CHANNEL_ID = 'rider_arrived';
export const RIDER_ARRIVED_PUSH_TYPE = 'order_rider_arrived';

let channelReady = null;
let player = null;
let trackingOrderId = null;

/** Must exist before the first push arrives — Android takes the sound from the channel. */
export function ensureRiderArrivedChannel() {
  if (!channelReady) {
    channelReady = notifee
      .createChannel({
        id: RIDER_ARRIVED_CHANNEL_ID,
        name: 'Rider arrival',
        importance: AndroidImportance.HIGH,
        visibility: AndroidVisibility.PUBLIC,
        sound: 'rider_arrived',
        vibration: true,
      })
      .catch((err) => {
        channelReady = null;
        console.warn('[riderArrived] channel creation failed:', err?.message || err);
      });
  }
  return channelReady;
}

export function playRiderArrivedChime() {
  try {
    if (!player) player = createAudioPlayer(require('../assets/sounds/rider_arrived.wav'));
    player.seekTo(0);
    player.volume = 1;
    player.play();
  } catch (err) {
    console.warn('[riderArrived] chime error:', err?.message || err);
  }
}

/**
 * The tracking screen says which order it is showing, so a foreground push
 * for that same order doesn't chime on top of the screen's own chime.
 */
export function setTrackingOrderId(orderId) {
  trackingOrderId = orderId || null;
}

/** Foreground push (Android doesn't auto-display those). */
export async function handleForegroundRiderArrived(remoteMessage) {
  const data = remoteMessage?.data || {};
  const orderId = data.order_id || data.orderId;
  if (orderId && orderId === trackingOrderId) return; // the screen chimes itself
  await ensureRiderArrivedChannel();
  await notifee.displayNotification({
    id: `order-${orderId}-rider-arrived`,
    title: remoteMessage?.notification?.title || 'Your rider has arrived',
    body:
      remoteMessage?.notification?.body ||
      'Your rider is at the pickup point. Please have the package ready.',
    data: {
      orderId: String(orderId || ''),
      reference: String(data.reference || ''),
      status: RIDER_ARRIVED_PUSH_TYPE,
    },
    android: {
      channelId: RIDER_ARRIVED_CHANNEL_ID,
      pressAction: { id: 'default' },
      smallIcon: 'ic_launcher',
    },
  });
}
