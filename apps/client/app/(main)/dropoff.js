import { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, ActivityIndicator } from 'react-native';
import { useRouter, Stack } from 'expo-router';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import * as Location from 'expo-location';
import {
  colors,
  radius,
  looksLikePhoneNumber,
  distanceMeters,
  estimatePriceKobo,
  NIGERIA_STATES,
} from '@nodelink/shared';
import Field from '../../components/Field';
import Button from '../../components/Button';
import { useOrderDraft } from '../../lib/orderDraft';
import { autocompletePlaces, getPlaceDetails, newSessionToken } from '../../lib/placesProxy';

const NIGERIA_WIDE_REGION = {
  latitude: 9.082,
  longitude: 8.6753,
  latitudeDelta: 8,
  longitudeDelta: 8,
};

const DEBOUNCE_MS = 350;

function naira(kobo) {
  if (kobo == null) return null;
  return '₦' + Math.round(kobo / 100).toLocaleString('en-NG');
}

export default function DropoffScreen() {
  const router = useRouter();
  const { draft, patch } = useOrderDraft();
  const mapRef = useRef(null);
  const [mapReady, setMapReady] = useState(false);
  const [mode, setMode] = useState('search'); // 'search' | 'state'
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [searching, setSearching] = useState(false);
  const [resolvingDetails, setResolvingDetails] = useState(false);
  const [placesError, setPlacesError] = useState(null);
  const [reverseGeocoding, setReverseGeocoding] = useState(false);
  const sessionTokenRef = useRef(newSessionToken());
  const debounceRef = useRef(null);

  const hasPickupPoint = draft.pickupLat != null && draft.pickupLng != null;
  const hasDropoffPoint = draft.dropoffLat != null && draft.dropoffLng != null;

  const pickupCoord = hasPickupPoint
    ? { latitude: draft.pickupLat, longitude: draft.pickupLng }
    : null;
  const dropoffCoord = hasDropoffPoint
    ? { latitude: draft.dropoffLat, longitude: draft.dropoffLng }
    : null;

  useEffect(() => {
    if (!mapReady) return;
    if (pickupCoord && dropoffCoord) {
      mapRef.current?.fitToCoordinates([pickupCoord, dropoffCoord], {
        edgePadding: { top: 80, right: 60, bottom: 80, left: 60 },
        animated: true,
      });
    } else if (pickupCoord) {
      mapRef.current?.animateToRegion(
        { ...pickupCoord, latitudeDelta: 0.05, longitudeDelta: 0.05 },
        400
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady, draft.pickupLat, draft.pickupLng, draft.dropoffLat, draft.dropoffLng]);

  const applyDropoffPoint = (lat, lng, label) => {
    let quoteKobo;
    if (hasPickupPoint) {
      const km = distanceMeters(draft.pickupLat, draft.pickupLng, lat, lng) / 1000;
      quoteKobo = estimatePriceKobo(km);
    } else {
      quoteKobo = estimatePriceKobo(0);
    }
    patch({ dropoffAddress: label, dropoffLat: lat, dropoffLng: lng, quoteKobo });
  };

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

    const { formattedAddress, latitude, longitude, error } = await getPlaceDetails(
      suggestion.placeId,
      sessionTokenRef.current
    );
    setResolvingDetails(false);

    if (error || latitude == null || longitude == null) {
      setPlacesError(error || 'Could not get coordinates for that place. Try another result.');
      return;
    }

    applyDropoffPoint(latitude, longitude, formattedAddress || suggestion.mainText);
    sessionTokenRef.current = newSessionToken(); // session ends once details are fetched
  }

  function handleStateSelect(state) {
    applyDropoffPoint(state.lat, state.lng, `${state.name} (approximate — no exact address)`);
    setQuery(state.name);
    setMode('search'); // collapse the state list back, same as picking a search suggestion
  }

  async function handleMapPress(e) {
    const { latitude, longitude } = e.nativeEvent.coordinate;
    setPlacesError(null);
    setReverseGeocoding(true);
    let label = `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;
    try {
      const [place] = await Location.reverseGeocodeAsync({ latitude, longitude });
      if (place) {
        label = [place.street, place.district || place.city].filter(Boolean).join(', ') || label;
      }
    } catch {
      // Best-effort — keep the coordinate label on failure.
    }
    setReverseGeocoding(false);
    setQuery(label);
    applyDropoffPoint(latitude, longitude, label);
  }

  const ready =
    draft.dropoffLat != null &&
    draft.dropoffLng != null &&
    looksLikePhoneNumber(draft.receiverPhone);

  const estimate = useMemo(() => naira(draft.quoteKobo), [draft.quoteKobo]);

  return (
    <View style={styles.wrap}>
      <Stack.Screen options={{ title: 'Dropoff' }} />
      <MapView
        ref={mapRef}
        style={styles.map}
        provider={PROVIDER_GOOGLE}
        initialRegion={pickupCoord ? { ...pickupCoord, latitudeDelta: 0.05, longitudeDelta: 0.05 } : NIGERIA_WIDE_REGION}
        onMapReady={() => setMapReady(true)}
        onPress={handleMapPress}
      >
        {pickupCoord ? <Marker coordinate={pickupCoord} pinColor={colors.blue} title="Pickup" /> : null}
        {dropoffCoord ? <Marker coordinate={dropoffCoord} pinColor={colors.green} title="Dropoff" /> : null}
        {pickupCoord && dropoffCoord ? (
          <Polyline
            coordinates={[pickupCoord, dropoffCoord]}
            strokeColor={colors.blue}
            strokeWidth={3}
            lineDashPattern={[8, 6]}
          />
        ) : null}
      </MapView>

      <ScrollView style={styles.sheet} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <Text style={styles.label}>Dropoff address</Text>
        <Text style={styles.hint}>Search below, or tap the map to drop a pin directly</Text>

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
        {reverseGeocoding || resolvingDetails ? (
          <Text style={styles.chosen}>Locating…</Text>
        ) : draft.dropoffAddress ? (
          <Text style={styles.chosen}>{draft.dropoffAddress}</Text>
        ) : null}
        {estimate ? (
          <View style={styles.estimateCard}>
            <Text style={styles.estimateLabel}>Estimated price</Text>
            <Text style={styles.estimateValue}>{estimate}</Text>
            <Text style={styles.estimateNote}>
              Straight-line distance estimate — not a routed distance yet, not final until confirmed.
            </Text>
          </View>
        ) : null}

        <Field
          label="Receiver phone"
          placeholder="0802 000 0000"
          keyboardType="phone-pad"
          value={draft.receiverPhone}
          onChangeText={(receiverPhone) => patch({ receiverPhone })}
        />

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
  wrap: { flex: 1, backgroundColor: colors.charcoal },
  map: { height: '38%' },
  sheet: {
    flex: 1,
    backgroundColor: colors.lightGray,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    marginTop: -radius.lg,
  },
  scroll: { padding: 24, paddingBottom: 48, gap: 8 },
  label: { color: colors.charcoal, fontSize: 14, fontWeight: '600' },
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
  estimateNote: { color: colors.muted, fontSize: 13, marginTop: 4 },
});
