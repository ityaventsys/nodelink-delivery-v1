import notifee, { AndroidImportance, AndroidVisibility } from '@notifee/react-native';

// Order status pushes (portal migration 0052, order-notify — see
// supabase/PORTAL_REQUEST_order_push_notifications.md): "Delivered" /
// "Delivery failed", customer-only, no rider-side push. Unlike incoming
// calls, these arrive as a real FCM `notification` + `data` payload (not
// data-only) specifically so the OS auto-displays them in the system tray
// when the app is backgrounded/killed with zero client code — see the
// early-return in push.js's registerBackgroundHandler(). This file only
// covers the one case FCM can't handle on its own: the app foregrounded,
// where Android suppresses a `notification` payload's auto-display and
// leaves it to onMessage() to show something.

const CHANNEL_ID = 'order_updates';

let channelReady = null;

function ensureOrderChannel() {
  if (!channelReady) {
    channelReady = notifee.createChannel({
      id: CHANNEL_ID,
      name: 'Order updates',
      importance: AndroidImportance.DEFAULT,
      visibility: AndroidVisibility.PUBLIC,
    });
  }
  return channelReady;
}

/**
 * @param {{ type: string, order_id: string, reference: string }} data — the
 * FCM message's `data` block, verbatim (order-notify's payload shape).
 * @param {string} title
 * @param {string} body
 */
export async function showOrderStatusNotification(data, title, body) {
  await ensureOrderChannel();
  await notifee.displayNotification({
    id: `order-${data.order_id}-${data.type}`,
    title,
    body,
    data,
    android: {
      channelId: CHANNEL_ID,
      pressAction: { id: 'default' },
    },
  });
}
