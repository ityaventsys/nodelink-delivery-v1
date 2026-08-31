import { Stack } from 'expo-router';
import { colors } from '@nodelink/shared';

export default function MainLayout() {
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.navy },
        headerTintColor: colors.white,
      }}
    />
  );
}
