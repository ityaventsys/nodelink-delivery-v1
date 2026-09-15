import { useEffect, useState } from 'react';
import { View, Text, StyleSheet, KeyboardAvoidingView, Platform } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from '@nodelink/shared';
import Field from '../../components/Field';
import Button from '../../components/Button';
import { sendOtp, verifyOtp } from '../../lib/otpAuth';
import { resolvePostAuthRoute } from '../../lib/policyGate';

const RESEND_COOLDOWN_SECONDS = 30;

export default function VerifyOtpScreen() {
  const { phone } = useLocalSearchParams();
  const router = useRouter();
  const [code, setCode] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState(null);
  const [cooldown, setCooldown] = useState(RESEND_COOLDOWN_SECONDS);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = setInterval(() => setCooldown((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(id);
  }, [cooldown]);

  async function handleVerify() {
    if (code.length < 6 || verifying) return;
    setVerifying(true);
    setError(null);
    const { error: verifyError } = await verifyOtp(phone, code);
    setVerifying(false);
    if (verifyError) {
      setError(verifyError);
      return;
    }
    router.replace(await resolvePostAuthRoute());
  }

  async function handleResend() {
    if (cooldown > 0 || resending) return;
    setResending(true);
    setError(null);
    const { error: resendError } = await sendOtp(phone);
    setResending(false);
    if (resendError) {
      setError(resendError);
      return;
    }
    setCode('');
    setCooldown(RESEND_COOLDOWN_SECONDS);
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View>
          <Text style={styles.kicker}>Verification</Text>
          <Text style={styles.title}>Enter the code</Text>
          <Text style={styles.sub}>Sent to {phone}</Text>
          <Field
            placeholder="••••••"
            keyboardType="number-pad"
            maxLength={6}
            value={code}
            onChangeText={(v) => {
              setCode(v);
              if (error) setError(null);
            }}
            editable={!verifying}
          />
          {error ? <Text style={styles.error}>{error}</Text> : null}
        </View>
        <View>
          <Button
            label="Verify"
            disabled={code.length < 6}
            loading={verifying}
            onPress={handleVerify}
          />
          <Button
            label={cooldown > 0 ? `Resend code in 0:${String(cooldown).padStart(2, '0')}` : 'Resend code'}
            variant="ghost"
            disabled={cooldown > 0}
            loading={resending}
            onPress={handleResend}
          />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  flex: { flex: 1, padding: 24, justifyContent: 'space-between' },
  kicker: { color: colors.green, fontWeight: '700', letterSpacing: 0.6, marginBottom: 8 },
  title: { color: colors.charcoal, fontSize: 32, fontWeight: '700' },
  sub: { color: colors.muted, fontSize: 16, marginTop: 8, marginBottom: 28 },
  error: { color: colors.orange, marginTop: 12, fontSize: 14 },
});
