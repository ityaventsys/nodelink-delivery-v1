import { useMemo, useState } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView } from 'react-native';
import { useRouter, Stack } from 'expo-router';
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
  const [mode, setMode] = useState('search'); // 'search' | 'state'
  const [placesError, setPlacesError] = useState(null);

  const hasPickupPoint = draft.pickupLat != null && draft.pickupLng != null;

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

  const ready =
    draft.dropoffLat != null &&
    draft.dropoffLng != null &&
    looksLikePhoneNumber(draft.receiverPhone);

  const estimate = useMemo(() => naira(draft.quoteKobo), [draft.quoteKobo]);

  return (
    <View style={styles.wrap}>
      <Stack.Screen options={{ title: 'Dropoff' }} />
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <Text style={styles.label}>Dropoff address</Text>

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
              onError={(e) => setPlacesError('Search failed. Check your connection, or use state selection below.')}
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
        {draft.dropoffAddress ? <Text style={styles.chosen}>{draft.dropoffAddress}</Text> : null}
        {estimate ? (
          <View style={styles.estimateCard}>
            <Text style={styles.estimateLabel}>Estimated price</Text>
            <Text style={styles.estimateValue}>{estimate}</Text>
            <Text style={styles.estimateNote}>
              Rough estimate from distance — not final until confirmed.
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
  wrap: { flex: 1, backgroundColor: colors.white },
  scroll: { padding: 24, paddingBottom: 48, gap: 8 },
  label: { color: colors.charcoal, fontSize: 14, fontWeight: '600', marginBottom: 6 },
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
