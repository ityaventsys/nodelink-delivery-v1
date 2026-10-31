import React, { useEffect } from 'react';
import { LogBox } from 'react-native';
import 'react-native-gesture-handler';
import { Stack, router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { colors } from '@nodelink/shared';
import { OrderAlertModal } from '../components/OrderAlertModal';
import { IncomingCallModal } from '../components/IncomingCallModal';
import { ActiveCallModal } from '../components/ActiveCallModal';
import { NetworkOfflineModal } from '../components/NetworkOfflineModal';
import { SosOverlay } from '../components/SosOverlay';
import { UpdateRequiredGate } from '../components/UpdateRequiredGate';
import { session } from '../lib/session';
import { ensureRiderSession } from '../lib/authSession';
import {
  registerForPushNotificationsAsync,
  setupNotificationListeners,
  ensureNotificationChannels,
} from '../lib/notifications';
import { activeCallManager } from '../lib/activeCallManager';
import { declineCall } from '../lib/calls';
import { startGlobalMessageWatcher } from '../lib/globalMessageWatcher';
import { onNetworkRestored } from '../lib/network';
import { requestAllAppPermissions } from '../lib/permissions';
import { watchPresenceHeartbeat } from '../lib/presenceHeartbeat';
import { watchArrivals } from '../lib/arrivalWatch';
import { watchDiscipline } from '../lib/discipline';
import { openDiscipline } from '../lib/disciplineNav';
import { markHandedOver, selectJob, setActiveJobs } from '../lib/riderState';
import { fetchActiveOrdersForRider } from '../lib/orders';
import { restoreOverlay } from '../lib/overlayBubble';
import { fetchRemittanceAccount } from '../lib/payments';

LogBox.ignoreLogs([
  // Dev-only: Expo's withDevTools keep-awake hook rejects when it runs before
  // the Activity is attached (first launch). Not present in release builds.
  'Unable to activate keep awake',
  'expo-notifications: Android Push notifications',
  '`expo-notifications` functionality is not fully supported in Expo Go',
]);

export default function RootLayout() {
  useEffect(() => {
    let stopWatcher = null;

    // 0. Initialize notification channels and request all app permissions upfront at the root
    ensureNotificationChannels().catch(() => {});
    requestAllAppPermissions().catch((err) => {
      console.warn('[RootLayout] Error requesting permissions:', err);
    });

    // Refresh the saved remittance account (portal 0162) while online.
    session.get().then((sess) => {
      if (sess?.riderId) fetchRemittanceAccount().catch(() => {});
    });

    // 1. Setup notification tap responses (auto-navigates on tap)
    const cleanupListeners = setupNotificationListeners({
      onOrderTap: (orderId) => {
        router.push({ pathname: '/active-job', params: { orderId } });
      },
      onTicketTap: (ticketId) => {
        router.push({ pathname: '/ticket-detail', params: { ticketId } });
      },
      onChatTap: (orderId) => {
        router.push({ pathname: '/order-chat', params: { orderId } });
      },
      onCallAccept: (callId, orderId) => {
        activeCallManager.startCall(callId, { orderId, mode: 'incoming' });
      },
      onCallDecline: (callId) => {
        declineCall(callId).catch(() => {});
      },
      onDisciplineTap: () => {
        openDiscipline();
      },
      onClosedOrderTap: (type) => {
        if (type === 'order_cancelled') router.push('/(main)');
        else router.push({ pathname: '/trips', params: { tab: 'declined' } });
      },
      onOfferTap: () => {
        // Live offer → the popup is over whatever screen this is; lapsed
        // offer → it's listed on Jobs as a missed offer.
        session.get().then((sess) => {
          if (sess?.riderId) router.push('/(main)/jobs');
        });
      },
      onHandoverReceived: (orderId, { tapped }) => {
        if (!orderId) return;
        markHandedOver(orderId);
        // The job may not be in the held list until the next sync; fetch it
        // now so it can be selected straight away.
        session.get().then(async (sess) => {
          if (!sess?.riderId) return;
          const jobs = await fetchActiveOrdersForRider(sess.riderId).catch(() => null);
          if (jobs?.some((j) => j.id === orderId)) {
            setActiveJobs(jobs);
            markHandedOver(orderId);
          }
          if (tapped) router.push({ pathname: '/active-job', params: { orderId } });
        });
      },
      onDeadlineTap: (orderId) => {
        if (!orderId) return;
        selectJob(orderId);
        router.push({ pathname: '/active-job', params: { orderId } });
      },
      onNearbyJobsTap: (nodeId) => {
        router.push({ pathname: '/(main)/jobs', params: { nearbyNodeId: nodeId || '' } });
      },
      onReceiverPhoneUpdated: (orderId) => {
        // Navigate to active job screen to trigger order refresh with new phone number
        router.push({ pathname: '/active-job', params: { orderId } });
      },
    });

    // 2. Ensure active Supabase Auth session & register push token + message watcher for active rider
    ensureRiderSession().catch(() => {});
    const registerPushAndWatchers = () => {
      session.get().then((sess) => {
        if (sess?.riderId) {
          registerForPushNotificationsAsync(sess.riderId).catch((err) => {
            console.warn('[RootLayout] Push registration note:', err?.message || err);
          });
          if (!stopWatcher) {
            stopWatcher = startGlobalMessageWatcher(sess.riderId);
          }
        }
      });
    };

    registerPushAndWatchers();
    restoreOverlay().catch(() => {});
    const stopPresenceWatch = watchPresenceHeartbeat();
    const stopArrivalWatch = watchArrivals();
    const stopDisciplineWatch = watchDiscipline();
    const unsubNet = onNetworkRestored(() => {
      registerPushAndWatchers();
    });

    return () => {
      if (cleanupListeners) cleanupListeners();
      if (unsubNet) unsubNet();
      if (stopWatcher) stopWatcher();
      stopPresenceWatch();
      stopArrivalWatch();
      stopDisciplineWatch();
    };
  }, []);
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.surface },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="(auth)" options={{ headerShown: false }} />
        <Stack.Screen name="(main)" options={{ headerShown: false }} />
        <Stack.Screen name="active-job" options={{ headerShown: false }} />
        <Stack.Screen name="trips" options={{ headerShown: false }} />
        <Stack.Screen name="support" options={{ headerShown: false }} />
        <Stack.Screen name="ticket-detail" options={{ headerShown: false }} />
        <Stack.Screen name="order-chat" options={{ headerShown: false }} />
        <Stack.Screen name="discipline" options={{ headerShown: false }} />
        <Stack.Screen name="rewards" options={{ headerShown: false }} />
      </Stack>
      <OrderAlertModal />
      <IncomingCallModal />
      <ActiveCallModal />
      <NetworkOfflineModal />
      <SosOverlay />
      <UpdateRequiredGate />
    </GestureHandlerRootView>
  );
}
