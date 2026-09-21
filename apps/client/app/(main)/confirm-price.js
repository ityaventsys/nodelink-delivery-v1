import { useState } from 'react';
import { View, Text, Pressable, StyleSheet, ScrollView } from 'react-native';
import { useRouter, Stack } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, elevation, typography } from '../../lib/theme';
import Button from '../../components/Button';
import { useOrderDraft, dropoffLabel } from '../../lib/orderDraft';
import { supabase } from '../../lib/supabaseClient';
import { estimateDurationSeconds } from '../../lib/routeDuration';
import { formatRbtDuration, formatLagosClockTime, promiseTextFor } from '../../lib/deliveryOptions';
import { LIABILITY_CAP_FLOOR_NAIRA, LIABILITY_CAP_FEE_MULTIPLIER, formatNaira } from '../../lib/packageValue';

function naira(kobo) {
  if (kobo == null) return '₦ —';
  return '₦' + Math.round(kobo / 100).toLocaleString('en-NG');
}

const DELIVERY_LABELS = {
  INSTANT: 'Instant',
  SCHEDULED: 'Scheduled',
  SAME_DAY: 'Same-day',
  STANDARD: 'Standard',
};

const OVER_WEIGHT_ERROR_RE = /over 25\s*kg|not eligible for automated retail pricing|chargeable_kg over/i;

const POLICY_CHECKBOX_TEXT =
  'I confirm this parcel is lawful, sealed, and within NodeLink rules. I will not send cash, ' +
  'weapons, drugs, or stolen goods. I understand payout without optional cover is capped at ' +
  `${formatNaira(LIABILITY_CAP_FLOOR_NAIRA)} or ${LIABILITY_CAP_FEE_MULTIPLIER}× the delivery ` +
  'fee, whichever is higher, and that delivery may require a receiver OTP.';

export default function ConfirmPriceScreen() {
  const router = useRouter();
  const { draft, reset } = useOrderDraft();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState(null);
  const [manualQuoteBlocked, setManualQuoteBlocked] = useState(false);
  const [policyChecked, setPolicyChecked] = useState(false);

  const isNodesend = draft.vehicleType === 'NODESEND';

  async function handleConfirm() {
    if (!policyChecked) return;
    setCreating(true);
    setError(null);
    setManualQuoteBlocked(false);

    const weightKg = parseFloat(draft.packageWeightKg);
    const isScheduled = draft.deliveryOption === 'SCHEDULED';
    const isFlatRate = draft.deliveryOption === 'SAME_DAY' || draft.deliveryOption === 'STANDARD';
    const vehicleType = draft.vehicleType || 'BIKE';
    let freshPriceKobo;

    if (isScheduled) {
      if (!draft.scheduledQuote) {
        setCreating(false);
        setError('Missing the Scheduled quote. Go back to Dropoff and try again.');
        return;
      }
      freshPriceKobo = draft.scheduledQuote.price_kobo;
    } else if (isFlatRate) {
      const rpcName = draft.deliveryOption === 'SAME_DAY' ? 'quote_same_day_price' : 'quote_standard_price';
      const { data, error: quoteError } = await supabase.rpc(rpcName, {
        p_package_weight_kg: weightKg,
        p_length_cm: null,
        p_width_cm: null,
        p_height_cm: null,
        p_vehicle_type: vehicleType,
      });

      if (quoteError) {
        setCreating(false);
        setError(friendlyError(quoteError));
        setManualQuoteBlocked(OVER_WEIGHT_ERROR_RE.test(quoteError.message ?? ''));
        return;
      }
      const quote = Array.isArray(data) ? data[0] : data;
      freshPriceKobo = quote?.price_kobo;
    } else {
      const durationSeconds = await estimateDurationSeconds(
        draft.pickupLat,
        draft.pickupLng,
        draft.dropoffLat,
        draft.dropoffLng
      );
      const { data, error: quoteError } = await supabase.rpc('quote_price', {
        p_pickup_node_id: draft.nodeId,
        p_dropoff_lat: draft.dropoffLat,
        p_dropoff_lng: draft.dropoffLng,
        p_package_weight_kg: weightKg,
        p_duration_seconds: durationSeconds,
        p_dropoff_city: draft.dropoffCity || null,
        p_length_cm: null,
        p_width_cm: null,
        p_height_cm: null,
        p_vehicle_type: vehicleType,
      });

      if (quoteError) {
        setCreating(false);
        setError(friendlyError(quoteError));
        setManualQuoteBlocked(OVER_WEIGHT_ERROR_RE.test(quoteError.message ?? ''));
        return;
      }
      freshPriceKobo = data;
    }

    const { data: authData } = await supabase.auth.getUser();
    const userId = authData?.user?.id;
    let customerPhone = null;
    if (userId) {
      const { data: client } = await supabase.from('clients').select('phone').eq('id', userId).single();
      customerPhone = client?.phone ?? null;
    }

    const { data, error: rpcError } = await supabase.rpc('create_order', {
      p_pickup_node_id: draft.nodeId,
      p_pickup_label: draft.pickupLabel,
      p_pickup_lat: draft.pickupLat,
      p_pickup_lng: draft.pickupLng,
      p_dropoff_label: dropoffLabel(draft),
      p_dropoff_lat: draft.dropoffLat,
      p_dropoff_lng: draft.dropoffLng,
      p_receiver_phone: draft.receiverPhone,
      p_price_kobo: freshPriceKobo,
      p_package_weight_kg: weightKg,
      p_package_type: draft.packageType,
      p_package_description: draft.packageDescription || null,
      p_package_photo_url: null,
      p_customer_phone: customerPhone,
      p_length_cm: null,
      p_width_cm: null,
      p_height_cm: null,
      p_vehicle_type: vehicleType,
      ...(draft.senderName
        ? { p_sender_name: draft.senderName, p_sender_phone: draft.senderPhone || null }
        : {}),
      ...(draft.dropoffZone ? { p_dropoff_zone: draft.dropoffZone } : {}),
      ...(isScheduled
        ? {
            p_delivery_option: 'SCHEDULED',
            p_rbt_route_mins: draft.scheduledQuote.route_mins,
            p_rbt_band: draft.scheduledQuote.band,
            p_rbt_mins: draft.scheduledQuote.rbt_mins,
            p_rbt_latest_arrival_at: draft.scheduledQuote.latest_arrival_at,
          }
        : isFlatRate
          ? { p_delivery_option: draft.deliveryOption }
          : {}),
    });

    setCreating(false);

    if (rpcError) {
      setError(friendlyError(rpcError));
      setManualQuoteBlocked(OVER_WEIGHT_ERROR_RE.test(rpcError.message ?? ''));
      return;
    }

    let order = Array.isArray(data) ? data[0] : data;

    if (!order?.id) {
      setError('Something went wrong creating the order. Try again.');
      return;
    }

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
      <Stack.Screen options={{ title: 'Review & Confirm' }} />
      <ScrollView style={styles.sheet} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        {/* Route Card */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>DELIVERY ROUTE</Text>
          
          <View style={styles.routeItem}>
            <View style={styles.pickupDot} />
            <View style={{ flex: 1 }}>
              <Text style={styles.routeLabel}>PICKUP</Text>
              <Text style={styles.routeAddress} numberOfLines={2}>
                {draft.pickupLabel || draft.nodeName || '—'}
              </Text>
              {draft.senderName ? (
                <Text style={styles.contactMeta}>
                  Contact: {draft.senderPhone ? `${draft.senderName} (${draft.senderPhone})` : draft.senderName}
                </Text>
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

        {/* Specs Grid */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>ORDER DETAILS</Text>
          
          <View style={styles.gridRow}>
            <View style={styles.gridCol}>
              <Text style={styles.k}>Fleet</Text>
              <View style={styles.badgePill}>
                <Ionicons
                  name={isNodesend ? 'bus' : 'bicycle'}
                  size={14}
                  color={colors.green}
                />
                <Text style={styles.badgePillText}>{isNodesend ? 'Nodesend' : 'Bike'}</Text>
              </View>
            </View>

            <View style={styles.gridCol}>
              <Text style={styles.k}>Speed</Text>
              <Text style={styles.v}>{DELIVERY_LABELS[draft.deliveryOption] || 'Instant'}</Text>
            </View>
          </View>

          <View style={styles.divider} />

          <View style={styles.gridRow}>
            <View style={styles.gridCol}>
              <Text style={styles.k}>Package Type</Text>
              <Text style={[styles.v, { textTransform: 'capitalize' }]}>
                {draft.packageType || 'General'}
              </Text>
            </View>

            <View style={styles.gridCol}>
              <Text style={styles.k}>Weight</Text>
              <Text style={styles.v}>
                {draft.packageWeightKg ? `${draft.packageWeightKg} kg` : '—'}
              </Text>
            </View>
          </View>

          {draft.packageDescription ? (
            <>
              <View style={styles.divider} />
              <Text style={styles.k}>Description / Note</Text>
              <Text style={styles.descText}>{draft.packageDescription}</Text>
            </>
          ) : null}
        </View>

        {/* Price Hero Card */}
        <View style={styles.priceCard}>
          <Text style={styles.priceLabel}>TOTAL AMOUNT</Text>
          <Text style={styles.price}>{naira(draft.quoteKobo)}</Text>
          
          {draft.deliveryOption === 'SCHEDULED' && draft.scheduledQuote ? (
            <View style={styles.arrivalBox}>
              <Ionicons name="time-outline" size={15} color={colors.green} />
              <Text style={styles.arrival}>
                Latest arrival in {formatRbtDuration(draft.scheduledQuote.rbt_mins)}
                {' '}(by {formatLagosClockTime(draft.scheduledQuote.latest_arrival_at)})
              </Text>
            </View>
          ) : promiseTextFor(draft.deliveryOption) ? (
            <View style={styles.arrivalBox}>
              <Ionicons name="flash-outline" size={15} color={colors.green} />
              <Text style={styles.arrival}>{promiseTextFor(draft.deliveryOption)}</Text>
            </View>
          ) : null}
          
          <Text style={styles.note}>
            A rider will be automatically matched upon confirmation.
          </Text>
        </View>

        {/* Policy Checkbox */}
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

        {manualQuoteBlocked && draft.nodeId ? (
          <Pressable
            style={styles.contactAgentLink}
            hitSlop={8}
            onPress={() =>
              router.push({
                pathname: '/(main)/contact-agent',
                params: { nodeId: draft.nodeId, nodeName: draft.nodeName },
              })
            }
          >
            <Text style={styles.contactAgentLinkText}>
              Contact {draft.nodeName || 'the node agent'} to arrange this delivery →
            </Text>
          </Pressable>
        ) : null}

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

function friendlyError(error) {
  const msg = error?.message ?? '';
  if (OVER_WEIGHT_ERROR_RE.test(msg)) {
    return 'This package is too heavy or bulky for automated pricing.';
  }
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
  if (/price.*(match|mismatch)/i.test(msg)) {
    return 'The price changed. Go back to Dropoff to get a fresh quote.';
  }
  return msg || 'Could not create the order. Try again.';
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.bg },
  sheet: { flex: 1 },
  scroll: { padding: 20, paddingBottom: 48, gap: 14 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: 18,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: '#0F172A',
    shadowOpacity: 0.04,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  cardTitle: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
    marginBottom: 14,
  },
  routeItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  pickupDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: colors.green,
    marginTop: 4,
    borderWidth: 2,
    borderColor: '#86EFAC',
  },
  dropoffDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: colors.orange,
    marginTop: 4,
    borderWidth: 2,
    borderColor: '#FDBA74',
  },
  routeConnector: {
    width: 2,
    height: 20,
    backgroundColor: colors.borderStrong,
    marginLeft: 5,
    marginVertical: 4,
  },
  routeLabel: {
    color: colors.subtle,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  routeAddress: {
    color: colors.charcoal,
    fontSize: 14,
    fontWeight: '700',
    marginTop: 2,
  },
  contactMeta: {
    color: colors.muted,
    fontSize: 12,
    marginTop: 3,
  },
  gridRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  gridCol: {
    flex: 1,
  },
  divider: {
    height: 1,
    backgroundColor: colors.borderLight,
    marginVertical: 12,
  },
  k: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  v: { color: colors.charcoal, fontSize: 15, fontWeight: '700', marginTop: 3 },
  descText: {
    color: colors.charcoal,
    fontSize: 13,
    marginTop: 4,
    fontStyle: 'italic',
  },
  badgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#86EFAC',
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.full,
    marginTop: 4,
  },
  badgePillText: {
    color: '#16A34A',
    fontSize: 12,
    fontWeight: '700',
  },
  priceCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: '#0F172A',
    shadowOpacity: 0.04,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  priceLabel: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  price: {
    color: colors.charcoal,
    fontSize: 40,
    fontWeight: '800',
    letterSpacing: -0.8,
    marginTop: 4,
  },
  arrivalBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#86EFAC',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.full,
    marginTop: 10,
  },
  arrival: { color: '#16A34A', fontSize: 13, fontWeight: '700' },
  note: {
    color: colors.muted,
    fontSize: 12,
    marginTop: 12,
    textAlign: 'center',
    lineHeight: 16,
  },
  error: { color: colors.orange, fontSize: 13, fontWeight: '600', textAlign: 'center' },
  contactAgentLink: { alignSelf: 'center', marginVertical: 4 },
  contactAgentLinkText: { color: colors.blue, fontSize: 13, fontWeight: '700' },
  agreeCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 14,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  agreeCardActive: {
    borderColor: colors.green,
    backgroundColor: '#F0FDF4',
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
    backgroundColor: colors.surface,
  },
  checkboxOn: {
    backgroundColor: colors.green,
    borderColor: colors.green,
  },
  agreeText: {
    color: colors.charcoal,
    fontSize: 12,
    lineHeight: 17,
    flex: 1,
  },
});
