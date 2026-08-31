import { useState } from 'react';
import { View, Text, TextInput, Pressable, StyleSheet } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { colors, radius } from '@nodelink/shared';

export default function VerifyOtpScreen() {
  const { phone } = useLocalSearchParams();
  const router = useRouter();
  const [code, setCode] = useState('');

  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>Enter the code</Text>
      <Text style={styles.sub}>Sent to {phone}</Text>
      <TextInput
        style={styles.input}
        placeholder="6-digit code"
        placeholderTextColor={colors.muted}
        keyboardType="number-pad"
        maxLength={6}
        value={code}
        onChangeText={setCode}
      />
      <Pressable
        style={[styles.cta, code.length < 6 && styles.ctaDisabled]}
        disabled={code.length < 6}
        onPress={() => router.replace('/(main)')}
      >
        <Text style={styles.ctaText}>Verify</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.surface, padding: 24, justifyContent: 'center' },
  title: { color: colors.navy, fontSize: 32, fontWeight: '700' },
  sub: { color: colors.muted, fontSize: 16, marginTop: 8, marginBottom: 24 },
  input: {
    backgroundColor: colors.white,
    borderRadius: radius.md,
    padding: 16,
    fontSize: 24,
    letterSpacing: 8,
    marginBottom: 16,
  },
  cta: { backgroundColor: colors.teal, borderRadius: radius.md, padding: 16, alignItems: 'center' },
  ctaDisabled: { opacity: 0.4 },
  ctaText: { color: colors.white, fontSize: 16, fontWeight: '600' },
});
