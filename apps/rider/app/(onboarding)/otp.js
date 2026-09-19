import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { colors, spacing } from '../../lib/theme';
import { Button } from '../../components/Button';
import { PinField } from '../../components/Field';
import { PasteCodeButton } from '../../components/PasteCodeButton';
import { useSmsOtp } from '../../lib/otpInput';
import { verifyOtp } from '../../lib/onboarding/otp';
import { startOnboarding } from '../../lib/onboarding/phone';
import { onboardingStore } from '../../lib/onboardingStore';
import { routeForStep } from '../../lib/onboarding/steps';

const RESEND_SECONDS = 30;

export default function Otp() {
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [resendLoading, setResendLoading] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockoutCooldown, setLockoutCooldown] = useState(0);
  const [error, setError] = useState('');
  const [resent, setResent] = useState('');
  const [smsListenKey, setSmsListenKey] = useState(0);

  // Android: fills the boxes from an incoming SMS after the user taps "Allow"
  // on the system consent sheet. Re-armed on resend, since the listener
  // handles one message per start.
  useSmsOtp(
    (smsCode) => {
      setCode(smsCode);
      setError('');
    },
    { length: 6, enabled: !loading, restartKey: smsListenKey }
  );

  useEffect(() => {
    if (lockoutCooldown <= 0) return undefined;
    const timer = setTimeout(() => setLockoutCooldown((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [lockoutCooldown]);
  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = setTimeout(() => setCooldown((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const handleNext = async () => {
    if (loading || lockoutCooldown > 0) return;
    setLoading(true);
    setError('');
    try {
      const state = await onboardingStore.get();
      if (!state.accountId) throw new Error('No account ID');
      const account = await verifyOtp(state.accountId, code);
      router.push(routeForStep(account.current_step || 'phone_verified'));
    } catch (err) {
      console.warn(err);
      const nextFailed = failedAttempts + 1;
      if (nextFailed >= 5) {
        setFailedAttempts(0);
        setLockoutCooldown(60);
        setError('Too many failed attempts. Security lockout active for 60 seconds.');
      } else {
        setFailedAttempts(nextFailed);
        const remaining = 5 - nextFailed;
        setError(`${err?.message || 'That code did not work.'} (${remaining} attempt${remaining === 1 ? '' : 's'} remaining)`);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (resendLoading || cooldown > 0) return;
    setResendLoading(true);
    setError('');
    setResent('');
    try {
      const state = await onboardingStore.get();
      if (!state.phone) throw new Error('Missing phone number');
      await startOnboarding(state.phone);
      setResent('New code sent. Check your messages.');
      setCooldown(RESEND_SECONDS);
      setSmsListenKey((k) => k + 1);
    } catch (err) {
      console.warn(err);
      setError(err?.message || 'Could not resend the code. Try again shortly.');
    } finally {
      setResendLoading(false);
    }
  };

  return (
    <ScrollView style={styles.wrap} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <Text style={styles.title}>Verify phone</Text>
        <Text style={styles.sub}>Enter the 6-digit code sent by SMS to your phone</Text>
      </View>

      <PinField
        label="Verification code"
        value={code}
        onChangeText={(t) => {
          setCode(t);
          setError('');
        }}
        length={6}
        mask={false}
      />
      <PasteCodeButton
        onPaste={(c) => {
          setCode(c);
          setError('');
        }}
        onInvalid={setError}
        disabled={loading}
      />

      {error ? (
        <View style={styles.alert}>
          <Ionicons name="alert-circle" size={18} color={colors.danger} />
          <Text style={styles.alertText}>{error}</Text>
        </View>
      ) : null}
      {resent && !error ? <Text style={styles.resent}>{resent}</Text> : null}

      <Button
        onPress={handleNext}
        disabled={code.length < 6 || loading || lockoutCooldown > 0}
        loading={loading}
        style={styles.cta}
      >
        Verify
      </Button>

      <View style={styles.resendRow}>
        <Text style={styles.resendPrompt}>Didn't get the code?</Text>
        <Button
          variant="ghost"
          size="sm"
          onPress={handleResend}
          disabled={cooldown > 0}
          loading={resendLoading}
          style={styles.resendButton}
        >
          {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend code'}
        </Button>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { backgroundColor: colors.surface },
  content: { padding: spacing.xl, minHeight: '100%' },
  header: { marginBottom: spacing.xl * 2 },
  title: { fontSize: 24, fontWeight: '700', color: colors.charcoal },
  sub: { fontSize: 15, color: colors.muted, marginTop: spacing.sm, lineHeight: 22 },
  alert: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.softDanger,
    borderRadius: 10,
    padding: spacing.md,
    marginTop: spacing.sm,
  },
  alertText: { flex: 1, color: colors.danger, fontSize: 14, lineHeight: 20 },
  resent: { color: colors.green, fontSize: 13, marginTop: spacing.sm },
  cta: { marginTop: spacing.xl * 2 },
  resendRow: { alignItems: 'center', marginTop: spacing.lg },
  resendPrompt: { color: colors.muted, fontSize: 13, marginBottom: spacing.xs },
  resendButton: { minHeight: 40 },
});
