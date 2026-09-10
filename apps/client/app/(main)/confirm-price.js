import { useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useRouter, Stack } from 'expo-router';
import { colors, radius } from '@nodelink/shared';
import Button from '../../components/Button';
import { useOrderDraft } from '../../lib/orderDraft';
import { supabase } from '../../lib/supabaseClient';
import { estimateDurationSeconds } from '../../lib/routeDuration';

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

    // Re-quote right before creating the order — quote_price is explicitly
    // ephemeral (rider check-ins and staff pricing changes can shift it
    // between screens), so the value shown on Dropoff isn't reused as-is.
    // See the portal's "Quote & Order RPCs" integration guide, step 7.
    const weightKg = parseFloat(draft.packageWeightKg);
    const durationSeconds = await estimateDurationSeconds(
      draft.pickupLat,
      draft.pickupLng,
      draft.dropoffLat,
      draft.dropoffLng
    );
    const { data: freshPriceKobo, error: quoteError } = await supabase.rpc('quote_price', {
      p_pickup_node_id: draft.nodeId,
      p_dropoff_lat: draft.dropoffLat,
      p_dropoff_lng: draft.dropoffLng,
      p_package_weight_kg: weightKg,
      p_duration_seconds: durationSeconds,
      p_dropoff_city: draft.dropoffCity || null,
    });

    if (quoteError) {
      setCreating(false);
      setError(friendlyError(quoteError));
      return;
    }

    // clients.phone (not auth.users.phone — format isn't guaranteed there,
    // see lib/otpAuth.js) — sent every time per the integration guide
    // ("safe to always send"), not just on a customer's first order.
    const { data: authData } = await supabase.auth.getUser();
    const userId = authData?.user?.id;
    let customerPhone = null;
    if (userId) {
      const { data: client } = await supabase.from('clients').select('phone').eq('id', userId).single();
      customerPhone = client?.phone ?? null;
    }

    const { data, error: rpcError } = await supabase.rpc('create_order', {
      p_pickup_node_id: draft.nodeId,
      p_pickup_label: draft.nodeName || draft.pickupLabel,
      p_pickup_lat: draft.pickupLat,
      p_pickup_lng: draft.pickupLng,
      p_dropoff_label: draft.dropoffAddress,
      p_dropoff_lat: draft.dropoffLat,
      p_dropoff_lng: draft.dropoffLng,
      p_receiver_phone: draft.receiverPhone,
      p_price_kobo: freshPriceKobo,
      p_package_weight_kg: weightKg,
      p_package_type: draft.packageType,
      p_package_description: draft.packageDescription || null,
      p_package_photo_url: null, // no upload UI/storage path yet
      p_customer_phone: customerPhone,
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
    //
    // match_rider_to_order is PORTAL-owned as of portal migration 0027
    // (see DEVELOPMENT.md → "Rider matching"). New semantics: it no longer
    // raises on "no rider available" — it just returns the order unchanged
    // — and it no longer checks the matched rider out (they stay on-site,
    // able to reject from the rider app). The matchError branch below now
    // only fires on a real failure (network / RLS), not on an empty node.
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
      params: { orderId: order.id },
    });
    reset();
  }

  return (
    <View style={styles.wrap}>
      <Stack.Screen options={{ title: 'Confirm' }} />
      <View style={styles.card}>
        <Row k="Pickup" v={draft.nodeName || draft.pickupLabel || '—'} />
        <Row k="Dropoff" v={draft.dropoffAddress || '—'} />
        <Row k="Package" v={draft.packageType || '—'} />
        <Row k="Weight" v={draft.packageWeightKg ? `${draft.packageWeightKg} kg` : '—'} />
        <Row k="Receiver" v={draft.receiverPhone || '—'} />
      </View>
      <Text style={styles.price}>{naira(draft.quoteKobo)}</Text>
      <Text style={styles.note}>
        Price is re-checked when you confirm, in case it's changed. A rider will be matched
        automatically if one's currently checked in at the pickup node.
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
  if (/pickup node is not a valid active|pickup node not found or has no coordinates/i.test(msg)) {
    return 'That pickup point is no longer valid. Go back and pick again.';
  }
  if (/price must be greater than zero/i.test(msg)) {
    return 'Something went wrong with the price estimate. Go back to Dropoff and try again.';
  }
  if (/package_weight_kg must be greater than zero/i.test(msg)) {
    return 'Enter a valid package weight. Go back to Dropoff and try again.';
  }
  if (/duration_seconds must be zero or greater/i.test(msg)) {
    return 'Could not get a price. Try again.';
  }
  if (/package_type must be wet/i.test(msg)) {
    // portal error text is "package_type must be wet, dry or fragile"
    return 'Choose a package type. Go back to Dropoff and try again.';
  }
  if (/pricing_config is not set up/i.test(msg)) {
    return 'Pricing isn’t configured yet. Try again shortly.';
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
  wrap: { flex: 1, backgroundColor: colors.canvas, padding: 24 },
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
