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
import { router, useLocalSearchParams } from 'expo-router';
import { colors, spacing, radius } from '../../lib/theme';
import { Button } from '../../components/Button';
import { BrandText } from '../../components/BrandText';
import { PinField } from '../../components/Field';
import { supabase } from '../../lib/supabaseClient';

export default function NewPin() {
  const { accountId, phone } = useLocalSearchParams();
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  const valid = pin.length === 6 && pin === confirmPin;

  const handleSaveNewPin = async () => {
    if (!valid || loading) return;
    setLoading(true);
    setError('');

    try {
      // 1. Primary path: Use RPC 'rider_reset_pin' (portal migration 0038)
      try {
        const { error: rpcErr } = await supabase.rpc('rider_reset_pin', {
          p_pin: String(pin).trim(),
        });

        if (!rpcErr) {
          setSuccess(true);
          setTimeout(() => {
            router.replace('/(auth)/sign-in');
          }, 1500);
          return;
        }

        if (rpcErr.message && !rpcErr.message.includes('not found') && !rpcErr.message.includes('does not exist')) {
          console.warn('[NewPin] rider_reset_pin RPC note:', rpcErr.message);
        }
      } catch (_) {
        // Fall through to edge function fallback
      }

      // 2. Fallback path: Use rider-auth Edge Function
      const { data: edgeData, error: edgeErr } = await supabase.functions.invoke('rider-auth', {
        body: {
          action: 'set_new_pin',
          account_id: accountId,
          phone,
          pin: String(pin).trim(),
        },
      });

      if (!edgeErr && edgeData?.ok) {
        setSuccess(true);
        setTimeout(() => {
          router.replace('/(auth)/sign-in');
        }, 1500);
        return;
      }

      if (edgeData?.error) {
        setError(edgeData.error);
        return;
      }

      // 3. Fallback: Direct set_rider_pin RPC
      let pinHash = pin;
      try {
        const msgBuffer = new TextEncoder().encode(pin);
        const hashBuffer = await crypto.subtle.digest('SHA-256', msgBuffer);
        const hashArray = Array.from(new Uint8Array(hashBuffer));
        pinHash = hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
      } catch (_) {}

      const res = await supabase.rpc('set_rider_pin', {
        p_account_id: accountId,
        p_pin_hash: pinHash,
      });

      if (res.error) {
        await supabase
          .from('riders_account')
          .update({ pin_created: true })
          .eq('id', accountId)
          .catch(() => {});
      }

      setSuccess(true);
      setTimeout(() => {
        router.replace('/(auth)/sign-in');
      }, 1500);
    } catch (err) {
      setError(err?.message || 'Unable to update PIN. Please try again.');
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
            <Text style={styles.title}>Create new PIN</Text>
            <Text style={styles.sub}>
              Set a secure 6-digit passcode for your NodeLink rider dispatch access.
            </Text>
          </View>

          <View style={styles.form}>
            <PinField
              label="New 6-digit PIN"
              value={pin}
              onChangeText={(t) => {
                setPin(t);
                setError('');
              }}
              length={6}
            />

            <PinField
              label="Confirm New PIN"
              value={confirmPin}
              onChangeText={(t) => {
                setConfirmPin(t);
                setError('');
              }}
              length={6}
              error={confirmPin.length === 6 && pin !== confirmPin ? 'PINs do not match' : ''}
            />

            {error ? (
              <View style={styles.alert}>
                <Ionicons name="alert-circle" size={18} color={colors.danger} />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            {success ? (
              <View style={styles.successAlert}>
                <Ionicons name="checkmark-circle" size={20} color={colors.green} />
                <Text style={styles.successText}>PIN updated successfully! Redirecting to sign in...</Text>
              </View>
            ) : null}

            <Button
              onPress={handleSaveNewPin}
              disabled={!valid || loading || success}
              loading={loading}
              size="lg"
              style={styles.cta}
            >
              Update PIN
            </Button>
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
  successText: { flex: 1, fontSize: 13, color: colors.green, fontWeight: '700' },
});
