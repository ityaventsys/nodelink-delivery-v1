// Where tapping an order notification should land. `order_delivered` (the
// order-notify push: "Tap to rate your rider") opens the rating screen; every
// other order update opens tracking. `data` is either the FCM data payload
// (`type`, `order_id`) or notifee's re-shaped copy of it (`status`, `orderId`).
export function orderNotificationRoute(data) {
  const orderId = data?.orderId || data?.order_id;
  if (!orderId) return null;
  const kind = data?.type || data?.status;
  // Rider-chat push (portal 0091) opens that order's conversation.
  if (kind === 'chat_message') {
    return { pathname: '/(main)/rider-chat', params: { orderId: String(orderId) } };
  }
  return {
    pathname: kind === 'order_delivered' ? '/(main)/rate-order' : '/(main)/track-order',
    params: { orderId: String(orderId) },
  };
}
