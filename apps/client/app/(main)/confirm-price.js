import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useRouter, Stack } from 'expo-router';
import { colors, radius } from '@nodelink/shared';

export default function ConfirmPriceScreen() {
  const router = useRouter();

  function onConfirm() {
    // TODO: supabase.rpc('create_order', { ... })
    router.replace('/(main)/track-order');
  }

  return (
    <View style={styles.wrap}>
      <Stack.Screen options={{ title: 'Confirm order' }} />
      <Text style={styles.row}>Pickup · service node from RPC</Text>
      <Text style={styles.row}>Dropoff · address from previous screen</Text>
      <Text style={styles.price}>₦ —</Text>
      <Text style={styles.note}>Price is calculated in Postgres. Do not trust a client figure.</Text>
      <Pressable style={styles.cta} onPress={onConfirm}>
        <Text style={styles.ctaText}>Confirm and create order</Text>
      </Pressable>
      <Pressable style={styles.ghost} onPress={() => router.back()}>
        <Text style={styles.ghostText}>Cancel</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.surface, padding: 24 },
  row: { color: colors.navy, fontSize: 16, marginBottom: 8 },
  price: { color: colors.navy, fontSize: 40, fontWeight: '700', marginVertical: 24 },
  note: { color: colors.muted, marginBottom: 24 },
  cta: { backgroundColor: colors.amber, borderRadius: radius.md, padding: 16, alignItems: 'center' },
  ctaText: { color: colors.navy, fontWeight: '700' },
  ghost: { padding: 16, alignItems: 'center' },
  ghostText: { color: colors.navy },
});
