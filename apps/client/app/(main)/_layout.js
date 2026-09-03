import { Stack } from 'expo-router';
import { colors } from '@nodelink/shared';

export default function MainLayout() {
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.lightGray },
        headerTintColor: colors.charcoal,
        headerTitleStyle: { fontWeight: '700' },
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.lightGray },
      }}
    />
  );
}
