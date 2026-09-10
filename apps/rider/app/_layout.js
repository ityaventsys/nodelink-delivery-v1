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
import { session } from '../lib/session';
import { ensureRiderSession } from '../lib/authSession';
import {
  registerForPushNotificationsAsync,
  setupNotificationListeners,
} from '../lib/notifications';

LogBox.ignoreLogs([
  '[expo-av]: Expo AV has been deprecated',
  'expo-notifications: Android Push notifications',
  '`expo-notifications` functionality is not fully supported in Expo Go',
]);

export default function RootLayout() {
  useEffect(() => {
    // 1. Setup notification tap responses (auto-navigates on tap)
    const cleanupListeners = setupNotificationListeners({
      onOrderTap: (orderId) => {
        router.push({ pathname: '/active-job', params: { orderId } });
      },
      onTicketTap: (ticketId) => {
        router.push({ pathname: '/ticket-detail', params: { ticketId } });
      },
    });

    // 2. Ensure active Supabase Auth session & register push token for active rider
    ensureRiderSession().catch(() => {});
    session.get().then((sess) => {
      if (sess?.riderId) {
        registerForPushNotificationsAsync(sess.riderId).catch((err) => {
          console.warn('[RootLayout] Push registration error:', err.message);
        });
      }
    });

    return () => {
      if (cleanupListeners) cleanupListeners();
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
        <Stack.Screen name="(onboarding)" options={{ headerShown: false }} />
        <Stack.Screen name="(main)" options={{ headerShown: false }} />
        <Stack.Screen name="active-job" options={{ headerShown: false }} />
        <Stack.Screen name="trips" options={{ headerShown: false }} />
        <Stack.Screen name="support" options={{ headerShown: false }} />
        <Stack.Screen name="ticket-detail" options={{ headerShown: false }} />
      </Stack>
      <OrderAlertModal />
      <IncomingCallModal />
      <ActiveCallModal />
    </GestureHandlerRootView>
  );
}
