import notifee, { EventType } from '@notifee/react-native';
import { supabase } from './supabaseClient';
import { showOrderStatusNotification } from './orderStatusNotification';

const lastKnownStatusByOrder = new Map();

function getOrderRef(order) {
  if (order?.reference) return order.reference;
  const prefix = (order?.id || '').split('-')[0] || 'ORDER';
  return `NL-${prefix.slice(0, 8).toUpperCase()}`;
}

/**
 * Starts global realtime watcher for client orders.
 * Whenever an order updates state (assigned, picked_up, in_transit, delivered),
 * sends a local notification with sound, exact order reference, and deep-links to track-order.
 *
 * @param {object} router - Expo router instance
 * @returns {() => void} cleanup
 */
export function startOrderWatcher(router) {
  let channel = null;
  let unsubscribeAuth = null;

  async function subscribe(userId) {
    if (!userId) return;

    // 1. Snapshot initial order statuses to avoid stale alerts
    const { data: initialOrders } = await supabase
      .from('orders')
      .select('id, status, reference')
      .eq('customer_id', userId)
      .limit(30);

    if (initialOrders) {
      initialOrders.forEach((o) => {
        lastKnownStatusByOrder.set(o.id, o.status);
      });
    }

    // 2. Subscribe to realtime UPDATE events on orders
    const topic = `customer-orders-${userId}-${Date.now()}`;
    channel = supabase
      .channel(topic)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'orders',
          filter: `customer_id=eq.${userId}`,
        },
        async ({ new: order, old: oldOrder }) => {
          if (!order?.id || !order?.status) return;

          const previousStatus = lastKnownStatusByOrder.get(order.id) || oldOrder?.status;
          lastKnownStatusByOrder.set(order.id, order.status);

          // Only alert when the status genuinely changes
          if (previousStatus === order.status) return;

          const ref = getOrderRef(order);
          let title = null;
          let body = null;

          switch (order.status) {
            case 'assigned':
              title = `Courier Matched • ${ref}`;
              body = `Your order ${ref} has been matched and accepted by courier.`;
              break;
            case 'picked_up':
              title = `Package Picked Up • ${ref}`;
              body = `Your order ${ref} has been verified and picked up.`;
              break;
            case 'in_transit':
              title = `In Transit • ${ref}`;
              body = `Your order ${ref} is in transit to drop-off destination.`;
              break;
            case 'delivered':
              title = `Delivered • ${ref}`;
              body = `Your order ${ref} has been delivered successfully!`;
              break;
            default:
              break;
          }

          if (title && body) {
            await showOrderStatusNotification(
              { order_id: order.id, id: order.id, reference: ref, status: order.status },
              title,
              body
            );
          }
        }
      )
      .subscribe();
  }

  // Handle clicking notification in foreground
  const unsubscribeForeground = notifee.onForegroundEvent(({ type, detail }) => {
    if (type === EventType.PRESS) {
      const orderId = detail.notification?.data?.orderId;
      if (orderId && router) {
        try {
          router.push({
            pathname: '/(main)/track-order',
            params: { orderId: String(orderId) },
          });
        } catch (e) {
          console.warn('[orderWatcher] Navigation error:', e?.message || e);
        }
      }
    }
  });

  // Handle cold start click
  notifee.getInitialNotification().then((initial) => {
    if (initial?.notification?.data?.orderId && router) {
      const orderId = initial.notification.data.orderId;
      setTimeout(() => {
        try {
          router.push({
            pathname: '/(main)/track-order',
            params: { orderId: String(orderId) },
          });
        } catch (_) {}
      }, 500);
    }
  });

  // Wire auth lifecycle
  supabase.auth.getSession().then(({ data: { session } }) => {
    if (session?.user?.id) subscribe(session.user.id);
  });

  const { data: authSub } = supabase.auth.onAuthStateChange((_event, session) => {
    if (channel) {
      supabase.removeChannel(channel);
      channel = null;
    }
    if (session?.user?.id) {
      subscribe(session.user.id);
    }
  });
  unsubscribeAuth = authSub?.subscription?.unsubscribe;

  return () => {
    if (channel) supabase.removeChannel(channel);
    if (unsubscribeAuth) unsubscribeAuth();
    if (unsubscribeForeground) unsubscribeForeground();
  };
}
