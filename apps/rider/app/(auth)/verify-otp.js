import { useState } from 'react';
import { View, Text, TextInput, Pressable, StyleSheet } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { colors, radius } from '@nodelink/shared';

export default function RiderVerify() {
  const { phone } = useLocalSearchParams();
  const router = useRouter();
  const [code, setCode] = useState('');

  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>Enter the code</Text>
      <Text style={styles.sub}>{phone}</Text>
      <TextInput
        style={styles.input}
        keyboardType="number-pad"
        maxLength={6}
        value={code}
        onChangeText={setCode}
      />
      <Pressable
        style={[styles.cta, code.length < 6 && { opacity: 0.4 }]}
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
  sub: { color: colors.muted, marginVertical: 12 },
  input: {
    backgroundColor: colors.white,
    borderRadius: radius.md,
    padding: 16,
    fontSize: 24,
    marginBottom: 16,
  },
  cta: { backgroundColor: colors.navy, borderRadius: radius.md, padding: 16, alignItems: 'center' },
  ctaText: { color: colors.white, fontWeight: '600' },
});
