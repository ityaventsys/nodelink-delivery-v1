import { Stack, router, useLocalSearchParams } from 'expo-router';
import { Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '@nodelink/shared';
import { OnboardingProgress } from '../../components/OnboardingProgress';

function handleBack() {
  if (router.canGoBack()) {
    router.back();
  } else {
    router.replace('/(auth)/welcome');
  }
}

export default function OnboardingLayout() {
  const { step } = useLocalSearchParams();
  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <OnboardingProgress currentStep={step || 'phone_pending'} onBack={handleBack} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.surface },
        }}
      />
    </SafeAreaView>
  );
}

const styles = {
  safe: { flex: 1, backgroundColor: colors.surface },
};
