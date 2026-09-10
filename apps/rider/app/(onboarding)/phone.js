import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Image,
  Pressable,
  Linking,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { spacing, looksLikePhoneNumber } from '@nodelink/shared';
import { colors, radius } from '../../lib/theme';
import { Button } from '../../components/Button';
import { BrandText } from '../../components/BrandText';
import { Field } from '../../components/Field';
import { startOnboarding } from '../../lib/onboarding/phone';
import { routeForStep } from '../../lib/onboarding/steps';

export default function Phone() {
  const [phone, setPhone] = useState('');
  const [agreedPrivacy, setAgreedPrivacy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const valid = looksLikePhoneNumber(phone) && agreedPrivacy;

  const handleNext = async () => {
    if (!valid) return;
    setLoading(true);
    setError('');
    try {
      const account = await startOnboarding(phone, '');
      if (account.phone_verified) {
         router.push(routeForStep(account.current_step));
      } else {
         router.push('/(onboarding)/otp?step=phone_verified');
      }
    } catch (err) {
      console.warn(err);
      if (err?.code === '42501') {
        setError('We cannot start rider registration yet. Please contact support.');
      } else {
        setError('We could not start your application. Check the number and try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.wrap} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.header}>
        <Image source={require('../../assets/riderappicon.png')} style={styles.logo} resizeMode="contain" />
        <BrandText rider style={styles.brand} />
        <Text style={styles.title}>Let's get started</Text>
        <Text style={styles.sub}>Enter your phone number to join the NodeLink rider network</Text>
      </View>

      <Field
        label="Phone number"
        value={phone}
        onChangeText={setPhone}
        placeholder="801 234 5678"
        keyboardType="phone-pad"
        prefix="+234"
        maxLength={11}
      />

      {/* Privacy Policy Agreement Checkbox */}
      <Pressable
        style={styles.privacyRow}
        onPress={() => setAgreedPrivacy((v) => !v)}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: agreedPrivacy }}
      >
        <View style={[styles.checkbox, agreedPrivacy && styles.checkboxChecked]}>
          {agreedPrivacy ? <Ionicons name="checkmark" size={13} color={colors.white} /> : null}
        </View>
        <Text style={styles.privacyText}>
          I have read and agree to the{' '}
          <Text
            style={styles.privacyLink}
            onPress={(e) => {
              e.stopPropagation();
              Linking.openURL('https://nodelink.ng/privacy');
            }}
          >
            NodeLink Privacy Policy
          </Text>
        </Text>
      </Pressable>

      {error ? <View style={styles.alert}>
        <Ionicons name="alert-circle" size={20} color={colors.danger} />
        <Text style={styles.error}>{error}</Text>
      </View> : null}

      <Button onPress={handleNext} disabled={!valid || loading} loading={loading} style={styles.cta}>
        Continue
      </Button>

      <View style={styles.signInRow}>
        <Text style={styles.signInPrompt}>Already have an account?</Text>
        <Button variant="orange" onPress={() => router.replace('/(auth)/sign-in')} style={styles.signInButton}>
          Sign in
        </Button>
      </View>
    </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.surface },
  content: { padding: spacing.xl, paddingTop: spacing.lg, flexGrow: 1, justifyContent: 'center' },
  header: { alignItems: 'center', marginBottom: spacing.xl },
  logo: { width: 72, height: 72 },
  brand: { fontSize: 14, fontWeight: '700', color: colors.green, marginTop: spacing.xs },
  title: { fontSize: 28, fontWeight: '700', color: colors.charcoal },
  sub: { fontSize: 15, color: colors.muted, marginTop: spacing.sm, lineHeight: 22, textAlign: 'center' },
  cta: { marginTop: spacing.lg },
  alert: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.softDanger, borderRadius: 10, padding: spacing.md, marginTop: spacing.sm },
  error: { flex: 1, color: colors.danger, fontSize: 14, lineHeight: 20 },
  signInRow: { alignItems: 'center', marginTop: spacing.lg },
  signInPrompt: { color: colors.muted, fontSize: 13, marginBottom: spacing.xs },
  signInButton: { minHeight: 42, paddingHorizontal: spacing.xl },
  privacyRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: spacing.md,
    gap: spacing.sm,
    paddingHorizontal: 2,
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: radius.sm - 3,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  checkboxChecked: {
    backgroundColor: colors.green,
    borderColor: colors.green,
  },
  privacyText: {
    flex: 1,
    fontSize: 13,
    color: colors.muted,
    lineHeight: 19,
  },
  privacyLink: {
    color: colors.green,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
});
