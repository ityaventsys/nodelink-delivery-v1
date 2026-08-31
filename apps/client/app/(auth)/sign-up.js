import { useState } from 'react';
import { View, Text, TextInput, Pressable, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { colors, radius, looksLikePhoneNumber, toE164Ng } from '@nodelink/shared';

export default function SignUpScreen() {
  const router = useRouter();
  const [phone, setPhone] = useState('');

  function onSendOtp() {
    const e164 = toE164Ng(phone);
    if (!looksLikePhoneNumber(e164)) return;
    router.push({ pathname: '/(auth)/verify-otp', params: { phone: e164 } });
  }

  return (
    <View style={styles.wrap}>
      <Text style={styles.brand}>NodeLink</Text>
      <Text style={styles.title}>Send a package</Text>
      <Text style={styles.sub}>Sign in with your phone number</Text>
      <TextInput
        style={styles.input}
        placeholder="+234 803 000 0000"
        placeholderTextColor={colors.muted}
        keyboardType="phone-pad"
        value={phone}
        onChangeText={setPhone}
      />
      <Pressable style={styles.cta} onPress={onSendOtp}>
        <Text style={styles.ctaText}>Send OTP</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.surface, padding: 24, justifyContent: 'center' },
  brand: { color: colors.teal, fontSize: 16, fontWeight: '600', marginBottom: 24 },
  title: { color: colors.navy, fontSize: 32, fontWeight: '700' },
  sub: { color: colors.muted, fontSize: 16, marginTop: 8, marginBottom: 24 },
  input: {
    backgroundColor: colors.white,
    borderRadius: radius.md,
    padding: 16,
    fontSize: 18,
    marginBottom: 16,
  },
  cta: { backgroundColor: colors.teal, borderRadius: radius.md, padding: 16, alignItems: 'center' },
  ctaText: { color: colors.white, fontSize: 16, fontWeight: '600' },
});
