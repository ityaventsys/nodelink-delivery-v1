import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { router } from 'expo-router';
import { colors, spacing } from '@nodelink/shared';
import { Button } from '../../components/Button';
import { Field } from '../../components/Field';
import { saveIdentity } from '../../lib/onboarding/identity';
import { onboardingStore } from '../../lib/onboardingStore';
import { updateFirstName } from '../../lib/onboarding/phone';

export default function Identity() {
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [loading, setLoading] = useState(false);

  const valid = firstName.trim().length > 0 && lastName.trim().length > 0;

  const handleNext = async () => {
    if (!valid) return;
    setLoading(true);
    try {
      const state = await onboardingStore.get();
      if (!state.accountId) throw new Error("No account ID");
      await updateFirstName(state.accountId, firstName);
      await saveIdentity(state.accountId, {
        first_name: firstName,
        last_name: lastName
      });
      router.push('/(onboarding)/vehicle?step=vehicle');
    } catch (err) {
      console.warn(err);
    }
    setLoading(false);
  };

  return (
    <ScrollView style={styles.wrap} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <Text style={styles.title}>Personal details</Text>
        <Text style={styles.sub}>Tell us your name so we can address you properly</Text>
      </View>

      <Field label="First name" value={firstName} onChangeText={setFirstName} placeholder="John" autoCapitalize="words" />
      <Field label="Last name" value={lastName} onChangeText={setLastName} placeholder="Doe" autoCapitalize="words" />

      <Button onPress={handleNext} disabled={!valid || loading} loading={loading} style={styles.cta}>
        Continue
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
