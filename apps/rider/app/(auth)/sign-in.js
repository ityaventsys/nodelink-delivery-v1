import React, { useEffect, useState } from 'react';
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
import * as SecureStore from 'expo-secure-store';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { colors, spacing, radius } from '../../lib/theme';
import { Button } from '../../components/Button';
import { BrandText } from '../../components/BrandText';
import { Field, PinField } from '../../components/Field';
import { session } from '../../lib/session';
import { supabase } from '../../lib/supabaseClient';
import { registerForPushNotificationsAsync } from '../../lib/notifications';
import { RIDER_POLICY_VERSION } from '../../constants/policy';
import { openRiderApplication } from '../../lib/riderApplication';

// `rider-auth` now rate-limits `login` itself (portal migration 0079, per
// PORTAL_REPLY_login_rate_limit.md): 5 wrong PINs for a phone number within
// 15 minutes locks that number server-side, regardless of caller. This is
// just a local cache of the server's `locked_until` so the UI can show a
// countdown across screen re-renders / app restarts without re-asking the
// server on every keystroke — the server is the source of truth, not us.
const LOGIN_LOCKOUT_KEY = 'nodelink_rider_login_lockout_v1';

export default function SignIn() {
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [lockoutUntil, setLockoutUntil] = useState(0);
  const [lockoutRemaining, setLockoutRemaining] = useState(0);

  // Normalize Nigerian phone: user inputs digits (e.g. 08114129349 or 8114129349)
  const digits = String(phone || '').replace(/\D/g, '');
  const canonicalDigits =
    digits.startsWith('0') && digits.length === 11
      ? '234' + digits.slice(1)
      : digits.startsWith('234') && digits.length === 13
      ? digits
      : digits.length === 10 && !digits.startsWith('0')
      ? '234' + digits
      : digits;

  const e164Phone = canonicalDigits.length === 13 ? `+${canonicalDigits}` : '';
  const canonicalPhone = canonicalDigits;

  const isPhoneValid =
    (digits.startsWith('0') && digits.length === 11) ||
    (digits.startsWith('234') && digits.length === 13) ||
    (!digits.startsWith('0') && digits.length === 10);

  const valid = isPhoneValid && pin.length === 6;
  const isLockedOut = lockoutRemaining > 0;

  // Load any lockout left over from a previous attempt on this phone number.
  useEffect(() => {
    if (!canonicalPhone) {
      setLockoutUntil(0);
      return;
    }
    SecureStore.getItemAsync(LOGIN_LOCKOUT_KEY)
      .then((raw) => {
        if (!raw) return;
        const stored = JSON.parse(raw);
        if (stored?.phone === canonicalPhone && stored?.lockedUntil > Date.now()) {
          setLockoutUntil(stored.lockedUntil);
        } else {
          setLockoutUntil(0);
        }
      })
      .catch(() => {});
  }, [canonicalPhone]);

  useEffect(() => {
    if (!lockoutUntil) {
      setLockoutRemaining(0);
      return undefined;
    }
    const tick = () => {
      const remaining = lockoutUntil - Date.now();
      if (remaining <= 0) {
        setLockoutRemaining(0);
        setLockoutUntil(0);
        SecureStore.deleteItemAsync(LOGIN_LOCKOUT_KEY).catch(() => {});
      } else {
        setLockoutRemaining(remaining);
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [lockoutUntil]);

  const handleSignIn = async () => {
    if (!valid || loading || isLockedOut) return;
    setLoading(true);
    setError('');

    try {
      let authSession = null;
      let riderInfo = null;

      // login_rider_with_pin was revoked from anon in migration 0079 — the
      // edge function is the only path, and it's now the one place the
      // server actually enforces the attempt limit.
      const { data: edgeData, error: edgeErr } = await supabase.functions.invoke('rider-auth', {
        body: {
          phone: canonicalPhone,
          pin: pin.trim(),
        },
      });

      if (!edgeErr && edgeData?.ok) {
        authSession = edgeData.session;
        riderInfo = edgeData.rider;
      } else {
        let body = null;
        if (edgeErr?.context?.json) {
          body = await edgeErr.context.json().catch(() => null);
        }
        const message = body?.error || edgeData?.error;
        const status = edgeErr?.context?.status;

        if (status === 429 && body?.code === 'too_many_attempts') {
          const lockedUntil = body.locked_until
            ? new Date(body.locked_until).getTime()
            : Date.now() + (Number(body.retry_after_seconds) || 0) * 1000;
          await SecureStore.setItemAsync(
            LOGIN_LOCKOUT_KEY,
            JSON.stringify({ phone: canonicalPhone, lockedUntil })
          ).catch(() => {});
          setLockoutUntil(lockedUntil);
          setError(message || 'Too many wrong PINs. Please try again later, or reset your PIN.');
        } else if (status === 503) {
          // Server couldn't check the lockout itself and refused rather than
          // allowing unlimited guesses — not a real lockout, just try again.
          setError(message || 'Sign-in is temporarily unavailable. Please try again shortly.');
        } else {
          setError(message || 'Invalid phone number or PIN. Please check your details or reset your PIN.');
        }
        setLoading(false);
        return;
      }

      // Successful login clears any cached lockout for this phone.
      SecureStore.deleteItemAsync(LOGIN_LOCKOUT_KEY).catch(() => {});

      // Attach Supabase Auth session if minted
      if (authSession) {
        await supabase.auth.setSession(authSession).catch(() => {});
      }

      // Complete login session
      const resolvedRiderId = riderInfo.rider_id || riderInfo.riderId || riderInfo.id || riderInfo.account_id || null;
      const riderName =
        riderInfo.full_name ||
        [riderInfo.first_name, riderInfo.last_name || riderInfo.surname].filter(Boolean).join(' ') ||
        riderInfo.name ||
        riderInfo.first_name ||
        'Rider Partner';

      // Policy acceptance is durable server-side (riders.policy_agreed_version,
      // written by policy.js) but local session storage isn't — expo-secure-store
      // is Keystore-backed on Android and gets wiped on every uninstall, which a
      // fresh dev/rebuild install almost always is, forcing a re-sign-in right
      // here. Check what this rider has actually already agreed to instead of
      // unconditionally clearing it, so a real re-sign-in on an unchanged policy
      // doesn't re-prompt them.
      let acceptedPolicyVersion = null;
      if (resolvedRiderId) {
        try {
          const { data: riderRow } = await supabase
            .from('riders')
            .select('policy_agreed_version')
            .eq('id', resolvedRiderId)
            .maybeSingle();
          acceptedPolicyVersion = riderRow?.policy_agreed_version || null;
        } catch (err) {
          console.warn('[SignIn] Could not check policy agreement status:', err?.message);
        }
      }

      await session.set({
        accountId: riderInfo.account_id || resolvedRiderId,
        riderId: resolvedRiderId,
        phone: riderInfo.whatsapp_phone || riderInfo.phone || canonicalPhone,
        name: riderName,
        approved: true,
        acceptedPolicyVersion,
      });

      if (resolvedRiderId) {
        registerForPushNotificationsAsync(resolvedRiderId).catch(() => {});
      }

      // Only the current policy version counts as accepted — an older
      // acceptance (or none) still routes through the policy screen, but a
      // matching one skips straight to dispatch.
      router.replace(acceptedPolicyVersion === RIDER_POLICY_VERSION ? '/(main)' : '/(auth)/policy');
    } catch (err) {
      console.warn('[SignIn] exception:', err?.message);
      setError(err?.message || 'Unable to sign in. Please check your connection.');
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
              accessibilityRole="button"
              accessibilityLabel="Go back"
            >
              <Ionicons name="arrow-back" size={20} color={colors.charcoal} />
            </Pressable>
          </View>

          {/* Header */}
          <View style={styles.header}>
            <Image
              source={require('../../assets/riderappicon.png')}
              style={styles.headerLogo}
              resizeMode="contain"
            />
            <BrandText rider style={styles.brand} />
            <Text style={styles.title}>Rider Sign in</Text>
            <Text style={styles.sub}>
              Enter your registered mobile number and 6-digit PIN to access dispatch.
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
              placeholder="0803 000 0000"
              keyboardType="phone-pad"
              maxLength={16}
            />
            <Text style={styles.phoneHint}>{e164Phone || '+234 …'}</Text>

            <PinField
              label="Passcode PIN"
              value={pin}
              onChangeText={(t) => {
                setPin(t);
                setError('');
              }}
              length={6}
              mask={true}
              allowToggleMask={true}
            />

            {/* Forgot PIN Recovery Link */}
            <Pressable
              onPress={() => router.push('/(auth)/forgot-pin')}
              style={styles.forgotPinRow}
              hitSlop={8}
            >
              <Text style={styles.forgotPinText}>Forgot 6-digit PIN?</Text>
            </Pressable>

            {isLockedOut ? (
              <View style={styles.alert}>
                <Ionicons name="lock-closed" size={18} color={colors.danger} />
                <Text style={styles.errorText}>
                  Too many failed attempts. Try again in{' '}
                  {String(Math.floor(lockoutRemaining / 60000)).padStart(2, '0')}:
                  {String(Math.floor((lockoutRemaining % 60000) / 1000)).padStart(2, '0')}.
                </Text>
              </View>
            ) : error ? (
              <View style={styles.alert}>
                <Ionicons name="alert-circle" size={18} color={colors.danger} />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            <Button
              onPress={handleSignIn}
              disabled={!valid || loading || isLockedOut}
              loading={loading}
              size="lg"
              style={styles.cta}
            >
              Sign in
            </Button>
          </View>

          {/* Footer */}
          <View style={styles.footer}>
            <Text style={styles.footerText}>
              New to NodeLink service?{' '}
              <Text
                style={styles.footerLink}
                onPress={openRiderApplication}
              >
                Register as rider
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
  phoneHint: {
    fontSize: 12,
    color: '#059669',
    marginTop: 4,
    marginBottom: spacing.sm,
    fontWeight: '600',
  },
  forgotPinRow: {
    alignSelf: 'flex-end',
    marginTop: spacing.xs,
    paddingVertical: spacing.xs,
  },
  forgotPinText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.green,
  },
  cta: {
    marginTop: spacing.lg,
    borderRadius: 16,
    backgroundColor: '#10B981',
  },
  alert: {
    backgroundColor: '#FEF2F2',
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
    marginTop: spacing.sm,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  errorText: { flex: 1, fontSize: 13, color: colors.danger, lineHeight: 18 },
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
