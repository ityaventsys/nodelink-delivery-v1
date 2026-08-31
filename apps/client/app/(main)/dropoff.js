import { useState } from 'react';
import { View, Text, TextInput, Pressable, StyleSheet } from 'react-native';
import { useRouter, Stack } from 'expo-router';
import { colors, radius, looksLikePhoneNumber } from '@nodelink/shared';

export default function DropoffScreen() {
  const router = useRouter();
  const [address, setAddress] = useState('');
  const [receiver, setReceiver] = useState('');

  const ready = address.trim().length > 3 && looksLikePhoneNumber(receiver);

  return (
    <View style={styles.wrap}>
      <Stack.Screen options={{ title: 'Dropoff' }} />
      <Text style={styles.label}>Dropoff address</Text>
      <TextInput
        style={styles.input}
        placeholder="Street, area, landmark"
        placeholderTextColor={colors.muted}
        value={address}
        onChangeText={setAddress}
      />
      <Text style={styles.label}>Receiver phone</Text>
      <TextInput
        style={styles.input}
        placeholder="+234 …"
        placeholderTextColor={colors.muted}
        keyboardType="phone-pad"
        value={receiver}
        onChangeText={setReceiver}
      />
      <Pressable
        style={[styles.cta, !ready && styles.disabled]}
        disabled={!ready}
        onPress={() => router.push('/(main)/confirm-price')}
      >
        <Text style={styles.ctaText}>See price</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.surface, padding: 24 },
  label: { color: colors.navy, fontWeight: '600', marginBottom: 8, marginTop: 16 },
  input: {
    backgroundColor: colors.white,
    borderRadius: radius.md,
    padding: 16,
    fontSize: 16,
  },
  cta: {
    marginTop: 32,
    backgroundColor: colors.teal,
    borderRadius: radius.md,
    padding: 16,
    alignItems: 'center',
  },
  disabled: { opacity: 0.4 },
  ctaText: { color: colors.white, fontWeight: '600' },
});
