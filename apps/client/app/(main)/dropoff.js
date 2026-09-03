import { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView } from 'react-native';
import { useRouter, Stack } from 'expo-router';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import * as Location from 'expo-location';
import GooglePlacesTextInput from 'react-native-google-places-textinput';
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

const PLACES_API_KEY = process.env.EXPO_PUBLIC_GOOGLE_PLACES_API_KEY;

// Same fallback as pickup.js — Nigeria-wide, not a specific city, for the
// rare case this screen is somehow reached with no pickup point in the
// draft yet (shouldn't normally happen, the flow always goes through
// pickup first, but the map needs *some* initial region either way).
const NIGERIA_WIDE_REGION = {
  latitude: 9.082,
  longitude: 8.6753,
  latitudeDelta: 8,
  longitudeDelta: 8,
};

function naira(kobo) {
  if (kobo == null) return null;
  return '₦' + Math.round(kobo / 100).toLocaleString('en-NG');
}

// Defensive: Google's Places API (New) docs suggest `location: {latitude,
// longitude}`, but this isn't independently confirmed against a live call
// yet — handle the legacy `{lat, lng}` shape too rather than assume.
function extractLatLng(place) {
  const loc = place?.details?.location;
  if (!loc) return null;
  const lat = loc.latitude ?? loc.lat;
  const lng = loc.longitude ?? loc.lng;
  if (typeof lat !== 'number' || typeof lng !== 'number') return null;
  return { lat, lng };
}

export default function DropoffScreen() {
  const router = useRouter();
  const { draft, patch } = useOrderDraft();
  const mapRef = useRef(null);
  const [mapReady, setMapReady] = useState(false);
  const [mode, setMode] = useState('search'); // 'search' | 'state'
  const [placesError, setPlacesError] = useState(null);
  const [reverseGeocoding, setReverseGeocoding] = useState(false);

  const hasPickupPoint = draft.pickupLat != null && draft.pickupLng != null;
  const hasDropoffPoint = draft.dropoffLat != null && draft.dropoffLng != null;

  const pickupCoord = hasPickupPoint
    ? { latitude: draft.pickupLat, longitude: draft.pickupLng }
    : null;
  const dropoffCoord = hasDropoffPoint
    ? { latitude: draft.dropoffLat, longitude: draft.dropoffLng }
    : null;

  // Fit the map to show both pins once dropoff is set; otherwise just
  // center on pickup (or the Nigeria-wide fallback if even that's missing).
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
    // Only re-run when the points themselves change, not on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady, draft.pickupLat, draft.pickupLng, draft.dropoffLat, draft.dropoffLng]);

  const applyDropoffPoint = (lat, lng, label) => {
    let quoteKobo;
    if (hasPickupPoint) {
      const km = distanceMeters(draft.pickupLat, draft.pickupLng, lat, lng) / 1000;
      quoteKobo = estimatePriceKobo(km);
    } else {
      quoteKobo = estimatePriceKobo(0); // base fare only — no pickup point to measure from
    }
    patch({ dropoffAddress: label, dropoffLat: lat, dropoffLng: lng, quoteKobo });
  };

  function handlePlaceSelect(place) {
    setPlacesError(null);
    const coords = extractLatLng(place);
    const label = place?.details?.formattedAddress || place?.structuredFormat?.mainText?.text || place?.text?.text || '';
    if (!coords) {
      setPlacesError('Could not get coordinates for that place. Try another result, or use state selection below.');
      patch({ dropoffAddress: label });
      return;
    }
    applyDropoffPoint(coords.lat, coords.lng, label);
  }

  function handleStateSelect(state) {
    applyDropoffPoint(state.lat, state.lng, `${state.name} (approximate — no exact address)`);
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
            <GooglePlacesTextInput
              apiKey={PLACES_API_KEY}
              placeHolderText="Search for a street, area, or landmark"
              includedRegionCodes={['ng']}
              minCharsToFetch={3}
              fetchDetails
              detailsFields={['formattedAddress', 'location']}
              onPlaceSelect={handlePlaceSelect}
              onError={() => setPlacesError('Search failed. Check your connection, or use state selection below.')}
              style={placesStyles}
            />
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
        {reverseGeocoding ? <Text style={styles.chosen}>Locating…</Text> : draft.dropoffAddress ? (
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

const placesStyles = {
  container: { marginBottom: 4 },
  input: {
    height: 48,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    fontSize: 16,
    color: colors.charcoal,
  },
  suggestionsContainer: { backgroundColor: colors.white, maxHeight: 260 },
  suggestionItem: { padding: 14 },
  suggestionText: {
    main: { fontSize: 15, color: colors.charcoal },
    secondary: { fontSize: 13, color: colors.muted },
  },
};

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.charcoal },
  map: { height: '38%' },
  sheet: {
    flex: 1,
    backgroundColor: colors.white,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    marginTop: -radius.lg,
  },
  scroll: { padding: 24, paddingBottom: 48, gap: 8 },
  label: { color: colors.charcoal, fontSize: 14, fontWeight: '600' },
  hint: { color: colors.muted, fontSize: 12, marginBottom: 6 },
  switchLink: { color: colors.blue, fontSize: 13, marginTop: 10, marginBottom: 4 },
  stateList: { marginTop: 8, borderRadius: radius.md, overflow: 'hidden', borderWidth: 1, borderColor: colors.border },
  stateRow: { paddingVertical: 12, paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: colors.border },
  stateRowActive: { backgroundColor: colors.lightGray },
  stateRowText: { color: colors.charcoal, fontSize: 15 },
  error: { color: colors.orange, fontSize: 13, marginTop: 8 },
  chosen: { color: colors.charcoal, fontSize: 14, marginTop: 10 },
  estimateCard: {
    backgroundColor: colors.lightGray,
    borderRadius: radius.md,
    padding: 16,
    marginTop: 12,
    marginBottom: 4,
  },
  estimateLabel: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  estimateValue: { color: colors.charcoal, fontSize: 28, fontWeight: '700', marginTop: 4 },
  estimateNote: { color: colors.muted, fontSize: 12, marginTop: 4 },
});
