import { useState } from 'react';
import { View, Text, StyleSheet, KeyboardAvoidingView, Platform } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, looksLikePhoneNumber, toE164Ng } from '@nodelink/shared';
import LogoMark from '../../components/LogoMark';
import Field from '../../components/Field';
import Button from '../../components/Button';
import { sendOtp } from '../../lib/otpAuth';
import { skipOtp, consoleLogin } from '../../lib/devAuth';

export default function SignUpScreen() {
  const router = useRouter();
  const [phone, setPhone] = useState('');
  const [sending, setSending] = useState(false);
  const [consoleLoggingIn, setConsoleLoggingIn] = useState(false);
  const [error, setError] = useState(null);
  const e164 = toE164Ng(phone);
  const valid = looksLikePhoneNumber(e164);

  async function handleSendOtp() {
    if (!valid || sending) return;
    setSending(true);
    setError(null);
    const { error: sendError } = await sendOtp(e164);
    setSending(false);
    if (sendError) {
      setError(sendError);
      return;
    }
    router.push({ pathname: '/(auth)/verify-otp', params: { phone: e164 } });
  }

  async function handleConsoleLogin() {
    setError(null);
    setConsoleLoggingIn(true);
    const { error: loginError } = await consoleLogin(router);
    setConsoleLoggingIn(false);
    if (loginError) setError(loginError);
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.top}>
          <LogoMark />
          <Text style={styles.title}>Send a package</Text>
          <Text style={styles.sub}>
            Sign in with your Nigerian phone number. We’ll text a 6-digit code.
          </Text>
        </View>
        <View style={styles.form}>
          <Field
            label="Phone number"
            placeholder="0803 000 0000"
            keyboardType="phone-pad"
            value={phone}
            onChangeText={setPhone}
            editable={!sending}
          />
          <Text style={styles.hint}>{e164 || '+234 …'}</Text>
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <Button label="Send OTP" disabled={!valid} loading={sending} onPress={handleSendOtp} />
          {__DEV__ ? (
            <View style={styles.devRow}>
              <Text style={styles.devLabel}>Dev only — remove before preview/store</Text>
              <Button label="Skip OTP (dev)" variant="ghost" onPress={() => skipOtp(router)} />
              <Button
                label="Console login (dev user)"
                variant="ghost"
                loading={consoleLoggingIn}
                onPress={handleConsoleLogin}
              />
            </View>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.lightGray },
  flex: { flex: 1, padding: 24, justifyContent: 'space-between' },
  top: { paddingTop: 24 },
  title: {
    color: colors.charcoal,
    fontSize: 32,
    fontWeight: '700',
    marginTop: 32,
  },
  sub: { color: colors.muted, fontSize: 16, lineHeight: 24, marginTop: 10 },
  form: { paddingBottom: 12 },
  hint: { color: colors.blue, marginBottom: 16, fontSize: 13 },
  error: { color: colors.orange, marginBottom: 12, fontSize: 14 },
  devRow: { marginTop: 20, gap: 8 },
  devLabel: { color: colors.muted, fontSize: 11, textAlign: 'center', marginBottom: 4 },
});
