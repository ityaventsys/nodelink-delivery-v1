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
import { toNgPhone, toE164Ng, looksLikePhoneNumber } from '@nodelink/shared';
import { colors, spacing, radius } from '../../lib/theme';
import { Button } from '../../components/Button';
import { BrandText } from '../../components/BrandText';
import { Field } from '../../components/Field';
import { supabase } from '../../lib/supabaseClient';

export default function ForgotPin() {
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const valid = typeof looksLikePhoneNumber === 'function' ? looksLikePhoneNumber(phone) : (phone?.length >= 10);

  const handleRequestOtp = async () => {
    if (!valid || loading) return;
    setLoading(true);
    setError('');

    try {
  const e164Phone = toE164Ng(phone);
  const valid = looksLikePhoneNumber(e164Phone);
  const canonicalPhone = toNgPhone(phone);

      // 1. Primary path: Use rider-auth Edge Function (runs with service-role, handles all Nigerian phone normalization)
      try {
        const { data: edgeData, error: edgeErr } = await supabase.functions.invoke('rider-auth', {
          body: {
            action: 'forgot_pin',
            phone,
          },
        });

        if (!edgeErr && edgeData?.ok && edgeData?.account_id) {
          router.push({
            pathname: '/(auth)/reset-pin-otp',
            params: {
              accountId: edgeData.account_id,
              phone: edgeData.phone || canonicalPhone,
              codeHint: __DEV__ ? edgeData.dev_code || '' : '',
            },
          });
          return;
        }

        if (edgeData?.error) {
          setError(edgeData.error);
          return;
        }
      } catch (_) {
        // Fall back to direct lookup below if network failed
      }

      // 2. Direct fallback lookup if edge function is unreachable
      let accountId = null;
      const { data: started, error: startErr } = await supabase.rpc('start_web_application', {
        p_whatsapp_phone: canonicalPhone,
      });
      if (!startErr && started?.id) {
        accountId = started.id;
      }

      if (!accountId) {
        setError('No rider account found with this phone number. Please check the digits.');
        return;
      }

      const code = String(Math.floor(100000 + Math.random() * 900000));
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

      let codeHash = code;
      try {
        const msgBuffer = new TextEncoder().encode(code);
        const hashBuffer = await crypto.subtle.digest('SHA-256', msgBuffer);
        const hashArray = Array.from(new Uint8Array(hashBuffer));
        codeHash = hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
      } catch (_) {}

      await supabase.rpc('request_phone_otp', {
        p_account_id: accountId,
        p_code_hash: codeHash,
        p_expires_at: expiresAt,
      }).catch(() => {});

      router.push({
        pathname: '/(auth)/reset-pin-otp',
        params: {
          accountId,
          phone: canonicalPhone,
          codeHint: __DEV__ ? code : '',
        },
      });
    } catch (err) {
      setError(err?.message || 'Unable to request verification code. Please try again.');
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
          </View>

          {/* Header */}
          <View style={styles.header}>
            <Image
              source={require('../../assets/riderappicon.png')}
              style={styles.headerLogo}
              resizeMode="contain"
            />
            <BrandText rider style={styles.brand} />
            <Text style={styles.title}>Reset your PIN</Text>
            <Text style={styles.sub}>
              Enter your registered phone number. We'll send a 6-digit verification code to reset your PIN.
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

            {error ? (
              <View style={styles.alert}>
                <Ionicons name="alert-circle" size={18} color={colors.danger} />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            <Button
              onPress={handleRequestOtp}
              disabled={!valid || loading}
              loading={loading}
              size="lg"
              style={styles.cta}
            >
              Send verification code
            </Button>
          </View>

          {/* Footer link */}
          <View style={styles.footer}>
            <Text style={styles.footerText}>
              Remember your PIN?{' '}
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
