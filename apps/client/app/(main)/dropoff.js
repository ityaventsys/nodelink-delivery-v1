import { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, ActivityIndicator } from 'react-native';
import { useRouter, Stack } from 'expo-router';
import { colors, radius, looksLikePhoneNumber, NIGERIA_STATES } from '@nodelink/shared';
import Field from '../../components/Field';
import Button from '../../components/Button';
import { useOrderDraft } from '../../lib/orderDraft';
import { supabase } from '../../lib/supabaseClient';
import { autocompletePlaces, getPlaceDetails, newSessionToken, reverseGeocodeZone } from '../../lib/placesProxy';
import { estimateDurationSeconds } from '../../lib/routeDuration';
import { DELIVERY_OPTIONS, formatRbtDuration, formatLagosClockTime } from '../../lib/deliveryOptions';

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

function friendlyQuoteError(error) {
  const msg = error?.message ?? '';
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
  // quote_scheduled_price() rejects routes over 120 minutes — exact wording
  // isn't pinned down (portal spec just says "raises an error"), so match
  // loosely and fall back to the raw message otherwise.
  //
  // Fallback is Instant only because Same-day isn't priced yet (confirmed
  // with the user 2026-09-12) — once it is, swap the two messages below to
  // suggest Same-day instead (that's the actual intended fallback for a
  // >120-min route; Instant is just the only *usable* option today).
  if (/120|too long|too far|exceeds|not available for this (trip|route)/i.test(msg)) {
    return 'Scheduled isn’t available for this trip — it’s too far by road. Try Instant delivery instead.';
  }
  if (/pricing_config is not set up/i.test(msg)) {
    return 'Pricing isn’t configured yet. Try again shortly.';
  }
  return msg ? `${msg} Try Instant delivery instead.` : 'Could not get a Scheduled price. Try Instant delivery instead.';
}

export default function DropoffScreen() {
  const router = useRouter();
  const { draft, patch } = useOrderDraft();
  const [mode, setMode] = useState('search'); // 'search' | 'state'
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [searching, setSearching] = useState(false);
  const [resolvingDetails, setResolvingDetails] = useState(false);
  const [placesError, setPlacesError] = useState(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState(null);
  const sessionTokenRef = useRef(newSessionToken());
  const debounceRef = useRef(null);
  const quoteDebounceRef = useRef(null);

  const hasDropoffPoint = draft.dropoffLat != null && draft.dropoffLng != null;
  const weightNum = parseFloat(draft.packageWeightKg);
  const hasValidWeight = Number.isFinite(weightNum) && weightNum > 0;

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
  // itself (switching Instant <-> Scheduled needs a different price).
  // Distance is computed server-side (both RPCs take duration, not a
  // distance the app would compute), so there's nothing left to compute
  // locally beyond the route duration itself.
  useEffect(() => {
    if (quoteDebounceRef.current) clearTimeout(quoteDebounceRef.current);
    setQuoteError(null);

    if (!draft.nodeId || !hasDropoffPoint || !hasValidWeight) {
      patch({ quoteKobo: null, scheduledQuote: null });
      return;
    }

    quoteDebounceRef.current = setTimeout(async () => {
      setQuoting(true);
      const durationSeconds = await estimateDurationSeconds(
        draft.pickupLat,
        draft.pickupLng,
        draft.dropoffLat,
        draft.dropoffLng
      );

      if (draft.deliveryOption === 'SCHEDULED') {
        const { data, error } = await supabase.rpc('quote_scheduled_price', {
          p_duration_seconds: durationSeconds,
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

  function handleStateSelect(state) {
    applyDropoffPoint(state.lat, state.lng, `${state.name} (approximate — no exact address)`, state.name);
    setQuery(state.name);
    setMode('search'); // collapse the state list back, same as picking a search suggestion
  }

  const selectedOption = DELIVERY_OPTIONS.find((o) => o.value === draft.deliveryOption);

  const ready =
    !!draft.quoteKobo &&
    !quoting &&
    !!selectedOption?.enabled &&
    looksLikePhoneNumber(draft.receiverPhone) &&
    !!draft.packageType;

  const estimate = useMemo(() => naira(draft.quoteKobo), [draft.quoteKobo]);

  return (
    <View style={styles.wrap}>
      <Stack.Screen options={{ title: 'Dropoff' }} />
      <ScrollView style={styles.sheet} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <Text style={styles.label}>Dropoff address</Text>
        <Text style={styles.hint}>Search for a street, area, or landmark</Text>

        {mode === 'search' ? (
          <>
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
            <Pressable onPress={() => setMode('state')}>
              <Text style={styles.switchLink}>Don't know the exact address? Choose a state instead</Text>
            </Pressable>
          </>
        ) : (
          <>
            <Pressable onPress={() => setMode('search')}>
              <Text style={styles.switchLink}>← Back to address search</Text>
            </Pressable>
            <View style={styles.stateList}>
              {NIGERIA_STATES.map((state) => (
                <Pressable
                  key={state.name}
                  style={[
                    styles.stateRow,
                    draft.dropoffAddress?.startsWith(state.name) && styles.stateRowActive,
                  ]}
                  onPress={() => handleStateSelect(state)}
                >
                  <Text style={styles.stateRowText}>{state.name}</Text>
                </Pressable>
              ))}
            </View>
          </>
        )}

        {placesError ? <Text style={styles.error}>{placesError}</Text> : null}
        {resolvingDetails ? (
          <Text style={styles.chosen}>Locating…</Text>
        ) : draft.dropoffAddress ? (
          <Text style={styles.chosen}>{draft.dropoffAddress}</Text>
        ) : null}

        <Text style={[styles.label, styles.sectionSpacing]}>Delivery option</Text>
        <View style={styles.chipsRow}>
          {DELIVERY_OPTIONS.map((option) => {
            const active = draft.deliveryOption === option.value;
            return (
              <Pressable
                key={option.value}
                disabled={!option.enabled}
                style={[
                  styles.chip,
                  active && styles.chipActive,
                  !option.enabled && styles.chipDisabled,
                ]}
                onPress={() => option.enabled && patch({ deliveryOption: option.value })}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive, !option.enabled && styles.chipTextDisabled]}>
                  {option.label}
                </Text>
                <Text style={[styles.chipHint, active && styles.chipHintActive, !option.enabled && styles.chipTextDisabled]}>
                  {option.hint}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={[styles.label, styles.sectionSpacing]}>Package details</Text>

        <Field
          label="Weight (kg)"
          placeholder="e.g. 2.5"
          keyboardType="decimal-pad"
          value={draft.packageWeightKg}
          onChangeText={(packageWeightKg) => patch({ packageWeightKg })}
        />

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

        <Field
          label="Description (optional)"
          placeholder="e.g. Small box, handle with care"
          value={draft.packageDescription}
          onChangeText={(packageDescription) => patch({ packageDescription })}
        />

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
              {draft.deliveryOption === 'SCHEDULED' ? 'Scheduled price' : 'Estimated price'}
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
  stateRowActive: { backgroundColor: colors.lightGray },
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
  chipDisabled: { opacity: 0.45 },
  chipText: { color: colors.charcoal, fontSize: 14, fontWeight: '600' },
  chipTextActive: { color: colors.white },
  chipTextDisabled: { color: colors.muted },
  chipHint: { color: colors.muted, fontSize: 11, marginTop: 2 },
  chipHintActive: { color: 'rgba(255,255,255,0.85)' },
});
