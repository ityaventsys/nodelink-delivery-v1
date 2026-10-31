import { useCallback, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import notifee from '@notifee/react-native';
import { supabase } from './supabaseClient';
import { isAwaitingConfirmation, isManualMatching } from './riderChoice';
import { isHostHandled } from './interstate';
import { showOrderStatusNotification } from './orderStatusNotification';

// Orders that still have no rider committed: `created`, or `assigned` with
// nobody having accepted yet. The Track screen is where that gets resolved —
// it retries the match, and it's the only place to choose a rider, raise the
// extra or switch matching mode. This module keeps the customer pointed back
// at it: a card on Home (usePendingOrders) and a notification when the app is
// sent to the background (startPendingOrderReminder).

const PENDING_COLUMNS =
  'id, reference, status, matching_mode, assigned_rider_id, accepted_by_rider_at, created_at, ' +
  'awaiting_confirmation_at';
const PENDING_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const POLL_MS = 20000; // same cadence as Track's own match retry
const REMINDER_STATUS = 'needs_attention';

let cache = [];

export async function fetchPendingOrders() {
  const since = new Date(Date.now() - PENDING_MAX_AGE_MS).toISOString();
  const { data, error } = await supabase
    .from('orders')
    .select(PENDING_COLUMNS)
    .in('status', ['created', 'assigned'])
    .is('accepted_by_rider_at', null)
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(5);
  if (error) return null; // signed out / offline — callers keep what they have
  cache = data ?? [];
  return cache;
}

export function orderRef(order) {
  if (order?.reference) return order.reference;
  return `NL-${String(order?.id || '').split('-')[0].slice(0, 8).toUpperCase()}`;
}

/** What the customer should know about one pending order. */
export function pendingOrderCopy(order) {
  const ref = orderRef(order);
  // Held web order (portal 0137): nothing for the customer to do but answer.
  if (isAwaitingConfirmation(order)) {
    return {
      title: `Confirming ${ref}`,
      body: 'NodeLink will call you shortly to confirm this order. Once confirmed, we find you a rider.',
    };
  }
  // Interstate (portal 0158): no rider to find or wait for.
  if (isHostHandled(order)) {
    return {
      title: `Interstate order ${ref}`,
      body: 'It goes by carrier from the NodeLink host. See the times on the tracking screen.',
    };
  }
  if (isManualMatching(order)) {
    return order.status === 'assigned'
      ? {
          title: `Waiting for your rider to accept ${ref}`,
          body: "If they don't take it, you'll need to pick someone else on the tracking screen.",
        }
      : {
          title: `Choose a rider for ${ref}`,
          body: "This order won't move until you pick a rider on the tracking screen.",
        };
  }
  return order.status === 'assigned'
    ? {
        title: `A rider has been offered ${ref}`,
        body: "Stay on the tracking screen to see when they accept — or what to do if they don't.",
      }
    : {
        title: `Still finding a rider for ${ref}`,
        body: 'Keep the tracking screen open: we keep searching from there, and you can add an extra or choose a rider yourself.',
      };
}

/**
 * Pending orders for the focused screen, refreshed every 20 s. Automatic
 * orders with no rider are also re-matched from here, so the search doesn't
 * stall just because the customer left Track.
 */
export function usePendingOrders() {
  const [orders, setOrders] = useState(cache);
  const busyRef = useRef(false);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;

      const tick = async () => {
        if (busyRef.current) return;
        busyRef.current = true;
        try {
          const pending = await fetchPendingOrders();
          if (cancelled || !pending) return;
          setOrders(pending);
          const unmatched = pending.filter(
            (o) =>
              o.status === 'created' && !isAwaitingConfirmation(o) && !isManualMatching(o) && !isHostHandled(o)
          );
          if (unmatched.length === 0) return;
          // No-op server-side when nobody is available (portal 0027).
          await Promise.all(
            unmatched.map((o) => supabase.rpc('match_rider_to_order', { p_order_id: o.id }))
          );
          const after = await fetchPendingOrders();
          if (!cancelled && after) setOrders(after);
        } finally {
          busyRef.current = false;
        }
      };

      tick();
      const interval = setInterval(tick, POLL_MS);
      return () => {
        cancelled = true;
        clearInterval(interval);
      };
    }, [])
  );

  return orders;
}

const reminderId = (orderId) => `order-${orderId}-${REMINDER_STATUS}`;

/**
 * App sent to the background with an order still waiting for a rider → one
 * notification asking the customer back (tap opens tracking, via the same
 * route as every order notification). Cleared when the app returns.
 * @returns {() => void} cleanup
 */
export function startPendingOrderReminder() {
  let shownIds = [];

  const sub = AppState.addEventListener('change', async (next) => {
    if (next === 'active') {
      const ids = shownIds;
      shownIds = [];
      ids.forEach((id) => notifee.cancelNotification(reminderId(id)).catch(() => {}));
      return;
    }
    if (next !== 'background') return;

    // The fetch may not finish before Android suspends the app — fall back to
    // what the last refresh saw.
    const pending = (await fetchPendingOrders().catch(() => null)) ?? cache;
    const order = pending[0];
    if (!order || AppState.currentState === 'active') return;

    const { title, body } = pendingOrderCopy(order);
    try {
      await showOrderStatusNotification(
        { order_id: order.id, reference: orderRef(order), status: REMINDER_STATUS },
        title,
        body
      );
      shownIds = [order.id];
    } catch (_) {}
  });

  return () => sub.remove();
}
