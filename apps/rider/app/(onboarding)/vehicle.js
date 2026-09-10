import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { router } from 'expo-router';
import { colors, spacing } from '@nodelink/shared';
import { Button } from '../../components/Button';
import { Field } from '../../components/Field';
import { SelectField } from '../../components/SelectField';
import { saveVehicle } from '../../lib/onboarding/vehicle';
import { onboardingStore } from '../../lib/onboardingStore';

const VEHICLE_OPTIONS = [
  { value: 'motorcycle', label: 'Motorcycle' },
  { value: 'tricycle', label: 'Tricycle (Keke)' },
  { value: 'bicycle', label: 'Bicycle' },
  { value: 'van', label: 'Van' },
  { value: 'car', label: 'Car' },
];

export default function Vehicle() {
  const [vehicleType, setVehicleType] = useState('');
  const [plateNumber, setPlateNumber] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const valid = vehicleType !== '' && plateNumber.trim().length >= 4;

  const handleNext = async () => {
    if (!valid) return;
    setLoading(true);
    setError('');
    try {
      const state = await onboardingStore.get();
      if (!state.accountId) throw new Error('No account ID. Please restart onboarding.');
      await saveVehicle(state.accountId, {
        vehicle_type: vehicleType,
        plate_number: plateNumber.trim().toUpperCase(),
      });
      router.push('/(onboarding)/guarantor?step=guarantor');
    } catch (err) {
      console.warn(err);
      setError(err.message || 'Failed to save vehicle details');
    }
    setLoading(false);
  };

  return (
    <ScrollView style={styles.wrap} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <Text style={styles.title}>Your vehicle</Text>
        <Text style={styles.sub}>What type of vehicle will you use for deliveries?</Text>
      </View>

      <SelectField
        label="Vehicle type"
        value={vehicleType}
        onChange={setVehicleType}
        options={VEHICLE_OPTIONS}
        placeholder="Select vehicle"
      />

      <Field
        label="Plate number"
        value={plateNumber}
        onChangeText={setPlateNumber}
        placeholder="e.g. ABC 123 XY"
        autoCapitalize="characters"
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
