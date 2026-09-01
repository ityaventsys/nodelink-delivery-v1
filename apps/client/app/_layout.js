import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { colors } from '@nodelink/shared';
import { OrderDraftProvider } from '../lib/orderDraft';

export default function RootLayout() {
  return (
    <OrderDraftProvider>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.white },
          animation: 'slide_from_right',
        }}
      />
    </OrderDraftProvider>
  );
}
