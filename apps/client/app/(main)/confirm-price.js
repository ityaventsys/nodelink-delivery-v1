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
      p_pickup_label: draft.nodeName || draft.pickupLabel,
      p_pickup_lat: draft.pickupLat,
      p_pickup_lng: draft.pickupLng,
      p_dropoff_label: draft.dropoffAddress,
      p_dropoff_lat: draft.dropoffLat,
      p_dropoff_lng: draft.dropoffLng,
      p_receiver_phone: draft.receiverPhone,
      p_price_kobo: draft.quoteKobo,
    });

    setCreating(false);

    if (rpcError) {
      setError(friendlyError(rpcError));
      return;
    }

    // create_order returns a single `orders` row (RETURNS orders, not a
    // SETOF/table). Unwrapping defensively anyway — PostgREST's exact
    // wrapping behavior for a composite-returning function wasn't worth
    // gambling on, same lesson as nearby_service_node's response shape.
    let order = Array.isArray(data) ? data[0] : data;

    if (!order?.id) {
      setError('Something went wrong creating the order. Try again.');
      return;
    }

    // Matching is best-effort here — if no rider is currently checked in
    // at the node, the order still exists (status stays 'created'), it
    // just isn't assigned yet. Not treated as a failure of order
    // creation itself.
    const { data: matchData, error: matchError } = await supabase.rpc('match_rider_to_order', {
      p_order_id: order.id,
    });
    if (matchError) {
      console.warn('[confirm-price] match_rider_to_order failed (non-fatal):', matchError.message);
    } else {
      const matched = Array.isArray(matchData) ? matchData[0] : matchData;
      if (matched?.id) order = matched;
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
        Distance-based estimate — this is what actually gets charged once confirmed. A rider will
        be matched automatically if one's currently checked in at the pickup node.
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
  if (/pickup node is not a valid active/i.test(msg)) {
    return 'That pickup point is no longer valid. Go back and pick again.';
  }
  if (/price must be greater than zero/i.test(msg)) {
    return 'Something went wrong with the price estimate. Go back to Dropoff and try again.';
  }
  if (/no client record exists.*no phone was provided/i.test(msg)) {
    return 'Your account needs a verified phone on file. Try signing out and back in.';
  }
  if (/no authenticated client session/i.test(msg)) {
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
  error: { color: colors.orange, marginBottom: 12, fontSize: 14 },
});
