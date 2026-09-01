import { useState } from 'react';
import { View, Text, StyleSheet, KeyboardAvoidingView, Platform } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, looksLikePhoneNumber, toE164Ng } from '@nodelink/shared';
import LogoMark from '../../components/LogoMark';
import Field from '../../components/Field';
import Button from '../../components/Button';

export default function SignUpScreen() {
  const router = useRouter();
  const [phone, setPhone] = useState('');
  const e164 = toE164Ng(phone);
  const valid = looksLikePhoneNumber(e164);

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
          />
          <Text style={styles.hint}>{e164 || '+234 …'}</Text>
          <Button
            label="Send OTP"
            disabled={!valid}
            onPress={() => router.push({ pathname: '/(auth)/verify-otp', params: { phone: e164 } })}
          />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.white },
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
});
