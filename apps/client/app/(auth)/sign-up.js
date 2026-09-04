import { useState } from 'react';
import {
  View,
  Text,
  Image,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius, looksLikePhoneNumber, toE164Ng } from '@nodelink/shared';
import LogoMark from '../../components/LogoMark';
import Field from '../../components/Field';
import Button from '../../components/Button';
import { sendOtp } from '../../lib/otpAuth';
import { skipOtp, consoleLogin } from '../../lib/devAuth';

const STEPS = [
  { tint: colors.green, title: 'Pick up at a node', body: 'Drop the parcel where a rider is already online.' },
  { tint: colors.blue, title: 'Track live', body: 'Status moves from created to delivered on this phone.' },
  { tint: colors.orange, title: 'Price before you send', body: 'Confirm the fare. The app never invents it.' },
];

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
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <LogoMark />

          <View style={styles.hero}>
            <View style={styles.heroCopy}>
              <Text style={styles.kicker}>NODE TO NODE</Text>
              <Text style={styles.title}>Send a package</Text>
              <Text style={styles.sub}>
                Riders at service nodes. You drop off, they move it, you watch the receipt.
              </Text>
            </View>
            <Image
              source={require('../../assets/rider.png')}
              style={styles.heroArt}
              resizeMode="contain"
            />
          </View>

          {STEPS.map((step) => (
            <View key={step.title} style={styles.step}>
              <View style={[styles.dot, { backgroundColor: step.tint }]} />
              <View style={styles.flex}>
                <Text style={styles.stepTitle}>{step.title}</Text>
                <Text style={styles.stepBody}>{step.body}</Text>
              </View>
            </View>
          ))}

          <View style={styles.form}>
            <Text style={styles.formLabel}>Sign in to send</Text>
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
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  flex: { flex: 1 },
  scroll: { padding: 24, paddingBottom: 36 },
  hero: {
    marginTop: 20,
    marginBottom: 8,
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  heroCopy: { flex: 1 },
  kicker: {
    color: colors.green,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
  },
  title: {
    color: colors.charcoal,
    fontSize: 26,
    fontWeight: '700',
    marginTop: 6,
  },
  sub: { color: colors.muted, fontSize: 14, lineHeight: 20, marginTop: 8 },
  heroArt: { width: 88, height: 88 },
  step: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    backgroundColor: colors.white,
    borderRadius: radius.md,
    padding: 14,
    marginTop: 10,
  },
  dot: { width: 10, height: 10, borderRadius: 5, marginTop: 5 },
  stepTitle: { color: colors.charcoal, fontWeight: '700', fontSize: 15 },
  stepBody: { color: colors.muted, marginTop: 2, fontSize: 13, lineHeight: 18 },
  form: {
    marginTop: 18,
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: 16,
  },
  formLabel: {
    color: colors.charcoal,
    fontWeight: '700',
    fontSize: 16,
    marginBottom: 12,
  },
  hint: { color: colors.blue, marginBottom: 16, fontSize: 13 },
  error: { color: colors.orange, marginBottom: 12, fontSize: 14 },
  devRow: { marginTop: 12, gap: 8 },
  devLabel: { color: colors.muted, fontSize: 11, textAlign: 'center', marginBottom: 4 },
});
