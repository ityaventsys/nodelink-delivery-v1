import { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, ActivityIndicator, Modal } from 'react-native';
import { useRouter, Stack } from 'expo-router';
import { colors, radius, looksLikePhoneNumber } from '@nodelink/shared';
import Field from '../../components/Field';
import Button from '../../components/Button';
import DeliveryOptionSheet from '../../components/DeliveryOptionSheet';
import { useOrderDraft } from '../../lib/orderDraft';
import { supabase } from '../../lib/supabaseClient';
import { autocompletePlaces, getPlaceDetails, newSessionToken, reverseGeocodeZone } from '../../lib/placesProxy';
import { estimateDurationSeconds } from '../../lib/routeDuration';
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
  const sessionTokenRef = useRef(newSessionToken());
  const debounceRef = useRef(null);
  const quoteDebounceRef = useRef(null);

  const hasDropoffPoint = draft.dropoffLat != null && draft.dropoffLng != null;
  const weightNum = parseFloat(draft.packageWeightKg);
  const hasValidWeight = Number.isFinite(weightNum) && weightNum > 0;
  const declaredValueNum = parseFloat(draft.declaredValueNaira);
  const hasValidDeclaredValue = Number.isFinite(declaredValueNum) && declaredValueNum > 0;
  const overCargoLimit = hasValidWeight && weightNum >= CARGO_WEIGHT_THRESHOLD_KG;

  // Discrete, on-blur redirect (not on every keystroke) — see
  // CARGO_WEIGHT_THRESHOLD_KG's comment for why the entered weight alone is
  // a complete, accurate proxy for chargeable weight in this app today.
  function handleWeightBlur() {
    if (overCargoLimit) router.push({ pathname: '/(main)/cargo', params: { reason: 'weight' } });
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
      overCargoLimit ||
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
          // NEW as of the 2026-09-13 spec (§0/§2) — without this, price_kobo
          // comes back as just the RBT base (cargo omitted), and create_order()
          // rejects the confirm for any package >= 3.5kg since it always
          // recomputes cargo from the order's real package_weight_kg. Not
          // optional in practice even though the RPC parameter itself is.
          p_package_weight_kg: weightNum,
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
    weightNum,
    hasDropoffPoint,
    hasValidWeight,
    overCargoLimit,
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

  const ready =
    !!draft.quoteKobo &&
    !quoting &&
    !!selectedOption?.enabled &&
    looksLikePhoneNumber(draft.receiverPhone) &&
    !!draft.packageType;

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
          <View>
            <Text style={styles.optionHeaderLabel}>Delivery</Text>
            <Text style={styles.optionHeaderValue}>{selectedOption?.label ?? 'Instant'}</Text>
          </View>
          <Pressable onPress={() => setOptionSheetOpen(true)} hitSlop={8}>
            <Text style={styles.changeLink}>Change</Text>
          </Pressable>
        </View>

        <Text style={styles.label}>Dropoff address</Text>
        <Text style={styles.hint}>Search for a street, area, or landmark</Text>

        <Field
          placeholder="Search for a street, area, or landmark"
          value={query}
          onChangeText={handleQueryChange}
          editable={!resolvingDetails}
        />
        {searching ? <ActivityIndicator style={{ marginTop: 8 }} size="small" color={colors.blue} /> : null}
        {suggestions.length > 0 ? (
          <View style={styles.stateList}>
            {suggestions.map((s) => (
              <Pressable
                key={s.placeId}
                style={styles.stateRow}
                onPress={() => handleSuggestionSelect(s)}
              >
                <Text style={styles.stateRowText}>{s.mainText}</Text>
                {s.secondaryText ? <Text style={styles.suggestionSecondary}>{s.secondaryText}</Text> : null}
              </Pressable>
            ))}
          </View>
        ) : null}

        {placesError ? <Text style={styles.error}>{placesError}</Text> : null}
        {resolvingDetails ? (
          <Text style={styles.chosen}>Locating…</Text>
        ) : draft.dropoffAddress ? (
          <Text style={styles.chosen}>{draft.dropoffAddress}</Text>
        ) : null}

        <Text style={[styles.label, styles.sectionSpacing]}>Package details</Text>

        <Field
          label="Weight (kg)"
          placeholder="e.g. 2.5"
          keyboardType="decimal-pad"
          value={draft.packageWeightKg}
          onChangeText={(packageWeightKg) => patch({ packageWeightKg })}
          onBlur={handleWeightBlur}
        />
        {overCargoLimit ? (
          <Text style={styles.error}>
            25kg and over needs a manual quote — leave this field to continue.
          </Text>
        ) : null}

        <Text style={styles.chipsLabel}>Package type</Text>
        <View style={styles.chipsRow}>
          {PACKAGE_TYPES.map((type) => (
            <Pressable
              key={type.value}
              style={[styles.chip, draft.packageType === type.value && styles.chipActive]}
              onPress={() => patch({ packageType: type.value })}
            >
              <Text style={[styles.chipText, draft.packageType === type.value && styles.chipTextActive]}>
                {type.label}
              </Text>
              <Text style={[styles.chipHint, draft.packageType === type.value && styles.chipHintActive]}>
                {type.hint}
              </Text>
            </Pressable>
          ))}
        </View>

        <Text style={[styles.label, styles.sectionSpacing]}>Package value</Text>
        <Text style={styles.hint}>
          NodeLink policy requires declaring the value of any package worth more than{' '}
          {formatNaira(DECLARED_VALUE_THRESHOLD_NAIRA)}.
        </Text>
        <View style={styles.chipsRow}>
          <Pressable
            style={[styles.chip, !declaringValue && styles.chipActive]}
            onPress={() => {
              setDeclaringValue(false);
              patch({ declaredValueNaira: '' });
            }}
          >
            <Text style={[styles.chipText, !declaringValue && styles.chipTextActive]}>
              Under {formatNaira(DECLARED_VALUE_THRESHOLD_NAIRA)}
            </Text>
          </Pressable>
          <Pressable
            style={[styles.chip, declaringValue && styles.chipActive]}
            onPress={() => setDeclaringValue(true)}
          >
            <Text style={[styles.chipText, declaringValue && styles.chipTextActive]}>
              Over {formatNaira(DECLARED_VALUE_THRESHOLD_NAIRA)} — declare value
            </Text>
          </Pressable>
        </View>

        {declaringValue ? (
          <>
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
          </>
        ) : null}

        {showDescription ? (
          <Field
            label="Description (optional)"
            placeholder="e.g. Small box, handle with care"
            value={draft.packageDescription}
            onChangeText={(packageDescription) => patch({ packageDescription })}
          />
        ) : (
          <Pressable onPress={() => setShowDescription(true)}>
            <Text style={styles.switchLink}>+ Add a note about the package (optional)</Text>
          </Pressable>
        )}

        <Field
          label="Receiver phone"
          placeholder="0802 000 0000"
          keyboardType="phone-pad"
          value={draft.receiverPhone}
          onChangeText={(receiverPhone) => patch({ receiverPhone })}
        />

        {quoting ? (
          <View style={styles.estimateCard}>
            <ActivityIndicator size="small" color={colors.blue} />
          </View>
        ) : quoteError ? (
          <Text style={styles.error}>{quoteError}</Text>
        ) : estimate ? (
          <View style={styles.estimateCard}>
            <Text style={styles.estimateLabel}>
              {selectedOption ? `${selectedOption.label} price` : 'Estimated price'}
            </Text>
            <Text style={styles.estimateValue}>{estimate}</Text>
            {draft.deliveryOption === 'SCHEDULED' && draft.scheduledQuote ? (
              <>
                <Text style={styles.estimateArrival}>
                  Latest arrival in {formatRbtDuration(draft.scheduledQuote.rbt_mins)}
                  {' '}(by {formatLagosClockTime(draft.scheduledQuote.latest_arrival_at)})
                </Text>
                <Text style={styles.estimateNote}>
                  This is the price for the promised window — it won't drop if the rider
                  finishes early. Frozen once you confirm.
                </Text>
              </>
            ) : promiseTextFor(draft.deliveryOption) ? (
              <>
                <Text style={styles.estimateArrival}>{promiseTextFor(draft.deliveryOption)}</Text>
                <Text style={styles.estimateNote}>
                  Not final until confirmed — price may shift slightly by the time you confirm.
                </Text>
              </>
            ) : (
              <Text style={styles.estimateNote}>
                Not final until confirmed — price may shift slightly by the time you confirm.
              </Text>
            )}
          </View>
        ) : null}

        <Button
          label="See price"
          disabled={!ready}
          onPress={() => router.push('/(main)/confirm-price')}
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
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.canvas },
  sheet: { flex: 1 },
  scroll: { padding: 24, paddingBottom: 48, gap: 8 },
  label: { color: colors.charcoal, fontSize: 14, fontWeight: '600' },
  sectionSpacing: { marginTop: 20 },
  hint: { color: colors.muted, fontSize: 13, marginBottom: 6 },
  switchLink: { color: colors.blue, fontSize: 13, marginTop: 10, marginBottom: 4 },
  stateList: {
    marginTop: 8,
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: colors.white,
  },
  stateRow: { paddingVertical: 12, paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: colors.border },
  stateRowText: { color: colors.charcoal, fontSize: 16, fontWeight: '500' },
  suggestionSecondary: { color: colors.muted, fontSize: 13, marginTop: 2 },
  error: { color: colors.orange, fontSize: 13, marginTop: 8 },
  chosen: { color: colors.charcoal, fontSize: 15, fontWeight: '500', marginTop: 10 },
  estimateCard: {
    backgroundColor: colors.white,
    borderRadius: radius.md,
    padding: 16,
    marginTop: 12,
    marginBottom: 4,
  },
  estimateLabel: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  estimateValue: { color: colors.charcoal, fontSize: 28, fontWeight: '700', marginTop: 4 },
  estimateArrival: { color: colors.green, fontSize: 14, fontWeight: '600', marginTop: 6 },
  estimateNote: { color: colors.muted, fontSize: 13, marginTop: 4 },
  chipsLabel: { color: colors.charcoal, fontSize: 13, fontWeight: '600', marginBottom: 8 },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.sm,
    backgroundColor: colors.white,
    borderWidth: 1.5,
    borderColor: colors.border,
    minWidth: 140,
  },
  chipActive: { backgroundColor: colors.green, borderColor: colors.green },
  chipText: { color: colors.charcoal, fontSize: 14, fontWeight: '600' },
  chipTextActive: { color: colors.white },
  chipHint: { color: colors.muted, fontSize: 11, marginTop: 2 },
  chipHintActive: { color: 'rgba(255,255,255,0.85)' },
  optionHeader: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    backgroundColor: colors.white,
    borderRadius: radius.md,
    padding: 14,
    marginBottom: 20,
  },
  optionHeaderLabel: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  optionHeaderValue: { color: colors.charcoal, fontSize: 17, fontWeight: '700', marginTop: 2 },
  changeLink: { color: colors.blue, fontSize: 13, fontWeight: '600' },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.35)',
    justifyContent: 'center',
    padding: 24,
  },
  gitCard: {
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: 24,
    gap: 12,
  },
  gitTitle: { color: colors.charcoal, fontSize: 18, fontWeight: '700' },
  gitBody: { color: colors.muted, fontSize: 14, lineHeight: 20 },
});
