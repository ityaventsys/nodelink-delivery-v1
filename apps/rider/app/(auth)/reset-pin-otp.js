import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Image,
  Pressable,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { colors, spacing, radius } from '../../lib/theme';
import { Button } from '../../components/Button';
import { BrandText } from '../../components/BrandText';
import { PinField } from '../../components/Field';
import { PasteCodeButton } from '../../components/PasteCodeButton';
import { useSmsOtp } from '../../lib/otpInput';
import { supabase } from '../../lib/supabaseClient';
import KeyboardAvoider from '../../components/KeyboardAvoider';

const RESEND_SECONDS = 30;

export default function ResetPinOtp() {
  const { accountId, phone } = useLocalSearchParams();
  const [code, setCode] = useState('');
  const scrollRef = useRef(null);
  const [loading, setLoading] = useState(false);
  const [resendLoading, setResendLoading] = useState(false);
  const [cooldown, setCooldown] = useState(RESEND_SECONDS);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockoutCooldown, setLockoutCooldown] = useState(0);
  const [error, setError] = useState('');
  const [resent, setResent] = useState('');
  const [smsListenKey, setSmsListenKey] = useState(0);

  // Android: fills the boxes from an incoming SMS after the user taps "Allow"
  // on the system consent sheet. Re-armed on resend (one message per start).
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

  const handleVerifyOtp = async () => {
    if (code.length < 6 || loading || lockoutCooldown > 0) return;
    setLoading(true);
    setError('');

    try {
      // verify_reset_otp is the only path now — verify_phone_otp was revoked
      // from the app (portal 2026-09-23 lockdown), so a wrong/expired code
      // can only be reported by the edge function itself.
      const { data: edgeData, error: edgeErr } = await supabase.functions.invoke('rider-auth', {
        body: {
          action: 'verify_reset_otp',
          account_id: accountId,
          phone,
          code: code.trim(),
        },
      });

      if (!edgeErr && edgeData?.ok) {
        router.push({
          pathname: '/(auth)/new-pin',
          params: {
            accountId,
            phone,
          },
        });
        return;
      }

      let message = edgeData?.error;
      if (!message && edgeErr?.context?.json) {
        const body = await edgeErr.context.json().catch(() => null);
        message = body?.error;
      }
      message = message || 'Verification code invalid.';

      const nextFailed = failedAttempts + 1;
      if (nextFailed >= 5) {
        setFailedAttempts(0);
        setLockoutCooldown(60);
        setError('Too many failed attempts. Security lockout active for 60 seconds.');
      } else {
        setFailedAttempts(nextFailed);
        const remaining = 5 - nextFailed;
        setError(`${message} (${remaining} attempt${remaining === 1 ? '' : 's'} remaining)`);
      }
    } catch (err) {
      setError(err?.message || 'Verification failed. Please try again.');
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
      // forgot_pin is the only resend path now — request_phone_otp was
      // revoked from the app (portal 2026-09-23 lockdown).
      const { data: edgeData, error: edgeErr } = await supabase.functions.invoke('rider-auth', {
        body: {
          action: 'forgot_pin',
          phone,
        },
      });

      if (edgeData?.ok) {
        setResent('A new verification code has been dispatched.');
        setCooldown(RESEND_SECONDS);
        setSmsListenKey((k) => k + 1);
        return;
      }

      let message = edgeData?.error;
      if (!message && edgeErr?.context?.json) {
        const body = await edgeErr.context.json().catch(() => null);
        message = body?.error;
      }
      setError(message || 'Could not resend code. Please try again shortly.');
    } catch (err) {
      setError('Could not resend code. Please try again shortly.');
    } finally {
      setResendLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <KeyboardAvoider style={styles.flex} scrollRef={scrollRef}>
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.navRow}>
            <Pressable
              onPress={() => router.back()}
              style={({ pressed }) => [styles.backBtn, pressed && styles.backBtnPressed]}
              hitSlop={12}
            >
              <Ionicons name="arrow-back" size={20} color={colors.charcoal} />
            </Pressable>
          </View>

          <View style={styles.header}>
            <Image
              source={require('../../assets/riderappicon.png')}
              style={styles.headerLogo}
              resizeMode="contain"
            />
            <BrandText rider style={styles.brand} />
            <Text style={styles.title}>Enter code</Text>
            <Text style={styles.sub}>
              We sent a 6-digit verification code to your registered phone number.
            </Text>
          </View>

          <View style={styles.form}>
            <PinField
              label="6-Digit Verification Code"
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
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            {resent && !error ? (
              <View style={styles.successAlert}>
                <Ionicons name="checkmark-circle" size={18} color={colors.green} />
                <Text style={styles.successText}>{resent}</Text>
              </View>
            ) : null}

            <Button
              onPress={handleVerifyOtp}
              disabled={code.length < 6 || loading || lockoutCooldown > 0}
              loading={loading}
              size="lg"
              style={styles.cta}
            >
              Verify code
            </Button>

            <View style={styles.resendRow}>
              <Text style={styles.resendPrompt}>Didn't receive the code?</Text>
              {cooldown > 0 ? (
                <Text style={styles.cooldownText}>Resend in {cooldown}s</Text>
              ) : (
                <Pressable onPress={handleResend} disabled={resendLoading}>
                  <Text style={styles.resendBtnText}>
                    {resendLoading ? 'Sending...' : 'Resend Code'}
                  </Text>
                </Pressable>
              )}
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoider>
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
  header: { marginBottom: spacing.xl },
  headerLogo: {
    width: 64,
    height: 64,
    borderRadius: 18,
    marginBottom: spacing.sm,
  },
  brand: { fontSize: 16, fontWeight: '700', color: colors.green },
  title: {
    fontSize: 28,
    fontWeight: '800',
    color: '#0F172A',
    marginTop: spacing.md,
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
  cta: {
    marginTop: spacing.xl,
    borderRadius: 16,
    backgroundColor: '#10B981',
  },
  alert: {
    backgroundColor: '#FEF2F2',
    borderRadius: radius.md,
    padding: spacing.md,
    marginTop: spacing.md,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  errorText: { flex: 1, fontSize: 13, color: colors.danger, lineHeight: 18 },
  successAlert: {
    backgroundColor: '#F0FDF4',
    borderRadius: radius.md,
    padding: spacing.md,
    marginTop: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: '#BBF7D0',
  },
  successText: { flex: 1, fontSize: 13, color: colors.green, fontWeight: '600' },
  resendRow: {
    marginTop: spacing.xl,
    alignItems: 'center',
    gap: spacing.xs,
  },
  resendPrompt: {
    fontSize: 13,
    color: '#64748B',
  },
  resendBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.green,
  },
  cooldownText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#94A3B8',
  },
});
