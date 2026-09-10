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
import { toE164Ng, looksLikePhoneNumber } from '@nodelink/shared';
import { colors, spacing, typography, icons, radius } from '../../lib/theme';
import { Button } from '../../components/Button';
import { BrandText } from '../../components/BrandText';
import { Field, PinField } from '../../components/Field';
import { session } from '../../lib/session';
import { supabase } from '../../lib/supabaseClient';
import { registerForPushNotificationsAsync } from '../../lib/notifications';

export default function SignIn() {
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const valid = looksLikePhoneNumber(phone) && pin.length === 6;

  const handleSignIn = async () => {
    if (!valid || loading) return;
    setLoading(true);
    setError('');
    try {
      const normalizedPhone = toE164Ng(phone);

      // 1. Primary auth path: Attempt Edge Function rider-auth (mints authentic Supabase Auth session)
      let authSession = null;
      let riderInfo = null;

      try {
        const { data: edgeData, error: edgeError } = await supabase.functions.invoke('rider-auth', {
          body: { phone: normalizedPhone, pin },
        });
        if (!edgeError && edgeData?.ok && edgeData?.session) {
          authSession = edgeData.session;
          riderInfo = edgeData.rider;
        }
      } catch (_) {
        // Edge function pending deployment - will fall back below
      }

      // 2. Direct password fallback against auth.users if credential exists
      if (!authSession) {
        try {
          const cleanDigits = String(normalizedPhone).replace(/\D/g, '');
          const { data: pwdData } = await supabase.auth.signInWithPassword({
            phone: cleanDigits,
            password: 'NL-Rider-TempPassword-123!',
          });
          if (pwdData?.session) {
            authSession = pwdData.session;
          }
        } catch (_) {}
      }

      // 3. Verify rider profile via login_rider_with_pin if riderInfo was not returned by Edge Function
      if (!riderInfo) {
        const { data, error: signInError } = await supabase.rpc('login_rider_with_pin', {
          p_whatsapp_phone: normalizedPhone,
          p_pin: pin,
        });

        if (signInError) {
          setError(signInError.message || 'Unable to sign in.');
          return;
        }

        const payload = typeof data === 'string' ? JSON.parse(data) : data;
        if (!payload?.ok && !payload?.account_id) {
          setError('Unable to sign in. Please check your PIN and phone number.');
          return;
        }
        riderInfo = payload;
      }

      // 4. Attach Supabase Auth session to supabaseClient if minted
      if (authSession) {
        await supabase.auth.setSession(authSession).catch(() => {});
      } else if (riderInfo?.access_token) {
        await supabase.auth
          .setSession({
            access_token: riderInfo.access_token,
            refresh_token: riderInfo.refresh_token || '',
          })
          .catch(() => {});
      } else if (riderInfo?.session) {
        await supabase.auth.setSession(riderInfo.session).catch(() => {});
      }

      // 5. Persist rider profile in local secure store
      const riderId = riderInfo.rider_id || riderInfo.riderId || null;
      await session.set({
        accountId: riderInfo.account_id,
        riderId,
        phone: riderInfo.whatsapp_phone || normalizedPhone,
        name: riderInfo.first_name || 'Rider',
        approved: true,
      });

      if (riderId) {
        registerForPushNotificationsAsync(riderId).catch(() => {});
      }

      router.replace('/(main)');
    } catch (err) {
      setError(err?.message || 'Unable to sign in.');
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

          <View style={styles.header}>
            <Image
              source={require('../../assets/riderappicon.png')}
              style={styles.headerLogo}
              resizeMode="contain"
            />
            <Text style={styles.title}>Welcome back</Text>
            <Text style={styles.sub}>
              Enter your registered phone number and 6-digit PIN to access dispatch.
            </Text>
          </View>

          {/* Form */}
          <View style={styles.form}>
            <Field
              label="Phone number"
              value={phone}
              onChangeText={(t) => {
                setPhone(String(t).replace(/\D/g, '').slice(0, 11));
                setError('');
              }}
              placeholder="801 234 5678"
              keyboardType="phone-pad"
              prefix="+234"
              maxLength={11}
            />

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
                <Ionicons name={icons.alert} size={18} color={colors.danger} />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            <Button
              onPress={handleSignIn}
              disabled={!valid || loading}
              loading={loading}
              size="lg"
              style={styles.cta}
            >
              Sign in
            </Button>
          </View>

          {/* Footer pinned with generous spacing */}
          <View style={styles.footer}>
            <Text style={styles.footerText}>
              New to NodeLink service?{' '}
              <Text
                style={styles.footerLink}
                onPress={() => router.push('/(onboarding)/phone')}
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
  cta: {
    marginTop: spacing.xl,
    borderRadius: 16,
    backgroundColor: '#10B981',
  },
  alert: {
    backgroundColor: '#FEF2F2',
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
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
