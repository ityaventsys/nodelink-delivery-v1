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
import Field from '../../components/Field';
import Button from '../../components/Button';
import { sendOtp } from '../../lib/otpAuth';

export default function SignUpScreen() {
  const router = useRouter();
  const [phone, setPhone] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);
  const e164 = toE164Ng(phone);
  const validPhone = looksLikePhoneNumber(e164);

  // No privacy/policy checkbox here anymore — app/(auth)/policy.js's
  // full-read gate (between OTP verification and Home) covers policy
  // acceptance now, so this screen doesn't need its own separate consent
  // step before sending the OTP.
  async function handleSendOtp() {
    if (!validPhone || sending) return;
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

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          style={styles.flex}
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
          </View>
        </ScrollView>

        <View style={styles.footer}>
          <Text style={styles.footerText}>Product by NodeLink Global Service</Text>
        </View>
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
  footer: { paddingVertical: 16, paddingHorizontal: 24 },
  footerText: { color: colors.muted, fontSize: 12, textAlign: 'center' },
});
