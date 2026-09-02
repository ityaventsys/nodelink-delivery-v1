import { useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useRouter, Stack } from 'expo-router';
import { colors, radius } from '@nodelink/shared';
import Button from '../../components/Button';
import { useOrderDraft } from '../../lib/orderDraft';
import { supabase } from '../../lib/supabaseClient';

function naira(kobo) {
  if (kobo == null) return '₦ —';
  return '₦' + Math.round(kobo / 100).toLocaleString('en-NG');
}

export default function ConfirmPriceScreen() {
  const router = useRouter();
  const { draft, reset } = useOrderDraft();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState(null);

  async function handleConfirm() {
    setCreating(true);
    setError(null);

    const { data, error: rpcError } = await supabase.rpc('create_order', {
      p_pickup_node_id: draft.nodeId,
      p_pickup_lat: draft.pickupLat,
      p_pickup_lng: draft.pickupLng,
      p_pickup_label: draft.nodeName || draft.pickupLabel,
      p_dropoff_lat: null,
      p_dropoff_lng: null,
      p_dropoff_label: draft.dropoffAddress,
      p_receiver_phone: draft.receiverPhone,
    });

    setCreating(false);

    if (rpcError) {
      setError(friendlyError(rpcError));
      return;
    }

    const order = data?.[0];
    if (!order) {
      setError('Something went wrong creating the order. Try again.');
      return;
    }

    router.replace({
      pathname: '/(main)/track-order',
      params: { orderId: order.id, status: order.status },
    });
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
        Shown figure is a stub. Live price comes from create_order on the server and cannot be
        edited here.
      </Text>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Button
        label="Confirm and create order"
        variant="accent"
        loading={creating}
        onPress={handleConfirm}
      />
      <View style={{ height: 12 }} />
      <Button label="Cancel" variant="ghost" disabled={creating} onPress={() => router.back()} />
    </View>
  );
}

function friendlyError(error) {
  const msg = error?.message ?? '';
  if (/no riders online/i.test(msg)) {
    return 'No riders are online at this node right now. Try again shortly.';
  }
  if (/pickup node/i.test(msg)) {
    return 'That pickup point is no longer valid. Go back and pick again.';
  }
  if (/not authenticated/i.test(msg)) {
    return 'Your session expired. Sign in again.';
  }
  return msg || 'Could not create the order. Try again.';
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
  wrap: { flex: 1, backgroundColor: colors.white, padding: 24 },
  card: {
    backgroundColor: colors.lightGray,
    borderRadius: radius.lg,
    padding: 16,
    marginBottom: 24,
  },
  row: { paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border },
  k: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  v: { color: colors.charcoal, fontSize: 16, marginTop: 4 },
  price: { color: colors.charcoal, fontSize: 40, fontWeight: '700' },
  note: { color: colors.muted, marginTop: 8, marginBottom: 16, lineHeight: 20 },
  error: { color: colors.orange, marginBottom: 12, fontSize: 14 },
});
