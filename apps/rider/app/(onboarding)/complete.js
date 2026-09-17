import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { colors, spacing, typography, icons } from '../../lib/theme';
import { Button } from '../../components/Button';
import { onboardingStore } from '../../lib/onboardingStore';

export default function Complete() {
  React.useEffect(() => {
    onboardingStore.clear();
  }, []);

  return (
    <View style={styles.wrap}>
      <View style={styles.iconWrap}>
        <Ionicons name={icons.check} size={36} color={colors.white} />
      </View>
      <Text style={styles.title}>Application submitted</Text>
      <Text style={styles.sub}>
        We'll review your details and notify you when you're approved. Then sign in with your phone
        and PIN.
      </Text>
      <Button onPress={() => router.replace('/(auth)/sign-in')} style={styles.btn}>
        Return to sign in
      </Button>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  iconWrap: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.lg,
  },
  title: { ...typography.title, color: colors.charcoal, textAlign: 'center' },
  sub: {
    ...typography.body,
    color: colors.muted,
    marginTop: spacing.md,
    textAlign: 'center',
    lineHeight: 22,
  },
  btn: { marginTop: spacing.xl * 2, width: '100%' },
});
