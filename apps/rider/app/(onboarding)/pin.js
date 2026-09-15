import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { router } from 'expo-router';
import { colors, spacing } from '@nodelink/shared';
import { Button } from '../../components/Button';
import { PinField } from '../../components/Field';
import { savePin } from '../../lib/onboarding/pin';
import { onboardingStore } from '../../lib/onboardingStore';

export default function Pin() {
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [loading, setLoading] = useState(false);

  const valid = pin.length === 6 && pin === confirmPin;

  const handleNext = async () => {
    if (!valid) return;
    setLoading(true);
    try {
      const state = await onboardingStore.get();
      if (!state.accountId) throw new Error("No account ID");
      await savePin(state.accountId, pin);
      router.replace('/(onboarding)/complete');
    } catch (err) {
      console.warn(err);
    }
    setLoading(false);
  };

  return (
    <ScrollView style={styles.wrap} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <Text style={styles.title}>Create PIN</Text>
        <Text style={styles.sub}>Set a 6-digit PIN to secure your account</Text>
      </View>

      <PinField label="Enter PIN" value={pin} onChangeText={setPin} length={6} />
      <PinField label="Confirm PIN" value={confirmPin} onChangeText={setConfirmPin} length={6} error={pin !== confirmPin && confirmPin.length === 6 ? 'PINs do not match' : ''} />

      <Button onPress={handleNext} disabled={!valid || loading} loading={loading} style={styles.cta}>
        Complete onboarding
      </Button>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { backgroundColor: colors.surface },
  content: { padding: spacing.xl, minHeight: '100%' },
  header: { marginBottom: spacing.xl * 2 },
  title: { fontSize: 24, fontWeight: '700', color: colors.charcoal },
  sub: { fontSize: 15, color: colors.muted, marginTop: spacing.sm, lineHeight: 22 },
  cta: { marginTop: spacing.xl * 2 },
});
