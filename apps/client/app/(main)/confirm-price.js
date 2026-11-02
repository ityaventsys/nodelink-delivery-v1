import { useEffect, useState, useRef } from 'react';
import { View, Text, Pressable, StyleSheet, ScrollView, TextInput, Alert } from 'react-native';
import { useRouter, Stack } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, elevation, typography } from '../../lib/theme';
import Button from '../../components/Button';
import KeyboardAvoider from '../../components/KeyboardAvoider';
import DiscountCard from '../../components/DiscountCard';
import { useOrderDraft, dropoffLabel } from '../../lib/orderDraft';
import { linkReorder } from '../../lib/orderReturns';
import { applyOrderDiscounts } from '../../lib/rewards';
import { cancelOrder } from '../../lib/orderCancel';
import { fetchCardFee, setPaymentMethod, useCardPaymentsEnabled } from '../../lib/orderPayments';
import { supabase } from '../../lib/supabaseClient';
import {
  instantQuoteArgs,
  distanceQuoteArgs,
  createOrderDistanceArg,
  createOrderPricedFromPickupArg,
  pickupPositionArgs,
  isEstimatedQuote,
  routeMinsFromSeconds,
} from '../../lib/routeDuration';
import { dimsArgs } from '../../lib/interstate';
import { BookingPhotoError, bookingPhotoErrorText, uploadBookingPhoto } from '../../lib/bookingPhoto';
import { formatRbtDuration, formatLagosClockTime, promiseTextFor } from '../../lib/deliveryOptions';
import { LIABILITY_CAP_FLOOR_NAIRA, LIABILITY_CAP_FEE_MULTIPLIER, formatNaira } from '../../lib/packageValue';
import { EXTRA_QUICK_PICKS_KOBO, maxExtraKobo } from '../../lib/riderChoice';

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
  const scrollRef = useRef(null);
  const router = useRouter();
  const { draft, patch, reset } = useOrderDraft();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState(null);
  const [manualQuoteBlocked, setManualQuoteBlocked] = useState(false);
  const [policyChecked, setPolicyChecked] = useState(false);
  // Extra for the rider (portal 0081): whole naira, all of it to the rider,
  // fixed once the order exists. `extraText` is the "other amount" field.
  const [extraKobo, setExtraKobo] = useState(0);
  const [extraText, setExtraText] = useState('');
  // 'auto' (today's behaviour) or 'manual' — customer picks from the riders
  // checked in at the pickup node after the order is created (portal 0082).
  const [matchingMode, setMatchingMode] = useState('auto');
  // How the delivery is paid for (portal 0096): 'cash' — the receiver pays
  // the rider on delivery; 'online' — the customer pays by card, which must
  // happen before the rider can pick up. Chosen here so the customer can pay
  // straight away instead of when the rider is already waiting.
  const [paymentMethodChoice, setPaymentMethodChoice] = useState('cash');
  const cardEnabled = useCardPaymentsEnabled();
  const paymentMethod = cardEnabled ? paymentMethodChoice : 'cash';
  const [cardFeeKobo, setCardFeeKobo] = useState(null);
  const payTotalKobo = draft.quoteKobo != null ? draft.quoteKobo + extraKobo : null;
  // Code / coupon the server accepted in its preview (portal 0159) — applied
  // to the order straight after create_order. preview.amount_kobo = "You pay".
  const [discount, setDiscount] = useState({ code: null, couponId: null, preview: null });
  const youPayKobo =
    discount.preview && payTotalKobo != null && discount.preview.amount_kobo < payTotalKobo
      ? discount.preview.amount_kobo
      : null;

  useEffect(() => {
    if (paymentMethod !== 'online' || !payTotalKobo) return;
    let cancelled = false;
    setCardFeeKobo(null);
    // Debounced — the total moves as the customer types an extra.
    const timer = setTimeout(() => {
      fetchCardFee(payTotalKobo).then((fee) => {
        if (!cancelled) setCardFeeKobo(fee);
      });
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [paymentMethod, payTotalKobo]);

  const isNodesend = draft.vehicleType === 'NODESEND';
  // NodeSend (and Standard, always NodeSend) is a van or car driver, not a rider.
  const courier = isNodesend || draft.deliveryOption === 'STANDARD' ? 'driver' : 'rider';
  // Dropoff's one route lookup (pickup → drop-off). Time in traffic when the
  // lookup had it, else the plain drive time; null when the lookup failed.
  const tripKm =
    draft.routeDistanceMeters != null ? (draft.routeDistanceMeters / 1000).toFixed(1) : null;
  const tripSeconds = draft.routeTrafficSeconds ?? draft.routeDurationSeconds;
  const tripMins = tripSeconds != null ? Math.max(1, Math.ceil(tripSeconds / 60)) : null;
  const extraCapKobo = maxExtraKobo(draft.quoteKobo);
  const extraOverCap = extraKobo > extraCapKobo;

  function pickQuickExtra(kobo) {
    setExtraText('');
    setExtraKobo((current) => (current === kobo ? 0 : kobo));
  }

  function changeExtraText(text) {
    const digits = text.replace(/[^0-9]/g, '').slice(0, 7);
    setExtraText(digits);
    setExtraKobo(digits ? parseInt(digits, 10) * 100 : 0);
  }

  async function handleConfirm() {
    if (!policyChecked || extraOverCap) return;
    setCreating(true);
    setError(null);
    setManualQuoteBlocked(false);

    const weightKg = parseFloat(draft.packageWeightKg);
    const isScheduled = draft.deliveryOption === 'SCHEDULED';
    const isFlatRate = draft.deliveryOption === 'SAME_DAY' || draft.deliveryOption === 'STANDARD';
    // Portal 0157: Standard is NodeSend-only — create_order refuses it on a Bike.
    const vehicleType = draft.deliveryOption === 'STANDARD' ? 'NODESEND' : draft.vehicleType || 'BIKE';
    // Long-distance Standard must be priced by quote_long_haul_price, never
    // quote_standard_price (portal 0084 §2), and Standard to another state has
    // its own booking (0158) — Dropoff already stops both; this is the backstop.
    const standardRow = draft.routeOptions?.STANDARD;
    // Standard is quoted on the size Dropoff asked for (portal 0157); the
    // re-quote and create_order must send the same one.
    const sizeArgs =
      draft.deliveryOption === 'STANDARD'
        ? dimsArgs(draft)
        : { p_length_cm: null, p_width_cm: null, p_height_cm: null };
    if (draft.deliveryOption === 'STANDARD' && (standardRow?.long_haul || standardRow?.interstate)) {
      setCreating(false);
      setError('Standard delivery for this trip can’t be booked in the app yet. Go back and choose another speed.');
      return;
    }
    // An option can close while this screen is open (portal 0105: night
    // closure, Scheduled/Same-day cut-offs), so ask again before submitting.
    // Not fatal if the check itself fails — create_order applies the same rules.
    const { data: optionRows, error: optionsError } = await supabase.rpc('quote_delivery_options', {
      p_pickup_node_id: draft.nodeId,
      ...pickupPositionArgs(draft),
      p_dropoff_lat: draft.dropoffLat,
      p_dropoff_lng: draft.dropoffLng,
      p_duration_seconds: draft.routeDurationSeconds,
    });
    if (optionsError) {
      console.warn('[confirm-price] quote_delivery_options failed (non-fatal):', optionsError.message);
    } else {
      const optionRow = (optionRows ?? []).find((row) => row.delivery_option === draft.deliveryOption);
      if (optionRow && !optionRow.available) {
        setCreating(false);
        setError(optionRow.reason || 'This delivery speed isn’t available right now. Go back and choose another.');
        return;
      }
    }

    let freshPriceKobo;
    let freshDetails = null;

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
        ...sizeArgs,
        p_vehicle_type: vehicleType,
        ...distanceQuoteArgs(draft),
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
      // Exactly the route values Dropoff quoted with (drive time, road
      // distance, time in traffic — portal 0092), never a second lookup:
      // traffic moves minute to minute and would change the price between
      // the two screens. create_order's p_route_mins uses the same drive time.
      const { data, error: quoteError } = await supabase.rpc(
        'quote_price_details',
        instantQuoteArgs(draft, weightKg)
      );

      if (quoteError) {
        setCreating(false);
        setError(friendlyError(quoteError));
        setManualQuoteBlocked(OVER_WEIGHT_ERROR_RE.test(quoteError.message ?? ''));
        return;
      }
      const details = Array.isArray(data) ? data[0] : data;
      freshPriceKobo = details?.price_kobo;
      freshDetails = details ?? null;
    }

    // The price moved since Dropoff showed it (the night surge started or
    // ended, or a rate changed) — show the new total and let the customer
    // confirm it, rather than charging a price they haven't seen.
    if (!isScheduled && freshPriceKobo != null && freshPriceKobo !== draft.quoteKobo) {
      patch({ quoteKobo: freshPriceKobo, ...(freshDetails ? { quoteDetails: freshDetails } : {}) });
      setCreating(false);
      setError(`The price is now ${naira(freshPriceKobo)}. Check the new total and confirm again.`);
      return;
    }

    // The quote can move between Dropoff and here; re-check the extra against
    // the fresh one so the server's cap error is the exception, not the rule.
    if (extraKobo > maxExtraKobo(freshPriceKobo)) {
      setCreating(false);
      setError(`The extra can be at most ${naira(maxExtraKobo(freshPriceKobo))} for this order.`);
      return;
    }

    const { data: authData } = await supabase.auth.getUser();
    const userId = authData?.user?.id;
    let customerPhone = null;
    if (userId) {
      const { data: client } = await supabase.from('clients').select('phone').eq('id', userId).single();
      customerPhone = client?.phone ?? null;
    }

    // The optional item photo, uploaded just before the booking. Any delivery
    // option since portal 0179 (0177 allowed Standard only).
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

    const { data, error: rpcError } = await supabase.rpc('create_order', {
      p_pickup_node_id: draft.nodeId,
      p_pickup_label: draft.pickupLabel,
      p_pickup_lat: draft.pickupLat,
      p_pickup_lng: draft.pickupLng,
      p_dropoff_label: dropoffLabel(draft),
      p_dropoff_lat: draft.dropoffLat,
      p_dropoff_lng: draft.dropoffLng,
      p_receiver_phone: draft.receiverPhone,
      // p_price_kobo is the TOTAL; the server checks (total − extra) against
      // the quote exactly as before. Always sending p_price_boost_kobo (even 0)
      // selects the create_order version that accepts p_matching_mode.
      p_price_kobo: freshPriceKobo + extraKobo,
      p_price_boost_kobo: extraKobo,
      p_matching_mode: matchingMode,
      p_package_weight_kg: weightKg,
      p_package_type: draft.packageType,
      p_package_description: draft.packageDescription || null,
      p_package_photo_url: bookingPhotoPath,
      p_customer_phone: customerPhone,
      ...sizeArgs,
      p_vehicle_type: vehicleType,
      // Portal 0104: the road distance every quote above was given.
      ...createOrderDistanceArg(draft),
      // Portal 0110: that distance and the drive time are pickup → drop-off.
      ...createOrderPricedFromPickupArg(draft),
      // Portal 0084 route rules: the Directions drive time. Left out when the
      // lookup failed, so the server estimates it from straight-line distance.
      ...(draft.routeDurationSeconds != null
        ? { p_route_mins: routeMinsFromSeconds(draft.routeDurationSeconds) }
        : {}),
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

    // `creating` stays on until the screen leaves: the discount step, payment
    // switch and matching below all run on the new order, and a second tap
    // would place another one.
    if (rpcError) {
      setCreating(false);
      // A refused photo is re-taken, not re-sent: forget the upload.
      if (rpcError.hint === 'photo_invalid') patch({ bookingPhotoPath: null, bookingPhotoUploadedAt: null });
      setError(bookingPhotoErrorText(rpcError) || friendlyError(rpcError));
      setManualQuoteBlocked(OVER_WEIGHT_ERROR_RE.test(rpcError.message ?? ''));
      return;
    }

    let order = Array.isArray(data) ? data[0] : data;

    if (!order?.id) {
      setCreating(false);
      setError('Something went wrong creating the order. Try again.');
      return;
    }

    // Portal 0159: always, and before a rider can accept — it also applies a
    // friend's code waiting from sign-up. A failure leaves the order at the
    // full price; the customer keeps it or cancels.
    const applied = await applyOrderDiscounts(order.id, { code: discount.code, couponId: discount.couponId });
    if (applied.order) {
      order = { ...order, ...applied.order };
    } else if (discount.code || discount.couponId) {
      const keep = await askKeepWithoutDiscount(applied.error, freshPriceKobo + extraKobo);
      if (!keep) {
        const cancelled = await cancelOrder(order.id, 'Discount could not be applied');
        if (cancelled.ok) {
          setCreating(false);
          setError('Order cancelled. Nothing was charged.');
          return;
        }
        setError(cancelled.error || 'Could not cancel the order. Open it from Track to cancel.');
      }
    }

    // Orders are created as cash (portal 0077); card is a switch on the
    // order. If it fails the order stays cash and the Track screen says so —
    // the customer can switch there.
    let payNow = false;
    if (paymentMethod === 'online') {
      const switched = await setPaymentMethod(order.id, 'online');
      payNow = switched.ok;
    }

    // A re-send of a returned order: point the new order at the old one.
    if (draft.reorderOfOrderId) {
      await linkReorder(order.id, draft.reorderOfOrderId);
    }

    // Manual orders wait for the customer's pick on the Track screen —
    // match_rider_to_order is a no-op for them anyway.
    if (matchingMode === 'auto') {
      const { data: matchData, error: matchError } = await supabase.rpc('match_rider_to_order', {
        p_order_id: order.id,
      });
      if (matchError) {
        console.warn('[confirm-price] match_rider_to_order failed (non-fatal):', matchError.message);
      } else {
        const matched = Array.isArray(matchData) ? matchData[0] : matchData;
        if (matched?.id) order = matched;
      }
    }

    router.replace({
      pathname: '/(main)/track-order',
      // pay: open the card checkout as soon as the Track screen is up.
      params: payNow ? { orderId: order.id, pay: '1' } : { orderId: order.id },
    });
    reset();
  }

  return (
    <KeyboardAvoider style={styles.wrap} scrollRef={scrollRef}>
      <Stack.Screen options={{ title: 'Review & Confirm' }} />
      <ScrollView ref={scrollRef} style={styles.sheet} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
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

          {tripKm != null || tripMins != null ? (
            <>
              <View style={styles.divider} />
              <View style={styles.gridRow}>
                <View style={styles.gridCol}>
                  <Text style={styles.k}>Distance</Text>
                  <Text style={styles.v}>{tripKm != null ? `${tripKm} km` : '—'}</Text>
                </View>

                <View style={styles.gridCol}>
                  <Text style={styles.k}>Travel time</Text>
                  <Text style={styles.v}>{tripMins != null ? formatRbtDuration(tripMins) : '—'}</Text>
                </View>
              </View>
            </>
          ) : null}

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
          <Text style={styles.price}>
            {draft.quoteKobo == null ? naira(null) : naira(draft.quoteKobo + extraKobo)}
          </Text>
          {extraKobo > 0 && draft.quoteKobo != null ? (
            <Text style={styles.priceBreakdown}>
              ({naira(draft.quoteKobo)} + {naira(extraKobo)} extra)
            </Text>
          ) : null}
          {youPayKobo != null ? (
            <Text style={styles.youPay}>You pay {naira(youPayKobo)} after your discount</Text>
          ) : null}
          {draft.deliveryOption === 'INSTANT' && draft.quoteDetails?.night_surge_kobo > 0 ? (
            <Text style={styles.priceBreakdown}>
              Includes a night charge of {naira(draft.quoteDetails.night_surge_kobo)}
            </Text>
          ) : null}
          {draft.deliveryOption === 'INSTANT' && isEstimatedQuote(draft.quoteDetails) ? (
            <View style={styles.estimateNote}>
              <Ionicons name="information-circle-outline" size={16} color="#B45309" />
              <Text style={styles.estimateNoteText}>
                We couldn't measure the road route, so this price is an estimate. Adding an extra for
                the {courier} makes it more likely your order is accepted quickly.
              </Text>
            </View>
          ) : null}
          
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
          
        </View>

        {/* Extra for the rider/driver — optional, all of it goes to them */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>ADD EXTRA FOR THE {courier.toUpperCase()} (OPTIONAL)</Text>
          <View style={styles.chipRow}>
            {EXTRA_QUICK_PICKS_KOBO.map((kobo) => {
              const active = extraKobo === kobo && !extraText;
              const tooMuch = kobo > extraCapKobo;
              return (
                <Pressable
                  key={kobo}
                  style={[styles.chip, active && styles.chipActive, tooMuch && styles.chipDisabled]}
                  onPress={() => pickQuickExtra(kobo)}
                  disabled={tooMuch || creating}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active, disabled: tooMuch }}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>+{naira(kobo)}</Text>
                </Pressable>
              );
            })}
          </View>
          <View style={[styles.extraInputRow, extraText ? styles.extraInputRowActive : null]}>
            <Text style={styles.extraInputPrefix}>₦</Text>
            <TextInput
              style={styles.extraInput}
              value={extraText}
              onChangeText={changeExtraText}
              placeholder="Other amount"
              placeholderTextColor={colors.subtle}
              keyboardType="number-pad"
              editable={!creating}
            />
          </View>
          {extraOverCap ? (
            <Text style={styles.extraError}>
              The extra can be at most {naira(extraCapKobo)} for this order.
            </Text>
          ) : (
            <Text style={styles.extraHelp}>
              The {courier} gets all of it. It can help your order get picked up faster.
            </Text>
          )}
        </View>

        {/* Matching mode — automatic (default) or the customer picks a rider */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>{courier.toUpperCase()}</Text>
          {[
            {
              key: 'auto',
              icon: 'flash-outline',
              title: `Match me with a ${courier} automatically`,
              sub: `We offer your order to the best available ${courier}.`,
            },
            {
              key: 'manual',
              icon: 'people-outline',
              title: `I'll choose my ${courier}`,
              sub: `After you confirm, pick from the ${courier}s at the pickup point.`,
            },
          ].map((opt) => {
            const active = matchingMode === opt.key;
            return (
              <Pressable
                key={opt.key}
                style={[styles.modeOption, active && styles.modeOptionActive]}
                onPress={() => setMatchingMode(opt.key)}
                disabled={creating}
                accessibilityRole="radio"
                accessibilityState={{ checked: active }}
              >
                <View style={[styles.radio, active && styles.radioOn]}>
                  {active ? <View style={styles.radioDot} /> : null}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.modeTitle}>{opt.title}</Text>
                  <Text style={styles.modeSub}>{opt.sub}</Text>
                </View>
                <Ionicons name={opt.icon} size={18} color={active ? colors.green : colors.subtle} />
              </Pressable>
            );
          })}
        </View>

        {/* Payment — cash on delivery (default) or card, paid before pickup */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>PAYMENT</Text>
          {[
            {
              key: 'cash',
              icon: 'cash-outline',
              title: 'Cash on delivery',
              sub: `The receiver pays the ${courier} in cash when the package arrives.`,
            },
            // Hidden while card payments are switched off (portal 0120).
            cardEnabled && {
              key: 'online',
              icon: 'card-outline',
              title: 'Pay by card now',
              sub: `You pay in the app after confirming. The ${courier} can only pick up once it is paid.`,
            },
          ].filter(Boolean).map((opt) => {
            const active = paymentMethod === opt.key;
            return (
              <Pressable
                key={opt.key}
                style={[styles.modeOption, active && styles.modeOptionActive]}
                onPress={() => setPaymentMethodChoice(opt.key)}
                disabled={creating}
                accessibilityRole="radio"
                accessibilityState={{ checked: active }}
              >
                <View style={[styles.radio, active && styles.radioOn]}>
                  {active ? <View style={styles.radioDot} /> : null}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.modeTitle}>{opt.title}</Text>
                  <Text style={styles.modeSub}>{opt.sub}</Text>
                </View>
                <Ionicons name={opt.icon} size={18} color={active ? colors.green : colors.subtle} />
              </Pressable>
            );
          })}
          {paymentMethod === 'online' && payTotalKobo != null ? (
            <Text style={styles.extraHelp}>
              {cardFeeKobo != null
                ? `Delivery ${naira(payTotalKobo)} + card charge ${naira(cardFeeKobo)} = ${naira(payTotalKobo + cardFeeKobo)}`
                : `Delivery ${naira(payTotalKobo)} + card charge`}
            </Text>
          ) : null}
        </View>

        <DiscountCard
          priceKobo={payTotalKobo}
          boostKobo={extraKobo}
          disabled={creating}
          onChange={setDiscount}
        />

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
          label={paymentMethod === 'online' ? 'Confirm and pay by card' : 'Confirm and create order'}
          variant="accent"
          disabled={!policyChecked || extraOverCap}
          loading={creating}
          onPress={handleConfirm}
        />
        <View style={{ height: 10 }} />
        <Button label="Edit order" variant="ghost" disabled={creating} onPress={() => router.back()} />
      </ScrollView>
    </KeyboardAvoider>
  );
}

/** Discount refused after the order exists: keep it at full price, or cancel. */
function askKeepWithoutDiscount(reason, fullKobo) {
  return new Promise((resolve) => {
    Alert.alert(
      'Discount not added',
      `${reason} Your order is placed at the full price, ${naira(fullKobo)}.`,
      [
        { text: 'Cancel order', style: 'destructive', onPress: () => resolve(false) },
        { text: 'Keep order', onPress: () => resolve(true) },
      ],
      { cancelable: false }
    );
  });
}

function friendlyError(error) {
  // Portal 0179: NodeSend can't be priced until its prices are set.
  if (error?.hint === 'nodesend_prices_not_set') {
    return 'NodeSend prices aren’t set yet, so NodeSend can’t be booked for now. Go back and choose Bike.';
  }
  const msg = error?.message ?? '';
  const extraCap = msg.match(/the extra can be at most (₦[\d,]+)/i);
  if (extraCap) {
    return `The extra can be at most ${extraCap[1]} for this order.`;
  }
  if (/price_boost_kobo (cannot be negative|must be a whole naira)/i.test(msg)) {
    return 'Enter the extra as a whole naira amount.';
  }
  if (/matching_mode must be auto or manual/i.test(msg)) {
    return 'Choose how to find your courier and try again.';
  }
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
  // Anything else is written for the customer (closed hours, option
  // cut-offs — portal 0105); drop the function-name prefix.
  return msg.replace(/^create_order:\s*/i, '') || 'Could not create the order. Try again.';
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
  priceBreakdown: { color: colors.muted, fontSize: 13, fontWeight: '600', marginTop: 2 },
  youPay: { color: '#16A34A', fontSize: 14, fontWeight: '800', marginTop: 4 },
  estimateNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginTop: 10,
  },
  estimateNoteText: { flex: 1, color: '#92400E', fontSize: 12, fontWeight: '600', lineHeight: 17 },
  chipRow: { flexDirection: 'row', gap: 8 },
  chip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 10,
    borderRadius: radius.full,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipActive: { borderColor: colors.green, backgroundColor: '#F0FDF4' },
  chipDisabled: { opacity: 0.4 },
  chipText: { color: colors.charcoal, fontSize: 14, fontWeight: '700' },
  chipTextActive: { color: '#16A34A' },
  extraInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 10,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  extraInputRowActive: { borderColor: colors.green },
  extraInputPrefix: { color: colors.muted, fontSize: 15, fontWeight: '700', marginRight: 6 },
  extraInput: { flex: 1, paddingVertical: 11, fontSize: 15, color: colors.charcoal },
  extraHelp: { color: colors.muted, fontSize: 12, marginTop: 10, lineHeight: 16 },
  extraError: { color: colors.orange, fontSize: 12, fontWeight: '600', marginTop: 10, lineHeight: 16 },
  modeOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderColor: colors.border,
    marginTop: 8,
  },
  modeOptionActive: { borderColor: colors.green, backgroundColor: '#F0FDF4' },
  modeTitle: { color: colors.charcoal, fontSize: 14, fontWeight: '700' },
  modeSub: { color: colors.muted, fontSize: 12, marginTop: 2, lineHeight: 16 },
  radio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOn: { borderColor: colors.green },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.green },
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
