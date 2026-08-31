import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useRouter, Stack } from 'expo-router';
import { colors, radius } from '@nodelink/shared';

export default function HomeScreen() {
  const router = useRouter();

  return (
    <View style={styles.wrap}>
      <Stack.Screen options={{ title: 'NodeLink', headerShown: false }} />
      <Text style={styles.hello}>Good evening</Text>
      <Pressable style={styles.primary} onPress={() => router.push('/(main)/pickup')}>
        <Text style={styles.primaryTitle}>Send a package</Text>
        <Text style={styles.primarySub}>From a service node near you</Text>
      </Pressable>
      <Pressable style={styles.secondary} onPress={() => router.push('/(main)/track-order')}>
        <Text style={styles.secondaryTitle}>Track an order</Text>
        <Text style={styles.secondarySub}>Live status over Realtime</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.surface, padding: 24, paddingTop: 64 },
  hello: { color: colors.navy, fontSize: 28, fontWeight: '700', marginBottom: 24 },
  primary: {
    backgroundColor: colors.teal,
    borderRadius: radius.lg,
    padding: 24,
    marginBottom: 16,
  },
  primaryTitle: { color: colors.white, fontSize: 22, fontWeight: '700' },
  primarySub: { color: colors.white, opacity: 0.85, marginTop: 6 },
  secondary: {
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: 24,
  },
  secondaryTitle: { color: colors.navy, fontSize: 18, fontWeight: '600' },
  secondarySub: { color: colors.muted, marginTop: 6 },
});
