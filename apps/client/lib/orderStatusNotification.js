import notifee, { AndroidImportance, AndroidVisibility } from '@notifee/react-native';
import { createAudioPlayer } from 'expo-audio';

// Order status notifications: "Accepted" / "Picked Up" / "In Transit" / "Delivered"
const CHANNEL_ID = 'order_updates';

let channelReady = null;
let chimePlayer = null;

export async function playNotificationSound() {
  try {
    if (!chimePlayer) {
      chimePlayer = createAudioPlayer(require('../assets/sounds/order_alert.wav'));
    }
    chimePlayer.volume = 0.85;
    chimePlayer.play();
  } catch (err) {
    console.warn('[orderStatusNotification] playNotificationSound error:', err?.message || err);
  }
}

function ensureOrderChannel() {
  if (!channelReady) {
    channelReady = notifee.createChannel({
      id: CHANNEL_ID,
      name: 'Order updates',
      importance: AndroidImportance.HIGH,
      visibility: AndroidVisibility.PUBLIC,
      sound: 'default',
    });
  }
  return channelReady;
}

/**
 * @param {{ type?: string, status?: string, order_id?: string, id?: string, reference?: string }} data
 * @param {string} title
 * @param {string} body
 */
export async function showOrderStatusNotification(data, title, body) {
  await ensureOrderChannel();
  const orderId = data?.order_id || data?.id || data?.orderId || '';
  const statusType = data?.status || data?.type || 'update';

  await notifee.displayNotification({
    id: `order-${orderId}-${statusType}`,
    title,
    body,
    data: {
      orderId: String(orderId),
      reference: String(data?.reference || ''),
      status: statusType,
    },
    android: {
      channelId: CHANNEL_ID,
      pressAction: { id: 'default' },
      smallIcon: 'ic_launcher',
    },
  });

  playNotificationSound();
}
