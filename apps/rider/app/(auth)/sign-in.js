import React, { useState, useEffect, useRef } from 'react';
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
import { toE164Ng, toNgPhone, looksLikePhoneNumber } from '@nodelink/shared';
import { colors, spacing, typography, icons, radius } from '../../lib/theme';
import { Button } from '../../components/Button';
import { BrandText } from '../../components/BrandText';
import { Field, PinField } from '../../components/Field';
import { session } from '../../lib/session';
import { supabase } from '../../lib/supabaseClient';
import { registerForPushNotificationsAsync } from '../../lib/notifications';

const RESEND_COOLDOWN_SEC = 30;

export default function SignIn() {
  // Steps: 'phone' | 'otp' | 'pin' | 'not_registered'
  const [step, setStep] = useState('phone');

  // Form State
  const [phone, setPhone] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [pin, setPin] = useState('');

  // UI state
  const [loading, setLoading] = useState(false);
  const [resendLoading, setResendLoading] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [error, setError] = useState('');
  const [infoMessage, setInfoMessage] = useState('');

  // Resolved Rider Information
  const [riderInfo, setRiderInfo] = useState(null);

  // Timer for OTP resend cooldown
  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  // Normalize Nigerian phone: user inputs 11 digits (e.g. 08114219349) -> trim leading 0 and attach 234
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
  // Button becomes active once the rider inputs their full 11 digits (or 10 digits without zero)
  const isPhoneValid =
    (digits.startsWith('0') && digits.length === 11) ||
    (digits.startsWith('234') && digits.length === 13) ||
    (!digits.startsWith('0') && digits.length === 10);

  // =========================================================================
  // STEP 1: SEND PHONE OTP (Supabase Auth signInWithOtp)
  // =========================================================================
  const handleSendOtp = async (isResend = false) => {
    if (!isPhoneValid && !isResend) return;
    if (isResend) {
      if (cooldown > 0 || resendLoading) return;
      setResendLoading(true);
    } else {
      setLoading(true);
    }
    setError('');
    setInfoMessage('');

    try {
      const targetPhone = e164Phone;
      console.log('[SignIn] Sending OTP to:', targetPhone);

      const { error: otpError } = await supabase.auth.signInWithOtp({
        phone: targetPhone,
      });

      if (otpError) {
        console.warn('[SignIn] signInWithOtp error:', otpError.message);
        setError(otpError.message || 'Unable to send SMS verification code. Please try again.');
        return;
      }

      setCooldown(RESEND_COOLDOWN_SEC);
      if (isResend) {
        setInfoMessage('A new verification code has been sent to your phone.');
      } else {
        setStep('otp');
      }
    } catch (err) {
      console.warn('[SignIn] Send OTP exception:', err?.message);
      setError(err?.message || 'Network request failed. Please check your connection.');
    } finally {
      setLoading(false);
      setResendLoading(false);
    }
  };

  // =========================================================================
  // STEP 2: VERIFY OTP (Supabase Auth verifyOtp)
  // =========================================================================
  const handleVerifyOtp = async () => {
    if (otpCode.length < 6 || loading) return;
    setLoading(true);
    setError('');
    setInfoMessage('');

    try {
      const targetPhone = e164Phone;
      console.log('[SignIn] Verifying OTP for:', targetPhone);

      const { data: authData, error: verifyError } = await supabase.auth.verifyOtp({
        phone: targetPhone,
        token: otpCode.trim(),
        type: 'sms',
      });

      if (verifyError || !authData?.session) {
        console.warn('[SignIn] verifyOtp error:', verifyError?.message);
        setError(verifyError?.message || 'Invalid or expired code. Please enter the 6 digits sent to your phone.');
        return;
      }

      console.log('[SignIn] Phone OTP verified! Active Supabase session uid:', authData.session.user?.id);

      // Verify that current_rider_id() resolves this session to an approved rider
      const { data: curRiderId, error: curRiderErr } = await supabase.rpc('current_rider_id');
      console.log('[SignIn] current_rider_id() resolved:', curRiderId, curRiderErr?.message);

      let foundRider = null;

      if (curRiderId) {
        const { data: rData, error: rErr } = await supabase
          .from('riders')
          .select('*')
          .eq('id', curRiderId)
          .maybeSingle();

        if (rErr) {
          console.warn('[SignIn] riders select by id error:', rErr.message);
        }
        foundRider = rData || { id: curRiderId, phone: canonicalPhone, surname: 'Rider' };
      }

      // Fallback query by phone variants if current_rider_id was null or not yet linked
      if (!foundRider) {
        const cleanDigits = phone.replace(/\D/g, '');
        const bareDigits = canonicalPhone.startsWith('234') && canonicalPhone.length === 13 ? canonicalPhone.slice(3) : cleanDigits;
        const localDigits = bareDigits ? `0${bareDigits}` : '';
        const searchNumbers = Array.from(
          new Set([canonicalPhone, e164Phone, cleanDigits, bareDigits, localDigits].filter(Boolean))
        );

        const { data: rList, error: rListErr } = await supabase
          .from('riders')
          .select('*')
          .in('phone', searchNumbers)
          .limit(1);

        if (rListErr) {
          console.warn('[SignIn] riders select by phone error:', rListErr.message);
        }

        if (rList && rList.length > 0) {
          foundRider = rList[0];
        }
      }

      // Link auth_user_id on riders table if authenticated session exists
      if (foundRider && authData.session?.user?.id && !foundRider.auth_user_id) {
        try {
          await supabase
            .from('riders')
            .update({ auth_user_id: authData.session.user.id })
            .eq('id', foundRider.id);
        } catch (_) {}
      }

      // If no matching riders row found in database
      if (!foundRider) {
        console.warn('[SignIn] No registered rider found for verified phone:', canonicalPhone);
        setStep('not_registered');
        return;
      }

      setRiderInfo(foundRider);

      // If rider has a PIN set, advance to PIN unlock step-up
      if (foundRider.pin_hash) {
        setStep('pin');
      } else {
        // No PIN configured yet: proceed directly into app
        await completeSignIn(foundRider);
      }
    } catch (err) {
      console.warn('[SignIn] verifyOtp exception:', err?.message);
      setError(err?.message || 'Verification failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  // =========================================================================
  // STEP 3: PIN UNLOCK STEP-UP (login_rider_with_pin)
  // =========================================================================
  const handleUnlockWithPin = async () => {
    if (pin.length < 6 || loading) return;
    setLoading(true);
    setError('');

    try {
      // Test rider database phone first, then canonical, then e164
      const riderDbPhone = riderInfo?.phone;
      const phoneAttempts = Array.from(new Set([riderDbPhone, canonicalPhone, e164Phone].filter(Boolean)));

      let pinSuccess = false;
      let lastErrMsg = '';

      for (const phoneAttempt of phoneAttempts) {
        const res = await supabase.rpc('login_rider_with_pin', {
          p_whatsapp_phone: phoneAttempt,
          p_pin: pin.trim(),
        });
        if (!res.error && (res.data?.ok || res.data?.account_id || res.data?.rider_id)) {
          pinSuccess = true;
          break;
        }
        if (res.error?.message) {
          lastErrMsg = res.error.message;
        }
      }

      if (!pinSuccess) {
        setError(lastErrMsg || 'Incorrect PIN. Please enter your 6-digit passcode.');
        return;
      }

      // PIN matches! Complete sign-in
      await completeSignIn(riderInfo);
    } catch (err) {
      console.warn('[SignIn] PIN verify exception:', err?.message);
      setError(err?.message || 'PIN verification failed.');
    } finally {
      setLoading(false);
    }
  };

  // =========================================================================
  // COMPLETE SIGN IN
  // =========================================================================
  const completeSignIn = async (rider) => {
    const resolvedRider = rider || riderInfo;
    const riderId = resolvedRider?.id || resolvedRider?.rider_id || null;
    const riderName =
      resolvedRider?.full_name ||
      [resolvedRider?.first_name, resolvedRider?.last_name || resolvedRider?.surname].filter(Boolean).join(' ') ||
      resolvedRider?.name ||
      'Rider Partner';

    await session.set({
      riderId,
      phone: resolvedRider?.phone || canonicalPhone,
      name: riderName,
      approved: true,
      acceptedPolicyVersion: null, // Forces policy agreement screen for this login session
    });

    if (riderId) {
      registerForPushNotificationsAsync(riderId).catch(() => {});
    }

    // Always require reviewing and agreeing to Rider Risk & Conduct Policy on sign-in
    router.replace('/(auth)/policy');
  };

  // =========================================================================
  // SWITCH ACCOUNT / RESET
  // =========================================================================
  const handleResetToPhone = async () => {
    await supabase.auth.signOut().catch(() => {});
    await session.clear().catch(() => {});
    setStep('phone');
    setOtpCode('');
    setPin('');
    setError('');
    setInfoMessage('');
    setRiderInfo(null);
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
            {step === 'otp' || step === 'not_registered' ? (
              <Pressable
                onPress={() => {
                  setError('');
                  setInfoMessage('');
                  setStep('phone');
                }}
                style={({ pressed }) => [styles.backBtn, pressed && styles.backBtnPressed]}
                hitSlop={12}
              >
                <Ionicons name="arrow-back" size={20} color={colors.charcoal} />
              </Pressable>
            ) : (
              <Pressable
                onPress={() => router.back()}
                style={({ pressed }) => [styles.backBtn, pressed && styles.backBtnPressed]}
                hitSlop={12}
              >
                <Ionicons name="arrow-back" size={20} color={colors.charcoal} />
              </Pressable>
            )}
          </View>

          {/* =============================================================== */}
          {/* STEP 1: PHONE NUMBER ENTRY                                       */}
          {/* =============================================================== */}
          {step === 'phone' && (
            <>
              <View style={styles.header}>
                <Image
                  source={require('../../assets/riderappicon.png')}
                  style={styles.headerLogo}
                  resizeMode="contain"
                />
                <BrandText rider style={styles.brand} />
                <Text style={styles.title}>Rider Sign in</Text>
                <Text style={styles.sub}>
                  Enter your registered Nigerian mobile number. We will send you an SMS verification code to sign in.
                </Text>
              </View>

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

                {error ? (
                  <View style={styles.alert}>
                    <Ionicons name="alert-circle" size={18} color={colors.danger} />
                    <Text style={styles.errorText}>{error}</Text>
                  </View>
                ) : null}

                <Button
                  onPress={() => handleSendOtp(false)}
                  disabled={!isPhoneValid || loading}
                  loading={loading}
                  size="lg"
                  style={styles.cta}
                >
                  Send verification code
                </Button>
              </View>

              <View style={styles.footer}>
                <Text style={styles.footerText}>
                  New to NodeLink?{' '}
                  <Text
                    style={styles.footerLink}
                    onPress={() => router.push('/(onboarding)/phone')}
                  >
                    Register as rider
                  </Text>
                </Text>
              </View>
            </>
          )}

          {/* =============================================================== */}
          {/* STEP 2: PHONE OTP VERIFICATION                                   */}
          {/* =============================================================== */}
          {step === 'otp' && (
            <>
              <View style={styles.header}>
                <View style={styles.stepBadge}>
                  <Ionicons name="shield-checkmark" size={16} color="#10B981" />
                  <Text style={styles.stepBadgeText}>SMS Verification</Text>
                </View>
                <Text style={styles.title}>Enter 6-digit code</Text>
                <Text style={styles.sub}>
                  We sent an SMS with a 6-digit verification code to{' '}
                  <Text style={{ fontWeight: '700', color: colors.charcoal }}>{e164Phone}</Text>.
                </Text>
              </View>

              <View style={styles.form}>
                <PinField
                  label="Verification Code"
                  value={otpCode}
                  onChangeText={(t) => {
                    setOtpCode(t);
                    setError('');
                  }}
                  length={6}
                  mask={false}
                />

                {infoMessage ? <Text style={styles.infoText}>{infoMessage}</Text> : null}

                {error ? (
                  <View style={styles.alert}>
                    <Ionicons name="alert-circle" size={18} color={colors.danger} />
                    <Text style={styles.errorText}>{error}</Text>
                  </View>
                ) : null}

                <Button
                  onPress={handleVerifyOtp}
                  disabled={otpCode.length < 6 || loading}
                  loading={loading}
                  size="lg"
                  style={styles.cta}
                >
                  Verify code
                </Button>

                <View style={styles.resendContainer}>
                  <Text style={styles.resendLabel}>Didn't receive the SMS?</Text>
                  <Pressable
                    onPress={() => handleSendOtp(true)}
                    disabled={cooldown > 0 || resendLoading}
                    hitSlop={8}
                  >
                    <Text
                      style={[
                        styles.resendButtonText,
                        (cooldown > 0 || resendLoading) && styles.resendDisabled,
                      ]}
                    >
                      {cooldown > 0 ? `Resend code in ${cooldown}s` : 'Resend code'}
                    </Text>
                  </Pressable>
                </View>
              </View>
            </>
          )}

          {/* =============================================================== */}
          {/* STEP 3: PIN UNLOCK STEP-UP                                       */}
          {/* =============================================================== */}
          {step === 'pin' && (
            <>
              <View style={styles.header}>
                <View style={styles.stepBadge}>
                  <Ionicons name="lock-closed" size={16} color="#10B981" />
                  <Text style={styles.stepBadgeText}>Security Step-up</Text>
                </View>
                <Text style={styles.title}>
                  Welcome back, {riderInfo?.first_name || 'Rider'}
                </Text>
                <Text style={styles.sub}>
                  Enter your 6-digit security PIN to unlock dispatch and access jobs.
                </Text>
              </View>

              <View style={styles.form}>
                <PinField
                  label="Passcode PIN"
                  value={pin}
                  onChangeText={(t) => {
                    setPin(t);
                    setError('');
                  }}
                  length={6}
                />

                {error ? (
                  <View style={styles.alert}>
                    <Ionicons name="alert-circle" size={18} color={colors.danger} />
                    <Text style={styles.errorText}>{error}</Text>
                  </View>
                ) : null}

                <Button
                  onPress={handleUnlockWithPin}
                  disabled={pin.length < 6 || loading}
                  loading={loading}
                  size="lg"
                  style={styles.cta}
                >
                  Unlock Dispatch
                </Button>

                <Pressable
                  onPress={handleResetToPhone}
                  style={styles.switchAccountBtn}
                  hitSlop={8}
                >
                  <Text style={styles.switchAccountText}>
                    Sign in with a different phone number
                  </Text>
                </Pressable>
              </View>
            </>
          )}

          {/* =============================================================== */}
          {/* STEP 4: NOT REGISTERED STATE                                     */}
          {/* =============================================================== */}
          {step === 'not_registered' && (
            <View style={styles.notRegisteredWrap}>
              <View style={styles.notRegisteredIcon}>
                <Ionicons name="person-remove-outline" size={42} color="#F59E0B" />
              </View>
              <Text style={styles.notRegisteredTitle}>Not Registered as Rider</Text>
              <Text style={styles.notRegisteredBody}>
                Your phone number (<Text style={{ fontWeight: '700' }}>{e164Phone}</Text>) was verified, but there is no active rider account linked to it.
              </Text>
              <Text style={styles.notRegisteredSub}>
                If you have submitted an application, your account may be pending staff review. If you are new, you can apply right now.
              </Text>

              <Button
                onPress={() => router.push('/(onboarding)/phone')}
                size="lg"
                style={[styles.cta, { backgroundColor: '#10B981' }]}
              >
                Apply to become a rider
              </Button>

              <Button
                variant="ghost"
                onPress={handleResetToPhone}
                size="lg"
                style={{ marginTop: spacing.sm }}
              >
                Try different phone number
              </Button>
            </View>
          )}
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
  stepBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(16, 185, 129, 0.1)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    marginBottom: spacing.sm,
  },
  stepBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#10B981',
  },
  title: {
    fontSize: 28,
    fontWeight: '800',
    color: '#0F172A',
    marginTop: spacing.xs,
    letterSpacing: -0.5,
  },
  sub: {
    fontSize: 14,
    color: '#64748B',
    marginTop: 8,
    lineHeight: 21,
  },
  form: {
    width: '100%',
    marginTop: spacing.sm,
  },
  phoneHint: {
    fontSize: 12,
    color: '#059669',
    marginTop: 4,
    fontWeight: '600',
  },
  infoText: {
    fontSize: 13,
    color: '#059669',
    marginTop: spacing.sm,
    fontWeight: '600',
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
  resendContainer: {
    alignItems: 'center',
    marginTop: spacing.xl,
    gap: 6,
  },
  resendLabel: {
    fontSize: 13,
    color: '#64748B',
  },
  resendButtonText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#10B981',
  },
  resendDisabled: {
    color: '#94A3B8',
  },
  switchAccountBtn: {
    alignSelf: 'center',
    marginTop: spacing.xl,
    paddingVertical: spacing.xs,
  },
  switchAccountText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748B',
    textDecorationLine: 'underline',
  },
  notRegisteredWrap: {
    alignItems: 'center',
    paddingVertical: spacing.xl,
  },
  notRegisteredIcon: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.lg,
  },
  notRegisteredTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: '#0F172A',
    marginBottom: spacing.sm,
    textAlign: 'center',
  },
  notRegisteredBody: {
    fontSize: 14,
    color: '#475569',
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: spacing.sm,
  },
  notRegisteredSub: {
    fontSize: 13,
    color: '#94A3B8',
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: spacing.xl,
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
