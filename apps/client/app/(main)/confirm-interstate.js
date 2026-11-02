import { useState } from 'react';
import { View, Text, Pressable, StyleSheet, ScrollView, Linking, Alert } from 'react-native';
import { useRouter, Stack } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius } from '../../lib/theme';
import Button from '../../components/Button';
import DiscountCard from '../../components/DiscountCard';
import { applyOrderDiscounts } from '../../lib/rewards';
import { cancelOrder } from '../../lib/orderCancel';
import { useOrderDraft, dropoffLabel } from '../../lib/orderDraft';
import { supabase } from '../../lib/supabaseClient';
import {
  destinationHostText,
  dimsArgs,
  dropByAt,
  fetchInterstateQuote,
  firstMileDriveArgs,
  formatLagosDayTime,
  friendlyInterstateError,
} from '../../lib/interstate';
import { LIABILITY_CAP_FLOOR_NAIRA, LIABILITY_CAP_FEE_MULTIPLIER, formatNaira } from '../../lib/packageValue';
import { BookingPhotoError, bookingPhotoErrorText, uploadBookingPhoto } from '../../lib/bookingPhoto';

function naira(kobo) {
  if (kobo == null) return '₦ —';
  return '₦' + Math.round(kobo / 100).toLocaleString('en-NG');
}

// Same promise as confirm-price.js, without the rider/OTP wording — an
// interstate order goes host → carrier → host.
const POLICY_CHECKBOX_TEXT =
  'I confirm this parcel is lawful, sealed, and within NodeLink rules. I will not send cash, ' +
  'weapons, drugs, or stolen goods. I understand payout without optional cover is capped at ' +
  `${formatNaira(LIABILITY_CAP_FLOOR_NAIRA)} or ${LIABILITY_CAP_FEE_MULTIPLIER}× the delivery ` +
  'fee, whichever is higher.';

/**
 * Review & confirm for interstate Standard (portal 0158) — Dropoff quoted it
 * with quote_standard_interstate() into draft.interstateQuote. There's no
 * rider, extra, matching mode or card payment here: the customer pays the
 * host (cash or transfer) at hand-over, or the host's driver with first mile.
 */
export default function ConfirmInterstateScreen() {
  const router = useRouter();
  const { draft, patch, reset } = useOrderDraft();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState(null);
  const [policyChecked, setPolicyChecked] = useState(false);
  const quote = draft.interstateQuote;
  const dims = dimsArgs(draft);
  // Portal 0159: code / coupon accepted by the preview, applied after booking.
  const [discount, setDiscount] = useState({ code: null, couponId: null, preview: null });
  const youPayKobo =
    discount.preview && quote && discount.preview.amount_kobo < quote.price_kobo ? discount.preview.amount_kobo : null;

  async function handleConfirm() {
    if (!policyChecked || !quote) return;
    setCreating(true);
    setError(null);

    // Departures and rates move — re-quote and let the customer see a change
    // rather than charging a price they haven't seen. create_interstate_order
    // refuses a p_price_kobo that isn't the quote anyway.
    // The same Google drive goes to create_interstate_order, which re-checks
    // the first-mile price from it (portal 0164).
    const { quote: fresh, drive, error: quoteError } = await fetchInterstateQuote(draft);
    if (quoteError) {
      setCreating(false);
      setError(friendlyInterstateError(quoteError));
      return;
    }
    if (
      fresh.price_kobo !== quote.price_kobo ||
      fresh.next_departure_at !== quote.next_departure_at ||
      fresh.origin_host_name !== quote.origin_host_name
    ) {
      patch({ quoteKobo: fresh.price_kobo, interstateQuote: fresh });
      setCreating(false);
      setError(
        fresh.price_kobo !== quote.price_kobo
          ? `The price is now ${naira(fresh.price_kobo)}. Check the new total and confirm again.`
          : fresh.next_departure_at !== quote.next_departure_at
            ? 'The next departure has changed. Check the new times and confirm again.'
            : 'The sending host has changed. Check the details and confirm again.'
      );
      return;
    }

    const { data: authData } = await supabase.auth.getUser();
    const userId = authData?.user?.id;
    let customerPhone = null;
    if (userId) {
      const { data: client } = await supabase.from('clients').select('phone').eq('id', userId).single();
      customerPhone = client?.phone ?? null;
    }

    // Optional item photo for the host (portal 0177), uploaded just before booking.
    let bookingPhotoPath = null;
    if (draft.bookingPhotoUri) {
      try {
        const uploaded = await uploadBookingPhoto(draft);
        bookingPhotoPath = uploaded.path;
        patch({ bookingPhotoPath: uploaded.path, bookingPhotoUploadedAt: uploaded.uploadedAt });
      } catch (err) {
        setCreating(false);
        setError(err instanceof BookingPhotoError ? err.message : 'Could not upload the photo. Try again.');
        return;
      }
    }

    const { data, error: rpcError } = await supabase.rpc('create_interstate_order', {
      p_pickup_node_id: draft.nodeId,
      p_dropoff_label: dropoffLabel(draft),
      p_dropoff_lat: draft.dropoffLat,
      p_dropoff_lng: draft.dropoffLng,
      p_receiver_phone: draft.receiverPhone,
      p_price_kobo: fresh.price_kobo,
      p_package_weight_kg: parseFloat(draft.packageWeightKg),
      p_package_type: draft.packageType,
      ...dims,
      p_first_mile: !!draft.firstMile,
      ...firstMileDriveArgs(drive),
      // Portal 0177: the customer gives no size; the host measures on arrival.
      p_dims_source: 'none',
      // Where the host's driver collects — only with first mile (same state).
      p_pickup_label: draft.firstMile ? draft.pickupLabel || null : null,
      p_pickup_lat: draft.firstMile ? draft.pickupLat : null,
      p_pickup_lng: draft.firstMile ? draft.pickupLng : null,
      p_package_description: draft.packageDescription || null,
      p_package_photo_url: bookingPhotoPath,
      p_customer_phone: customerPhone,
      p_sender_name: draft.senderName || null,
      p_sender_phone: draft.senderName ? draft.senderPhone || null : null,
      p_dropoff_zone: draft.dropoffZone || null,
    });

    // `creating` stays on until the screen leaves (see confirm-price.js).
    if (rpcError) {
      setCreating(false);
      if (rpcError.hint === 'photo_invalid') patch({ bookingPhotoPath: null, bookingPhotoUploadedAt: null });
      setError(bookingPhotoErrorText(rpcError) || friendlyInterstateError(rpcError));
      return;
    }
    const order = Array.isArray(data) ? data[0] : data;
    const orderId = order?.id ?? (typeof order === 'string' ? order : null);
    if (!orderId) {
      setCreating(false);
      setError('Something went wrong creating the order. Try again.');
      return;
    }

    // Always, before anything else touches the order (portal 0159).
    const applied = await applyOrderDiscounts(orderId, { code: discount.code, couponId: discount.couponId });
    if (!applied.order && (discount.code || discount.couponId)) {
      const keep = await new Promise((resolve) => {
        Alert.alert(
          'Discount not added',
          `${applied.error} Your order is placed at the full price, ${naira(fresh.price_kobo)}.`,
          [
            { text: 'Cancel order', style: 'destructive', onPress: () => resolve(false) },
            { text: 'Keep order', onPress: () => resolve(true) },
          ],
          { cancelable: false }
        );
      });
      if (!keep) {
        const cancelled = await cancelOrder(orderId, 'Discount could not be applied');
        if (cancelled.ok) {
          setCreating(false);
          setError('Order cancelled. Nothing was charged.');
          return;
        }
      }
    }

    router.replace({ pathname: '/(main)/track-order', params: { orderId } });
    reset();
  }

  if (!quote) {
    return (
      <View style={[styles.wrap, styles.scroll]}>
        <Stack.Screen options={{ title: 'Review & Confirm' }} />
        <Text style={styles.error}>Missing the price for this route. Go back to Dropoff and try again.</Text>
        <View style={{ height: 12 }} />
        <Button label="Back to Dropoff" variant="ghost" onPress={() => router.back()} />
      </View>
    );
  }

  const parts = [
    ['Collection from you', quote.first_mile_kobo],
    ['Handling at the host', quote.origin_handling_kobo],
    [`Carrier, ${quote.origin_state || 'origin'} → ${quote.dropoff_state || 'destination'}`, quote.line_haul_kobo],
    ['Delivery at the destination', quote.destination_fee_kobo],
  ].filter(([, kobo]) => Number(kobo) > 0);

  return (
    <View style={styles.wrap}>
      <Stack.Screen options={{ title: 'Review & Confirm' }} />
      <ScrollView style={styles.sheet} contentContainerStyle={styles.scroll}>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>
            {`INTERSTATE · ${(quote.origin_state || '').toUpperCase()} → ${(quote.dropoff_state || '').toUpperCase()}`}
          </Text>

          <View style={styles.routeItem}>
            <View style={styles.pickupDot} />
            <View style={{ flex: 1 }}>
              <Text style={styles.routeLabel}>{draft.firstMile ? 'HOST COLLECTS FROM' : 'YOU DROP IT AT'}</Text>
              <Text style={styles.routeAddress} numberOfLines={2}>
                {draft.firstMile
                  ? draft.pickupLabel || draft.nodeName || '—'
                  : quote.origin_host_name || '—'}
              </Text>
              {!draft.firstMile && quote.origin_host_address ? (
                <Text style={styles.contactMeta}>{quote.origin_host_address}</Text>
              ) : null}
            </View>
          </View>

          <View style={styles.routeConnector} />

          <View style={styles.routeItem}>
            <View style={styles.dropoffDot} />
            <View style={{ flex: 1 }}>
              <Text style={styles.routeLabel}>DROPOFF</Text>
              <Text style={styles.routeAddress} numberOfLines={2}>
                {dropoffLabel(draft) || '—'}
              </Text>
              <Text style={styles.contactMeta}>Receiver: {draft.receiverPhone || '—'}</Text>
            </View>
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>TIMES</Text>
          {draft.firstMile && quote.first_mile_due_at ? (
            <Row icon="alarm-outline" label="Collected by" value={formatLagosDayTime(quote.first_mile_due_at)} strong />
          ) : null}
          {!draft.firstMile && quote.next_departure_at ? (
            <Row icon="alarm-outline" label="Drop it off by" value={formatLagosDayTime(dropByAt(quote))} strong />
          ) : null}
          {!quote.next_departure_at ? (
            <Row icon="call-outline" label="Bus time" value={`${quote.origin_host_name || 'The host'} will call you`} />
          ) : null}
          {/* Expected, not promised: nobody scans the parcel onto the bus yet (portal 0159 note §3). */}
          {quote.next_departure_at ? (
            <>
              <Row icon="bus-outline" label="Expected to leave" value={formatLagosDayTime(quote.next_departure_at)} />
              <Row icon="flag-outline" label="Expected to arrive" value={formatLagosDayTime(quote.expected_arrival_at)} />
            </>
          ) : null}
          {quote.carrier_name ? <Row icon="business-outline" label="Carrier" value={quote.carrier_name} /> : null}
          {destinationHostText(quote) ? (
            <Row icon="home-outline" label="Delivered by" value={destinationHostText(quote)} />
          ) : null}
        </View>

        {!draft.firstMile ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>ORIGIN HOST</Text>
            <Text style={styles.v}>{quote.origin_host_name || '—'}</Text>
            {quote.origin_host_address ? <Text style={styles.meta}>{quote.origin_host_address}</Text> : null}
            {quote.origin_host_park ? <Text style={styles.meta}>Park: {quote.origin_host_park}</Text> : null}
            {quote.origin_host_hours ? <Text style={styles.meta}>Open: {quote.origin_host_hours}</Text> : null}
            <View style={styles.hostActions}>
              {quote.origin_host_phone ? (
                <Pressable
                  style={styles.hostAction}
                  onPress={() => Linking.openURL(`tel:${quote.origin_host_phone}`)}
                  hitSlop={6}
                >
                  <Ionicons name="call-outline" size={15} color={colors.blue} />
                  <Text style={styles.hostActionText}>Call host</Text>
                </Pressable>
              ) : null}
              {quote.origin_host_lat != null && quote.origin_host_lng != null ? (
                <Pressable
                  style={styles.hostAction}
                  onPress={() =>
                    Linking.openURL(
                      `https://www.google.com/maps/dir/?api=1&destination=${quote.origin_host_lat},${quote.origin_host_lng}`
                    )
                  }
                  hitSlop={6}
                >
                  <Ionicons name="navigate-outline" size={15} color={colors.blue} />
                  <Text style={styles.hostActionText}>Directions</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        ) : null}

        <View style={styles.card}>
          <Text style={styles.cardTitle}>PACKAGE</Text>
          <Text style={styles.meta}>
            {draft.packageWeightKg} kg{draft.bookingPhotoUri ? ' · photo added' : ''}
            {quote.chargeable_kg != null ? ` · charged as ${quote.chargeable_kg} kg` : ''}
          </Text>
          {draft.packageDescription ? <Text style={styles.meta}>{draft.packageDescription}</Text> : null}
        </View>

        <View style={styles.priceCard}>
          <Text style={styles.priceLabel}>TOTAL AMOUNT</Text>
          <Text style={styles.price}>{naira(quote.price_kobo)}</Text>
          {parts.map(([label, kobo]) => (
            <View key={label} style={styles.partRow}>
              <Text style={styles.partLabel}>{label}</Text>
              <Text style={styles.partValue}>{naira(kobo)}</Text>
            </View>
          ))}
          {youPayKobo != null ? (
            <Text style={styles.youPay}>You pay {naira(youPayKobo)} after your discount</Text>
          ) : null}
          {/* Portal 0175 §4: cash to the sending host; card isn't open for interstate. */}
          <Text style={styles.payNote}>
            {draft.firstMile
              ? `Pay ${naira(youPayKobo ?? quote.price_kobo)} to ${quote.origin_host_name || 'the host'}’s driver when they collect it.`
              : `Pay ${naira(youPayKobo ?? quote.price_kobo)} at ${quote.origin_host_name || 'the host'} when you drop it off.`}
          </Text>
        </View>

        <DiscountCard priceKobo={quote.price_kobo} interstate disabled={creating} onChange={setDiscount} />

        <Pressable
          style={[styles.agreeCard, policyChecked && styles.agreeCardActive]}
          onPress={() => setPolicyChecked((v) => !v)}
        >
          <View style={[styles.checkbox, policyChecked && styles.checkboxOn]}>
            {policyChecked ? <Ionicons name="checkmark" size={14} color={colors.white} /> : null}
          </View>
          <Text style={styles.agreeText}>{POLICY_CHECKBOX_TEXT}</Text>
        </Pressable>

        {error ? <Text style={styles.error}>{error}</Text> : null}

        <Button
          label="Confirm and create order"
          variant="accent"
          disabled={!policyChecked}
          loading={creating}
          onPress={handleConfirm}
        />
        <View style={{ height: 10 }} />
        <Button label="Edit order" variant="ghost" disabled={creating} onPress={() => router.back()} />
      </ScrollView>
    </View>
  );
}

function Row({ icon, label, value, strong }) {
  return (
    <View style={styles.row}>
      <Ionicons name={icon} size={16} color={strong ? colors.orange : colors.muted} />
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={[styles.rowValue, strong && { color: colors.orange }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.bg },
  sheet: { flex: 1 },
  scroll: { padding: 20, paddingBottom: 48, gap: 14 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
  },
  cardTitle: { color: colors.subtle, fontSize: 11, fontWeight: '800', letterSpacing: 0.6, marginBottom: 12 },
  routeItem: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  pickupDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.green, marginTop: 5 },
  dropoffDot: { width: 10, height: 10, borderRadius: 2, backgroundColor: colors.orange, marginTop: 5 },
  routeConnector: { width: 2, height: 18, backgroundColor: colors.border, marginLeft: 4, marginVertical: 4 },
  routeLabel: { color: colors.subtle, fontSize: 11, fontWeight: '700' },
  routeAddress: { color: colors.charcoal, fontSize: 14, fontWeight: '700', marginTop: 2 },
  contactMeta: { color: colors.muted, fontSize: 12, marginTop: 3 },
  v: { color: colors.charcoal, fontSize: 15, fontWeight: '700' },
  meta: { color: colors.muted, fontSize: 13, marginTop: 4, lineHeight: 18 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 5 },
  rowLabel: { color: colors.muted, fontSize: 13, fontWeight: '600', flex: 1 },
  rowValue: { color: colors.charcoal, fontSize: 13, fontWeight: '700', flexShrink: 1, textAlign: 'right' },
  hostActions: { flexDirection: 'row', gap: 18, marginTop: 12 },
  hostAction: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  hostActionText: { color: colors.blue, fontSize: 13, fontWeight: '700' },
  priceCard: {
    backgroundColor: colors.mintLight,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.mintBorder,
    padding: 18,
  },
  priceLabel: { color: colors.green, fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  price: { color: colors.charcoal, fontSize: 30, fontWeight: '800', marginTop: 4, marginBottom: 8 },
  partRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 },
  partLabel: { color: colors.muted, fontSize: 13, flex: 1 },
  partValue: { color: colors.charcoal, fontSize: 13, fontWeight: '700' },
  youPay: { color: colors.green, fontSize: 15, fontWeight: '800', marginTop: 8 },
  payNote: { color: colors.green, fontSize: 13, fontWeight: '700', marginTop: 10 },
  error: { color: colors.orange, fontSize: 13, fontWeight: '600', textAlign: 'center' },
  agreeCard: {
    flexDirection: 'row',
    gap: 12,
    padding: 14,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  agreeCardActive: { borderColor: colors.green, backgroundColor: colors.mintLight },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  checkboxOn: { backgroundColor: colors.green, borderColor: colors.green },
  agreeText: { flex: 1, color: colors.charcoal, fontSize: 12, lineHeight: 17 },
});
