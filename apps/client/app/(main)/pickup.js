import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useRouter, Stack } from 'expo-router';
import { colors, radius } from '@nodelink/shared';

export default function PickupScreen() {
  const router = useRouter();

  return (
    <View style={styles.wrap}>
      <Stack.Screen options={{ title: 'Pickup' }} />
      <View style={styles.mapStub}>
        <Text style={styles.mapHint}>react-native-maps goes here</Text>
        <Text style={styles.mapHint}>RPC: find_service_node(lat, lng)</Text>
      </View>
      <View style={styles.sheet}>
        <Text style={styles.title}>Pickup</Text>
        <Text style={styles.meta}>Use my location or drop a pin</Text>
        <Text style={styles.riders}>Riders available — check via RPC, not raw rows</Text>
        <Pressable style={styles.cta} onPress={() => router.push('/(main)/dropoff')}>
          <Text style={styles.ctaText}>Confirm pickup</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.navy },
  mapStub: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  mapHint: { color: colors.white, opacity: 0.7, marginBottom: 8 },
  sheet: {
    backgroundColor: colors.white,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: 24,
  },
  title: { fontSize: 24, fontWeight: '700', color: colors.navy },
  meta: { color: colors.muted, marginTop: 8 },
  riders: { color: colors.teal, marginTop: 12, marginBottom: 20 },
  cta: { backgroundColor: colors.teal, borderRadius: radius.md, padding: 16, alignItems: 'center' },
  ctaText: { color: colors.white, fontWeight: '600' },
});
