import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { router } from 'expo-router';
import { colors, spacing } from '@nodelink/shared';
import { Button } from '../../components/Button';
import { Field } from '../../components/Field';
import { SelectField } from '../../components/SelectField';
import { saveGuarantors } from '../../lib/onboarding/guarantor';
import { onboardingStore } from '../../lib/onboardingStore';
import { toE164Ng } from '@nodelink/shared';

const RELATIONSHIP_OPTIONS = [
  { value: 'Parent', label: 'Parent' },
  { value: 'Sibling', label: 'Sibling' },
  { value: 'Spouse', label: 'Spouse' },
  { value: 'Employer', label: 'Employer' },
  { value: 'Friend', label: 'Friend' },
  { value: 'Colleague', label: 'Colleague' },
];

export default function Guarantor() {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [relationship, setRelationship] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const valid = name.trim().length > 1 && phone.length >= 10 && relationship !== '';

  const handleNext = async () => {
    if (!valid) return;
    setLoading(true);
    setError('');
    try {
      const state = await onboardingStore.get();
      if (!state.accountId) throw new Error('No account ID. Please restart onboarding.');
      const normalizedPhone = toE164Ng(phone);
      await saveGuarantors(state.accountId, [
        { name: name.trim(), phone: normalizedPhone, relationship },
      ]);
      router.push('/(onboarding)/payout?step=payout');
    } catch (err) {
      console.warn(err);
      setError(err.message || 'Failed to save guarantor');
    }
    setLoading(false);
  };

  return (
    <ScrollView style={styles.wrap} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <Text style={styles.title}>Guarantor</Text>
        <Text style={styles.sub}>Provide a guarantor who can vouch for you</Text>
      </View>

      <Field label="Full name" value={name} onChangeText={setName} placeholder="Jane Doe" autoCapitalize="words" />
      <Field
        label="Phone number"
        value={phone}
        onChangeText={setPhone}
        placeholder="801 234 5678"
        keyboardType="phone-pad"
        prefix="+234"
        maxLength={11}
      />
      <SelectField
        label="Relationship"
        value={relationship}
        onChange={setRelationship}
        options={RELATIONSHIP_OPTIONS}
        placeholder="Select relationship"
      />

      {error ? <Text style={styles.error}>{error}</Text> : null}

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
  error: { marginTop: spacing.md, fontSize: 14, color: colors.danger, textAlign: 'center' },
});
