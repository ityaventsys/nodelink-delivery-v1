import { View, Text, StyleSheet } from 'react-native';
import { useRouter, Stack } from 'expo-router';
import { colors, radius } from '@nodelink/shared';
import Button from '../../components/Button';
import { useOrderDraft } from '../../lib/orderDraft';

function naira(kobo) {
  if (kobo == null) return '₦ —';
  return '₦' + Math.round(kobo / 100).toLocaleString('en-NG');
}

// No create_order call here — orders is deliberately not built against yet
// (set aside pending a product decision on whether it's mobile-owned or a
// future portal Orders/Billing module; see DEVELOPMENT.md). This screen is
// UI-only: it shows the stub quote and moves on to Track, nothing is
// persisted anywhere.
export default function ConfirmPriceScreen() {
  const router = useRouter();
  const { draft, reset } = useOrderDraft();

  function handleConfirm() {
    router.replace('/(main)/track-order');
    reset();
  }

  return (
    <View style={styles.wrap}>
      <Stack.Screen options={{ title: 'Confirm' }} />
      <View style={styles.card}>
        <Row k="Pickup" v={draft.nodeName || draft.pickupLabel || '—'} />
        <Row k="Dropoff" v={draft.dropoffAddress || '—'} />
        <Row k="Receiver" v={draft.receiverPhone || '—'} />
      </View>
      <Text style={styles.price}>{naira(draft.quoteKobo)}</Text>
      <Text style={styles.note}>
        Distance-based estimate — not server-verified yet. See DEVELOPMENT.md → "orders" for
        status; no order is created yet either way.
      </Text>
      <Button label="Confirm and create order" variant="accent" onPress={handleConfirm} />
      <View style={{ height: 12 }} />
      <Button label="Cancel" variant="ghost" onPress={() => router.back()} />
    </View>
  );
}

function Row({ k, v }) {
  return (
    <View style={styles.row}>
      <Text style={styles.k}>{k}</Text>
      <Text style={styles.v}>{v}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.lightGray, padding: 24 },
  card: {
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: 16,
    marginBottom: 24,
  },
  row: { paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border },
  k: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  v: { color: colors.charcoal, fontSize: 16, marginTop: 4 },
  price: { color: colors.charcoal, fontSize: 40, fontWeight: '700' },
  note: { color: colors.muted, marginTop: 8, marginBottom: 16, lineHeight: 20 },
});
