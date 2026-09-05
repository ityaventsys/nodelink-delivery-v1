import { useState } from 'react';
import {
  View,
  Text,
  Image,
  Pressable,
  Linking,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius, looksLikePhoneNumber, toE164Ng } from '@nodelink/shared';
import Field from '../../components/Field';
import Button from '../../components/Button';
import { sendOtp } from '../../lib/otpAuth';
import { skipOtp, consoleLogin } from '../../lib/devAuth';
import { useToast } from '../../lib/toast';

const PRIVACY_URL = 'https://www.nodelink.ng/privacy';

export default function SignUpScreen() {
  const router = useRouter();
  const { showToast } = useToast();
  const [phone, setPhone] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [sending, setSending] = useState(false);
  const [consoleLoggingIn, setConsoleLoggingIn] = useState(false);
  const [error, setError] = useState(null);
  const e164 = toE164Ng(phone);
  const validPhone = looksLikePhoneNumber(e164);

  async function handleSendOtp() {
    if (!validPhone || sending) return;
    if (!agreed) {
      showToast('Please agree to the Privacy Policy to continue');
      return;
    }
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
          <Image
            source={require('../../assets/logo-horizontal.png')}
            style={styles.logo}
            resizeMode="contain"
          />

          <Text style={styles.title}>Send a package</Text>
          <Text style={styles.sub}>
            Sign in with your Nigerian phone number. We'll text a 6-digit code.
          </Text>

          <View style={styles.card}>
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

            <Button label="Send OTP" disabled={!validPhone} loading={sending} onPress={handleSendOtp} />

            <Pressable style={styles.agreeRow} onPress={() => setAgreed((v) => !v)}>
              <View style={[styles.checkbox, agreed && styles.checkboxOn]}>
                {agreed ? <View style={styles.checkboxDot} /> : null}
              </View>
              <Text style={styles.agreeText}>
                I agree to the{' '}
                <Text style={styles.agreeLink} onPress={() => Linking.openURL(PRIVACY_URL)}>
                  Privacy Policy
                </Text>
              </Text>
            </Pressable>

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
  logo: { width: '100%', height: 64, marginTop: 12, marginBottom: 24 },
  title: { color: colors.charcoal, fontSize: 34, fontWeight: '700' },
  sub: { color: colors.muted, fontSize: 15, lineHeight: 21, marginTop: 10, marginBottom: 24 },
  card: {
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: 20,
  },
  hint: { color: colors.blue, marginTop: 6, marginBottom: 16, fontSize: 13 },
  error: { color: colors.orange, marginBottom: 12, fontSize: 14 },
  agreeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 16,
    gap: 10,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxOn: { backgroundColor: colors.green },
  checkboxDot: { width: 10, height: 10, borderRadius: 2, backgroundColor: colors.white },
  agreeText: { color: colors.charcoal, fontSize: 14, flexShrink: 1 },
  agreeLink: { color: colors.blue, textDecorationLine: 'underline' },
  devRow: { marginTop: 16, gap: 8 },
  devLabel: { color: colors.muted, fontSize: 11, textAlign: 'center', marginBottom: 4 },
});
