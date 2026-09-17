import { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, ActivityIndicator, Modal } from 'react-native';
import { useRouter, Stack } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { looksLikePhoneNumber } from '@nodelink/shared';
import { colors, radius, elevation, typography } from '../../lib/theme';
import Field from '../../components/Field';
import Button from '../../components/Button';
import DeliveryOptionSheet from '../../components/DeliveryOptionSheet';
import { useOrderDraft } from '../../lib/orderDraft';
import { supabase } from '../../lib/supabaseClient';
import { autocompletePlaces, getPlaceDetails, newSessionToken, reverseGeocodeZone } from '../../lib/placesProxy';
import { estimateDurationSeconds } from '../../lib/routeDuration';
import { useToast } from '../../lib/toast';
import {
  DELIVERY_OPTIONS,
  CARGO_WEIGHT_THRESHOLD_KG,
  cargoRedirectFor,
  formatRbtDuration,
  formatLagosClockTime,
  promiseTextFor,
} from '../../lib/deliveryOptions';
import {
  DECLARED_VALUE_THRESHOLD_NAIRA,
  GIT_COVER_THRESHOLD_NAIRA,
  LIABILITY_CAP_FLOOR_NAIRA,
  LIABILITY_CAP_FEE_MULTIPLIER,
  formatNaira,
  liabilityCapNaira,
} from '../../lib/packageValue';

const DEBOUNCE_MS = 350;
const QUOTE_DEBOUNCE_MS = 400;

const PACKAGE_TYPES = [
  { value: 'dry', label: 'Dry', hint: 'Documents, electronics, general items' },
  { value: 'wet', label: 'Wet', hint: 'Food, liquids, perishables' },
  { value: 'fragile', label: 'Fragile', hint: 'Glass, ceramics, anything breakable' },
];

function naira(kobo) {
  if (kobo == null) return null;
  return '₦' + Math.round(kobo / 100).toLocaleString('en-NG');
}

// Every quote/create RPC now rejects a chargeable weight over 25kg (2026-09-13
// spec §4) — this app doesn't collect dimensions, so the entered weight IS
// the chargeable weight, and the field's own onBlur redirects to /cargo
// before this can ever fire in practice. Kept as defense-in-depth (a race,
// or dimensions support added later) rather than trusted as the only guard.
function cargoCapMessage(msg) {
  if (/over 25\s*kg|not eligible for automated retail pricing|chargeable_kg over/i.test(msg)) {
    return 'This package is too heavy or bulky for automated pricing — contact your service node to arrange it.';
  }
  return null;
}

function friendlyQuoteError(error) {
  const msg = error?.message ?? '';
  const capMsg = cargoCapMessage(msg);
  if (capMsg) return capMsg;
  if (/pickup node not found or has no coordinates/i.test(msg)) {
    return 'That pickup point is no longer valid. Go back and pick again.';
  }
  if (/package_weight_kg must be greater than zero/i.test(msg)) {
    return 'Enter a valid package weight.';
  }
  if (/duration_seconds must be zero or greater/i.test(msg)) {
    return 'Could not estimate price. Try again.';
  }
  if (/pricing_config is not set up/i.test(msg)) {
    return 'Pricing isn’t configured yet. Try again shortly.';
  }
  return msg || 'Could not get a price. Try again.';
}

function friendlyScheduledQuoteError(error) {
  const msg = error?.message ?? '';
  const capMsg = cargoCapMessage(msg);
  if (capMsg) return capMsg;
  // quote_scheduled_price() rejects routes over 120 minutes — exact wording
  // isn't pinned down (portal spec just says "raises an error"), so match
  // loosely and fall back to the raw message otherwise.
  //
  // Fallback is Instant only because Same-day wasn't priced yet as of
  // 2026-09-12. It's priced now (2026-09-13 doc) — swap this to suggest
  // Same-day instead, the actual intended fallback for a >120-min route.
  if (/120|too long|too far|exceeds|not available for this (trip|route)/i.test(msg)) {
    return 'Scheduled isn’t available for this trip — it’s too far by road. Try Same-day delivery instead.';
  }
  if (/pricing_config is not set up/i.test(msg)) {
    return 'Pricing isn’t configured yet. Try again shortly.';
  }
  return msg ? `${msg} Try Instant delivery instead.` : 'Could not get a Scheduled price. Try Instant delivery instead.';
}

// quote_same_day_price()'s error surface. Named generically (not
// same-day-specific) since quote_standard_price() has an identical shape —
// STANDARD just doesn't call it in this app right now (see DELIVERY_OPTIONS'
// comment in lib/deliveryOptions.js), reusable as-is if that changes.
function friendlyFlatRateQuoteError(error) {
  const msg = error?.message ?? '';
  const capMsg = cargoCapMessage(msg);
  if (capMsg) return capMsg;
  if (/package_weight_kg must be greater than zero/i.test(msg)) {
    return 'Enter a valid package weight.';
  }
  if (/pricing_config is not set up/i.test(msg)) {
    return 'Pricing isn’t configured yet. Try again shortly.';
  }
  return msg || 'Could not get a price. Try again.';
}

export default function DropoffScreen() {
  const router = useRouter();
  const { showToast } = useToast();
  const { draft, patch } = useOrderDraft();
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [searching, setSearching] = useState(false);
  const [resolvingDetails, setResolvingDetails] = useState(false);
  const [placesError, setPlacesError] = useState(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState(null);
  const [optionSheetOpen, setOptionSheetOpen] = useState(false);
  const [showDescription, setShowDescription] = useState(!!draft.packageDescription);
  const [declaringValue, setDeclaringValue] = useState(!!draft.declaredValueNaira);
  const [gitModalVisible, setGitModalVisible] = useState(false);
  const [cargoModalVisible, setCargoModalVisible] = useState(false);
  const sessionTokenRef = useRef(newSessionToken());
  const debounceRef = useRef(null);
  const quoteDebounceRef = useRef(null);

  const hasDropoffPoint = draft.dropoffLat != null && draft.dropoffLng != null;
  const weightNum = parseFloat(draft.packageWeightKg);
  const hasValidWeight = Number.isFinite(weightNum) && weightNum > 0;
  const declaredValueNum = parseFloat(draft.declaredValueNaira);
  const hasValidDeclaredValue = Number.isFinite(declaredValueNum) && declaredValueNum > 0;
  const isBike = (draft.vehicleType || 'BIKE') === 'BIKE';
  // Strictly over, not >= — the backend cap is genuinely ">25kg" (25.0kg
  // exactly still prices fine per its worked fixtures, confirmed against the
  // 2026-09-13 doc §4). For BIKE, anything over 25kg requires switching to
  // NODESEND (Van/Truck) or reducing weight. NODESEND is uncapped.
  const overBikeLimit = hasValidWeight && isBike && weightNum > CARGO_WEIGHT_THRESHOLD_KG;

  // Discrete, on-blur trigger (not on every keystroke) — opens the
  // switch-to-Nodesend modal in place rather than navigating away, so typing a heavy
  // weight doesn't yank the customer off Dropoff; they can switch to Nodesend or just
  // fix the number. Mirrors handleDeclaredValueBlur's GIT-modal pattern below.
  function handleWeightBlur() {
    if (overBikeLimit) setCargoModalVisible(true);
  }

  // Same on-blur pattern as weight — shows the GIT-cover explainer the
  // moment a declared value crosses GIT_COVER_THRESHOLD_NAIRA, not on every
  // keystroke. See lib/packageValue.js for the policy this implements and
  // why nothing here is sent to create_order() yet.
  function handleDeclaredValueBlur() {
    if (hasValidDeclaredValue && declaredValueNum > GIT_COVER_THRESHOLD_NAIRA) {
      setGitModalVisible(true);
    }
  }

  const applyDropoffPoint = (lat, lng, label, city) => {
    patch({
      dropoffAddress: label,
      dropoffCity: city ?? '',
      dropoffLat: lat,
      dropoffLng: lng,
      dropoffZone: null,
      quoteKobo: null,
      scheduledQuote: null,
    });
  };

  // "Receive a package" pre-fill (Home → send-elsewhere → here): the
  // customer is the receiver, so default dropoff to their own saved
  // business address and receiverPhone to their own phone — same
  // clients.address*/phone columns pickup.js/confirm-price.js already read,
  // just applied to the opposite field here. Still fully editable (e.g.
  // deliver to the office instead), and only fires once, and only into
  // still-empty fields, so it never clobbers a resumed draft or a value the
  // customer already typed while this was in flight.
  const receivePrefillRef = useRef(false);
  const [addressWasPrefilled, setAddressWasPrefilled] = useState(false);
  useEffect(() => {
    if (draft.orderMode !== 'receive' || receivePrefillRef.current) return;
    receivePrefillRef.current = true;

    supabase.auth.getUser().then(async ({ data }) => {
      const user = data?.user;
      if (!user?.id) return;
      const { data: client } = await supabase
        .from('clients')
        .select('address, address_lat, address_lng, phone')
        .eq('id', user.id)
        .single();
      if (!client) return;

      if (!hasDropoffPoint && client.address_lat != null && client.address_lng != null) {
        setQuery(client.address || '');
        applyDropoffPoint(client.address_lat, client.address_lng, client.address || '');
        setAddressWasPrefilled(true);
      }
      if (!draft.receiverPhone && client.phone) {
        patch({ receiverPhone: client.phone });
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.orderMode]);

  // Best-effort dropoff_zone lookup (create_order()'s optional p_dropoff_zone)
  // — fires as soon as a dropoff point is set, same moment as the duration
  // call below. Independent of weight/quote readiness: it's just metadata,
  // never blocks pricing or order creation (see portal spec §3).
  useEffect(() => {
    if (!hasDropoffPoint) return;
    let cancelled = false;
    reverseGeocodeZone(draft.dropoffLat, draft.dropoffLng).then(({ zone }) => {
      if (!cancelled) patch({ dropoffZone: zone });
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.dropoffLat, draft.dropoffLng, hasDropoffPoint]);

  // Re-quotes whenever the inputs the active delivery option's quote RPC
  // depends on change — dropoff point, weight, pickup node, or the option
  // itself. Only three options ever reach an automated quote here (STANDARD
  // always redirects to /cargo before landing on this screen — see
  // cargoRedirectFor()). Distance is computed server-side, so duration is
  // the only thing computed locally, and only for Instant/Scheduled —
  // Same-day is flat-rate + cargo, no route timing involved at all
  // (2026-09-13 spec §1).
  useEffect(() => {
    if (quoteDebounceRef.current) clearTimeout(quoteDebounceRef.current);
    setQuoteError(null);

    // overCargoLimit: don't even attempt a quote that the server will
    // reject — handleWeightBlur() is the actual redirect, this just avoids
    // a wasted call (and a confusing error flash) in between typing and blur.
    //
    // deliveryOption === 'STANDARD': it should never actually reach this
    // effect with weight/dropoff already filled in — both places that can
    // set it (pickup.js's sheet, this screen's own "Change" sheet) navigate
    // away immediately on picking it. But that navigation and this effect's
    // re-run both react to the same patch() synchronously, so without this
    // guard a brief in-flight moment could otherwise fall through to the
    // Instant `quote_price` branch below and fire a wrong network call
    // before the screen finishes navigating away. Pure guard, no navigation
    // here — the onSelect handlers own that, so there's nothing to race.
    if (
      !draft.nodeId ||
      !hasDropoffPoint ||
      !hasValidWeight ||
      overBikeLimit ||
      draft.deliveryOption === 'STANDARD'
    ) {
      patch({ quoteKobo: null, scheduledQuote: null });
      return;
    }

    quoteDebounceRef.current = setTimeout(async () => {
      setQuoting(true);

      // STANDARD is filtered out by the early-return guard above.
      if (draft.deliveryOption === 'SAME_DAY') {
        const { data, error } = await supabase.rpc('quote_same_day_price', {
          p_package_weight_kg: weightNum,
          p_length_cm: null,
          p_width_cm: null,
          p_height_cm: null,
          p_vehicle_type: draft.vehicleType || 'BIKE',
        });
        setQuoting(false);

        if (error) {
          setQuoteError(friendlyFlatRateQuoteError(error));
          patch({ quoteKobo: null, scheduledQuote: null });
          return;
        }
        const quote = Array.isArray(data) ? data[0] : data;
        patch({ quoteKobo: quote?.price_kobo ?? null, scheduledQuote: null });
        return;
      }

      const durationSeconds = await estimateDurationSeconds(
        draft.pickupLat,
        draft.pickupLng,
        draft.dropoffLat,
        draft.dropoffLng
      );

      if (draft.deliveryOption === 'SCHEDULED') {
        const { data, error } = await supabase.rpc('quote_scheduled_price', {
          p_duration_seconds: durationSeconds,
          p_package_weight_kg: weightNum,
          p_length_cm: null,
          p_width_cm: null,
          p_height_cm: null,
          p_vehicle_type: draft.vehicleType || 'BIKE',
        });
        setQuoting(false);

        if (error) {
          setQuoteError(friendlyScheduledQuoteError(error));
          patch({ quoteKobo: null, scheduledQuote: null });
          return;
        }
        const quote = Array.isArray(data) ? data[0] : data;
        patch({ quoteKobo: quote?.price_kobo ?? null, scheduledQuote: quote ?? null });
        return;
      }

      const { data, error } = await supabase.rpc('quote_price', {
        p_pickup_node_id: draft.nodeId,
        p_dropoff_lat: draft.dropoffLat,
        p_dropoff_lng: draft.dropoffLng,
        p_package_weight_kg: weightNum,
        p_duration_seconds: durationSeconds,
        p_dropoff_city: draft.dropoffCity || null,
        p_length_cm: null,
        p_width_cm: null,
        p_height_cm: null,
        p_vehicle_type: draft.vehicleType || 'BIKE',
      });
      setQuoting(false);

      if (error) {
        setQuoteError(friendlyQuoteError(error));
        patch({ quoteKobo: null, scheduledQuote: null });
        return;
      }
      patch({ quoteKobo: data, scheduledQuote: null });
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, QUOTE_DEBOUNCE_MS);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    draft.nodeId,
    draft.dropoffLat,
    draft.dropoffLng,
    draft.dropoffCity,
    draft.deliveryOption,
    draft.vehicleType,
    weightNum,
    hasDropoffPoint,
    hasValidWeight,
    overBikeLimit,
  ]);

  function handleQueryChange(text) {
    setQuery(text);
    setPlacesError(null);
    if (debounceRef.current) clearTimeout(debounceRef.current);

    if (text.trim().length < 3) {
      setSuggestions([]);
      return;
    }

    debounceRef.current = setTimeout(async () => {
      setSearching(true);
      const { suggestions: results, error } = await autocompletePlaces(text, sessionTokenRef.current);
      setSearching(false);
      if (error) {
        setPlacesError(error);
        setSuggestions([]);
        return;
      }
      setSuggestions(results);
    }, DEBOUNCE_MS);
  }

  async function handleSuggestionSelect(suggestion) {
    setSuggestions([]);
    setQuery(suggestion.mainText);
    setResolvingDetails(true);
    setPlacesError(null);

    const { formattedAddress, latitude, longitude, city, error } = await getPlaceDetails(
      suggestion.placeId,
      sessionTokenRef.current
    );
    setResolvingDetails(false);

    if (error || latitude == null || longitude == null) {
      setPlacesError(error || 'Could not get coordinates for that place. Try another result.');
      return;
    }

    applyDropoffPoint(latitude, longitude, formattedAddress || suggestion.mainText, city);
    sessionTokenRef.current = newSessionToken(); // session ends once details are fetched
  }

  const selectedOption = DELIVERY_OPTIONS.find((o) => o.value === draft.deliveryOption);
  const isReceive = draft.orderMode === 'receive';

  // "See price" stays pressable regardless of form state — a toast on tap
  // explains what's missing instead of a silently-disabled button, same
  // call the removed sign-up privacy-checkbox gate made (see DEVELOPMENT.md
  // → "OTP auth": "a silently-disabled button is worse UX than a live one
  // that explains what's missing when tapped"). Checked in the same
  // dependency order the price-quote effect above uses, so the message
  // always matches whichever condition is actually blocking a quote.
  function validationMessage() {
    if (!hasDropoffPoint) return isReceive ? 'Choose a delivery address first.' : 'Choose a dropoff address first.';
    if (!hasValidWeight) return 'Enter the package weight.';
    if (!draft.packageType) return 'Select a package type.';
    if (!looksLikePhoneNumber(draft.receiverPhone)) {
      return isReceive ? 'Enter your phone number.' : "Enter the receiver's phone number.";
    }
    if (!selectedOption?.enabled) return 'This delivery option isn’t available yet — choose another.';
    if (quoting) return null; // in-flight, not a real block — button just waits
    if (!draft.quoteKobo) return quoteError || 'Could not get a price yet — check the fields above.';
    return null;
  }

  const estimate = useMemo(() => naira(draft.quoteKobo), [draft.quoteKobo]);
  // Only concrete once a quote exists (the weight/dropoff/node gate this
  // screen's quote effect already requires) — falls back to describing the
  // formula in words in the modal below when it doesn't.
  const capNaira = liabilityCapNaira(draft.quoteKobo != null ? draft.quoteKobo / 100 : null);

  return (
    <View style={styles.wrap}>
      <Stack.Screen options={{ title: 'Dropoff' }} />
      <ScrollView style={styles.sheet} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.optionHeader}>
          <View style={styles.optionHeaderLeft}>
            <View style={styles.optionBadge}>
              <Ionicons name="flash" size={16} color={colors.green} />
            </View>
            <View>
              <Text style={styles.optionHeaderLabel}>DELIVERY SPEED</Text>
              <Text style={styles.optionHeaderValue}>{selectedOption?.label ?? 'Instant'}</Text>
            </View>
          </View>
          <Pressable style={styles.changePill} onPress={() => setOptionSheetOpen(true)} hitSlop={8}>
            <Text style={styles.changeLink}>Change</Text>
          </Pressable>
        </View>

        <Text style={styles.label}>{isReceive ? 'Delivery address' : 'Dropoff address'}</Text>
        <Text style={styles.hint}>
          {isReceive
            ? addressWasPrefilled
              ? 'Where should the rider bring your package? Pre-filled from your saved address — edit if you want it elsewhere.'
              : 'Where should the rider bring your package?'
            : 'Search for a street, area, or landmark'}
        </Text>

        <Field
          placeholder="Search for a street, area, or landmark"
          value={query}
          onChangeText={handleQueryChange}
          editable={!resolvingDetails}
        />
        {searching ? <ActivityIndicator style={{ marginTop: 8 }} size="small" color={colors.green} /> : null}
        {suggestions.length > 0 ? (
          <View style={styles.stateList}>
            {suggestions.map((s) => (
              <Pressable
                key={s.placeId}
                style={styles.stateRow}
                onPress={() => handleSuggestionSelect(s)}
              >
                <Ionicons name="location-outline" size={18} color={colors.subtle} style={{ marginTop: 2 }} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.stateRowText}>{s.mainText}</Text>
                  {s.secondaryText ? <Text style={styles.suggestionSecondary}>{s.secondaryText}</Text> : null}
                </View>
              </Pressable>
            ))}
          </View>
        ) : null}

        {placesError ? <Text style={styles.error}>{placesError}</Text> : null}
        {resolvingDetails ? (
          <Text style={styles.chosen}>Locating destination…</Text>
        ) : draft.dropoffAddress ? (
          <View style={styles.selectedAddressCard}>
            <Ionicons name="checkmark-circle" size={16} color={colors.green} />
            <Text style={styles.chosenText} numberOfLines={2}>{draft.dropoffAddress}</Text>
          </View>
        ) : null}

        <Text style={[styles.label, styles.sectionSpacing]}>Rider fleet</Text>
        <Text style={styles.hint}>Choose the vehicle capacity needed for your delivery</Text>
        <View style={styles.fleetRow}>
          <Pressable
            style={[
              styles.fleetCard,
              (!draft.vehicleType || draft.vehicleType === 'BIKE') && styles.fleetCardActive,
            ]}
            onPress={() => {
              if (hasValidWeight && weightNum > CARGO_WEIGHT_THRESHOLD_KG) {
                setCargoModalVisible(true);
                return;
              }
              patch({ vehicleType: 'BIKE' });
            }}
          >
            <View style={styles.fleetCardTop}>
              <View
                style={[
                  styles.fleetIconWrap,
                  (!draft.vehicleType || draft.vehicleType === 'BIKE') && styles.fleetIconWrapActive,
                ]}
              >
                <Ionicons
                  name="bicycle"
                  size={20}
                  color={!draft.vehicleType || draft.vehicleType === 'BIKE' ? colors.green : colors.muted}
                />
              </View>
              {(!draft.vehicleType || draft.vehicleType === 'BIKE') ? (
                <Ionicons name="checkmark-circle" size={18} color={colors.green} />
              ) : null}
            </View>
            <Text style={styles.fleetTitle}>Bike</Text>
            <Text style={styles.fleetSub}>Max 25kg · Courier bike</Text>
          </Pressable>

          <Pressable
            style={[
              styles.fleetCard,
              draft.vehicleType === 'NODESEND' && styles.fleetCardActive,
            ]}
            onPress={() => patch({ vehicleType: 'NODESEND' })}
          >
            <View style={styles.fleetCardTop}>
              <View
                style={[
                  styles.fleetIconWrap,
                  draft.vehicleType === 'NODESEND' && styles.fleetIconWrapActive,
                ]}
              >
                <Ionicons
                  name="bus"
                  size={20}
                  color={draft.vehicleType === 'NODESEND' ? colors.green : colors.muted}
                />
              </View>
              {draft.vehicleType === 'NODESEND' ? (
                <Ionicons name="checkmark-circle" size={18} color={colors.green} />
              ) : null}
            </View>
            <Text style={styles.fleetTitle}>Nodesend</Text>
            <Text style={styles.fleetSub}>Van & Truck · Heavy cargo</Text>
          </Pressable>
        </View>

        <Text style={[styles.label, styles.sectionSpacing]}>Package details</Text>

        <Field
          label="Weight (kg)"
          placeholder="e.g. 2.5"
          keyboardType="decimal-pad"
          value={draft.packageWeightKg}
          onChangeText={(packageWeightKg) => patch({ packageWeightKg })}
          onBlur={handleWeightBlur}
        />
        {overBikeLimit ? (
          <Text style={styles.error}>
            Packages over {CARGO_WEIGHT_THRESHOLD_KG}kg require Nodesend (Van/Truck) — leave this field or tap Nodesend above.
          </Text>
        ) : null}

        <Text style={styles.chipsLabel}>Package type</Text>
        <View style={styles.chipsRow}>
          {PACKAGE_TYPES.map((type) => {
            const active = draft.packageType === type.value;
            const iconName = type.value === 'dry' ? 'document-text-outline' : type.value === 'wet' ? 'water-outline' : 'wine-outline';
            return (
              <Pressable
                key={type.value}
                style={[styles.chip, active && styles.chipActive]}
                onPress={() => patch({ packageType: type.value })}
              >
                <Ionicons name={iconName} size={18} color={active ? colors.green : colors.muted} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>
                    {type.label}
                  </Text>
                  <Text style={[styles.chipHint, active && styles.chipHintActive]}>
                    {type.hint}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>

        <Text style={[styles.label, styles.sectionSpacing]}>Package value</Text>
        <Text style={styles.hint}>
          NodeLink policy requires declaring the value of any package worth more than{' '}
          {formatNaira(DECLARED_VALUE_THRESHOLD_NAIRA)}.
        </Text>
        <View style={styles.valueRow}>
          <Pressable
            style={[styles.valuePill, !declaringValue && styles.valuePillActive]}
            onPress={() => {
              setDeclaringValue(false);
              patch({ declaredValueNaira: '' });
            }}
          >
            <Text style={[styles.valuePillText, !declaringValue && styles.valuePillTextActive]}>
              Under {formatNaira(DECLARED_VALUE_THRESHOLD_NAIRA)}
            </Text>
          </Pressable>
          <Pressable
            style={[styles.valuePill, declaringValue && styles.valuePillActive]}
            onPress={() => setDeclaringValue(true)}
          >
            <Text style={[styles.valuePillText, declaringValue && styles.valuePillTextActive]}>
              Over {formatNaira(DECLARED_VALUE_THRESHOLD_NAIRA)} (Declare)
            </Text>
          </Pressable>
        </View>

        {declaringValue ? (
          <View style={{ marginTop: 12 }}>
            <Field
              label="Declared value (₦)"
              placeholder="e.g. 75000"
              keyboardType="number-pad"
              value={draft.declaredValueNaira}
              onChangeText={(declaredValueNaira) => patch({ declaredValueNaira })}
              onBlur={handleDeclaredValueBlur}
            />
            {hasValidDeclaredValue && declaredValueNum <= DECLARED_VALUE_THRESHOLD_NAIRA ? (
              <Text style={styles.error}>
                This is for packages worth more than {formatNaira(DECLARED_VALUE_THRESHOLD_NAIRA)} —
                pick "Under" above if that's not this package.
              </Text>
            ) : null}
          </View>
        ) : null}

        {showDescription ? (
          <Field
            label="Description (optional)"
            placeholder="e.g. Small box, handle with care"
            value={draft.packageDescription}
            onChangeText={(packageDescription) => patch({ packageDescription })}
            style={{ marginTop: 10 }}
          />
        ) : (
          <Pressable onPress={() => setShowDescription(true)} style={styles.addNoteBtn}>
            <Ionicons name="add-circle-outline" size={16} color={colors.blue} />
            <Text style={styles.switchLink}>Add a note about the package (optional)</Text>
          </Pressable>
        )}

        <Field
          label={isReceive ? 'Your phone' : 'Receiver phone'}
          placeholder="0802 000 0000"
          keyboardType="phone-pad"
          value={draft.receiverPhone}
          onChangeText={(receiverPhone) => patch({ receiverPhone })}
          style={{ marginTop: 6 }}
        />

        {quoting ? (
          <View style={styles.estimateCard}>
            <ActivityIndicator size="small" color={colors.green} />
            <Text style={styles.estimatingText}>Calculating price quote…</Text>
          </View>
        ) : quoteError ? (
          <Text style={styles.error}>{quoteError}</Text>
        ) : estimate ? (
          <View style={styles.estimateCard}>
            <View style={styles.estimateHeader}>
              <Text style={styles.estimateLabel}>
                {selectedOption ? `${selectedOption.label} Delivery` : 'Estimated price'}
              </Text>
              <View style={styles.estimateBadge}>
                <Text style={styles.estimateBadgeText}>ESTIMATE</Text>
              </View>
            </View>
            <Text style={styles.estimateValue}>{estimate}</Text>
            {draft.deliveryOption === 'SCHEDULED' && draft.scheduledQuote ? (
              <>
                <View style={styles.arrivalBox}>
                  <Ionicons name="time-outline" size={15} color={colors.green} />
                  <Text style={styles.estimateArrival}>
                    Latest arrival in {formatRbtDuration(draft.scheduledQuote.rbt_mins)}
                    {' '}(by {formatLagosClockTime(draft.scheduledQuote.latest_arrival_at)})
                  </Text>
                </View>
                <Text style={styles.estimateNote}>
                  Price is frozen for the promised window — won't change if the rider finishes early.
                </Text>
              </>
            ) : promiseTextFor(draft.deliveryOption) ? (
              <>
                <View style={styles.arrivalBox}>
                  <Ionicons name="flash-outline" size={15} color={colors.green} />
                  <Text style={styles.estimateArrival}>{promiseTextFor(draft.deliveryOption)}</Text>
                </View>
                <Text style={styles.estimateNote}>
                  Price is re-checked upon confirmation.
                </Text>
              </>
            ) : (
              <Text style={styles.estimateNote}>
                Price is re-checked upon confirmation.
              </Text>
            )}
          </View>
        ) : null}

        <Button
          label="See price and confirm"
          disabled={quoting}
          onPress={() => {
            // Checked ahead of validationMessage(): overBikeLimit means the
            // quote effect above never sets draft.quoteKobo for Bike, so
            // prompt with the Nodesend switch modal instead of a generic toast.
            if (overBikeLimit) {
              setCargoModalVisible(true);
              return;
            }
            const message = validationMessage();
            if (message) {
              showToast(message, { tone: 'error' });
              return;
            }
            router.push('/(main)/confirm-price');
          }}
        />
      </ScrollView>

      <DeliveryOptionSheet
        visible={optionSheetOpen}
        selected={draft.deliveryOption}
        onClose={() => setOptionSheetOpen(false)}
        onSelect={(option) => {
          patch({ deliveryOption: option });
          setOptionSheetOpen(false);
          const redirect = cargoRedirectFor(option);
          if (redirect) router.push(redirect);
        }}
      />

      <Modal
        visible={gitModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setGitModalVisible(false)}
      >
        <Pressable style={styles.sheetBackdrop} onPress={() => setGitModalVisible(false)}>
          <Pressable style={styles.gitCard} onPress={() => {}}>
            <Text style={styles.gitTitle}>Goods-in-Transit cover</Text>
            <Text style={styles.gitBody}>
              Packages worth more than {formatNaira(GIT_COVER_THRESHOLD_NAIRA)} qualify for
              optional Goods-in-Transit (GIT) cover, protecting your package's declared value
              against loss or damage in transit.
            </Text>
            <Text style={styles.gitBody}>
              This isn't available to purchase yet — it's coming soon. Without cover, NodeLink's
              liability for loss or damage is capped at whichever is higher:{' '}
              {formatNaira(LIABILITY_CAP_FLOOR_NAIRA)}, or {LIABILITY_CAP_FEE_MULTIPLIER}× your
              delivery fee{capNaira != null ? ` — ${formatNaira(capNaira)} for this order` : ''}.
            </Text>
            <Button label="Got it" variant="accent" onPress={() => setGitModalVisible(false)} />
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={cargoModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setCargoModalVisible(false)}
      >
        <Pressable style={styles.sheetBackdrop} onPress={() => setCargoModalVisible(false)}>
          <Pressable style={styles.gitCard} onPress={() => {}}>
            <View style={styles.cargoModalIcon}>
              <Ionicons name="cube" size={28} color={colors.green} />
            </View>
            <Text style={styles.gitTitle}>Package exceeds Bike limit (25kg)</Text>
            <Text style={styles.gitBody}>
              Standard motorcycle delivery is limited to {CARGO_WEIGHT_THRESHOLD_KG}kg. Switch to
              Nodesend (our Van & Truck fleet) for automated pricing and heavy cargo delivery, or adjust
              your package weight.
            </Text>
            <View style={{ gap: 10, marginTop: 6 }}>
              <Button
                label="Switch to Nodesend (Van/Truck)"
                variant="accent"
                onPress={() => {
                  patch({ vehicleType: 'NODESEND' });
                  setCargoModalVisible(false);
                }}
              />
              <Button
                label="Adjust weight"
                variant="ghost"
                onPress={() => setCargoModalVisible(false)}
              />
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.bg },
  sheet: { flex: 1 },
  scroll: { padding: 20, paddingBottom: 48, gap: 8 },
  label: { color: colors.charcoal, fontSize: 14, fontWeight: '700' },
  sectionSpacing: { marginTop: 18 },
  hint: { color: colors.muted, fontSize: 13, marginBottom: 8, lineHeight: 18 },
  addNoteBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, marginVertical: 6 },
  switchLink: { color: colors.blue, fontSize: 13, fontWeight: '600' },
  stateList: {
    marginTop: 6,
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    ...elevation.md,
  },
  stateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  stateRowText: { color: colors.charcoal, fontSize: 14, fontWeight: '600' },
  suggestionSecondary: { color: colors.muted, fontSize: 12, marginTop: 2 },
  error: { color: colors.orange, fontSize: 13, marginTop: 6, fontWeight: '500' },
  chosen: { color: colors.muted, fontSize: 13, marginTop: 6 },
  selectedAddressCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.softGreen,
    padding: 12,
    borderRadius: radius.md,
    marginTop: 6,
  },
  chosenText: { color: colors.green, fontSize: 13, fontWeight: '600', flex: 1 },
  estimateCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 18,
    marginTop: 14,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: colors.borderLight,
    ...elevation.sm,
  },
  estimateHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  estimateLabel: { color: colors.muted, fontSize: 13, fontWeight: '600' },
  estimateBadge: {
    backgroundColor: colors.softGreen,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  estimateBadgeText: {
    color: colors.green,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  estimateValue: { color: colors.charcoal, fontSize: 32, fontWeight: '800', marginTop: 4 },
  arrivalBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
  },
  estimateArrival: { color: colors.green, fontSize: 13, fontWeight: '700' },
  estimateNote: { color: colors.muted, fontSize: 12, marginTop: 6, lineHeight: 16 },
  estimatingText: { color: colors.muted, fontSize: 13, marginTop: 6, textAlign: 'center' },
  chipsLabel: { color: colors.charcoal, fontSize: 13, fontWeight: '700', marginBottom: 8 },
  chipsRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  chip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  chipActive: { backgroundColor: colors.softGreen, borderColor: colors.green },
  chipText: { color: colors.charcoal, fontSize: 13, fontWeight: '700' },
  chipTextActive: { color: colors.green },
  chipHint: { color: colors.muted, fontSize: 10, marginTop: 2 },
  chipHintActive: { color: colors.green },
  valueRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  valuePill: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  valuePillActive: {
    backgroundColor: colors.softGreen,
    borderColor: colors.green,
  },
  valuePillText: {
    color: colors.charcoal,
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  valuePillTextActive: {
    color: colors.green,
    fontWeight: '700',
  },
  optionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: colors.borderLight,
    ...elevation.sm,
  },
  optionHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  optionBadge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.softGreen,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionHeaderLabel: { color: colors.muted, fontSize: 10, fontWeight: '800', letterSpacing: 0.6 },
  optionHeaderValue: { color: colors.charcoal, fontSize: 15, fontWeight: '700', marginTop: 1 },
  changePill: {
    backgroundColor: colors.softBlue,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.full,
  },
  changeLink: { color: colors.blue, fontSize: 12, fontWeight: '700' },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: colors.scrim,
    justifyContent: 'center',
    padding: 24,
  },
  gitCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: 24,
    gap: 12,
    ...elevation.lg,
  },
  gitTitle: { color: colors.charcoal, fontSize: 18, fontWeight: '700' },
  gitBody: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  cargoModalLink: { marginTop: -4 },
  cargoModalLinkText: { color: colors.blue, fontSize: 14, fontWeight: '700' },
  cargoModalIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.softGreen,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  fleetRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
    marginBottom: 6,
  },
  fleetCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: 12,
    borderWidth: 1.5,
    borderColor: colors.border,
    ...elevation.sm,
  },
  fleetCardActive: {
    borderColor: colors.green,
    backgroundColor: colors.softGreen,
  },
  fleetCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  fleetIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fleetIconWrapActive: {
    backgroundColor: colors.surface,
  },
  fleetTitle: {
    color: colors.charcoal,
    fontSize: 14,
    fontWeight: '700',
  },
  fleetSub: {
    color: colors.muted,
    fontSize: 11,
    marginTop: 2,
  },
});
