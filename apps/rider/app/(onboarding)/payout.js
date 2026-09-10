import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { router } from 'expo-router';
import { colors, spacing } from '@nodelink/shared';
import { Button } from '../../components/Button';
import { Field } from '../../components/Field';
import { SelectField } from '../../components/SelectField';
import { savePayout } from '../../lib/onboarding/payout';
import { onboardingStore } from '../../lib/onboardingStore';

const BANK_OPTIONS = [
  { value: 'Access Bank', label: 'Access Bank' },
  { value: 'GTBank', label: 'GTBank' },
  { value: 'UBA', label: 'UBA' },
  { value: 'Zenith Bank', label: 'Zenith Bank' },
  { value: 'First Bank', label: 'First Bank' },
  { value: 'Kuda Bank', label: 'Kuda Bank' },
  { value: 'Opay', label: 'OPay' },
  { value: 'Palmpay', label: 'PalmPay' },
];

export default function Payout() {
  const [bank, setBank] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [accountName, setAccountName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const valid = bank !== '' && accountNumber.length === 10 && accountName.trim().length > 1;

  const handleNext = async () => {
    if (!valid) return;
    setLoading(true);
    setError('');
    try {
      const state = await onboardingStore.get();
      if (!state.accountId) throw new Error('No account ID. Please restart onboarding.');
      await savePayout(state.accountId, {
        bank_name: bank,
        account_number: accountNumber,
        account_name: accountName.trim(),
      });
      router.push('/(onboarding)/documents?step=documents');
    } catch (err) {
      console.warn(err);
      setError(err.message || 'Failed to save payout details');
    }
    setLoading(false);
  };

  return (
    <ScrollView style={styles.wrap} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <Text style={styles.title}>Payout details</Text>
        <Text style={styles.sub}>Where should we send your earnings?</Text>
      </View>

      <SelectField label="Bank" value={bank} onChange={setBank} options={BANK_OPTIONS} placeholder="Select bank" />
      <Field
        label="Account number"
        value={accountNumber}
        onChangeText={setAccountNumber}
        placeholder="1234567890"
        keyboardType="number-pad"
        maxLength={10}
      />
      <Field
        label="Account name"
        value={accountName}
        onChangeText={setAccountName}
        placeholder="John Doe"
        autoCapitalize="words"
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
