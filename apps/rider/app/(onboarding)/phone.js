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
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { looksLikePhoneNumber } from '@nodelink/shared';
import { colors, spacing, radius } from '../../lib/theme';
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
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Top Bar Navigation */}
          <View style={styles.navRow}>
            <Pressable
              onPress={() => router.back()}
              style={({ pressed }) => [styles.backBtn, pressed && styles.backBtnPressed]}
              hitSlop={12}
            >
              <Ionicons name="arrow-back" size={20} color={colors.charcoal} />
            </Pressable>
            <BrandText rider style={styles.brand} />
            <View style={{ width: 40 }} />
          </View>

          {/* Header with polished app icon */}
          <View style={styles.header}>
            <Image
              source={require('../../assets/riderappicon.png')}
              style={styles.headerLogo}
              resizeMode="contain"
            />
            <Text style={styles.title}>Let's get started</Text>
            <Text style={styles.sub}>
              Enter your phone number to apply and join the NodeLink regional rider network.
            </Text>
          </View>

          {/* Form */}
          <View style={styles.form}>
            <Field
              label="Phone number"
              value={phone}
              onChangeText={(t) => {
                setPhone(t);
                setError('');
              }}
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
                  onPress={() => router.push('/(onboarding)/privacy')}
                >
                  Privacy Policy & Rider Terms
                </Text>
              </Text>
            </Pressable>

            {error ? (
              <View style={styles.alert}>
                <Ionicons name="alert-circle" size={18} color={colors.danger} />
                <Text style={styles.error}>{error}</Text>
              </View>
            ) : null}

            <Button
              onPress={handleNext}
              disabled={!valid || loading}
              loading={loading}
              size="lg"
              style={styles.cta}
            >
              Continue
            </Button>
          </View>

          {/* Footer pinned with generous spacing */}
          <View style={styles.footer}>
            <Text style={styles.footerText}>
              Already have an account?{' '}
              <Text
                style={styles.footerLink}
                onPress={() => router.replace('/(auth)/sign-in')}
              >
                Sign in
              </Text>
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#FFFFFF' },
  flex: { flex: 1 },
  content: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    paddingBottom: spacing.xl,
    flexGrow: 1,
  },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.xl,
  },
  backBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  backBtnPressed: {
    backgroundColor: '#F1F5F9',
  },
  brand: { fontSize: 16, fontWeight: '700', color: colors.green },
  header: { marginBottom: spacing.xl },
  headerLogo: {
    width: 60,
    height: 60,
    borderRadius: 16,
    marginBottom: spacing.md,
  },
  title: {
    fontSize: 28,
    fontWeight: '800',
    color: '#0F172A',
    letterSpacing: -0.5,
  },
  sub: {
    fontSize: 14,
    color: '#64748B',
    marginTop: 8,
    lineHeight: 20,
  },
  form: {
    width: '100%',
    marginTop: spacing.sm,
  },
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
    color: '#64748B',
    lineHeight: 19,
  },
  privacyLink: {
    color: colors.green,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  alert: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: '#FEF2F2',
    borderRadius: radius.md,
    padding: spacing.md,
    marginTop: spacing.md,
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  error: { flex: 1, color: colors.danger, fontSize: 13, lineHeight: 18 },
  cta: {
    marginTop: spacing.xl,
    borderRadius: 16,
    backgroundColor: '#10B981',
  },
  footer: {
    marginTop: 'auto',
    paddingTop: 48,
    paddingBottom: spacing.md,
    alignItems: 'center',
  },
  footerText: {
    fontSize: 14,
    color: '#64748B',
    textAlign: 'center',
  },
  footerLink: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.green,
  },
});
