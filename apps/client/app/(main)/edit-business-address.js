import { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, Pressable, ActivityIndicator, TextInput } from 'react-native';
import MapView, { Marker, PROVIDER_GOOGLE } from 'react-native-maps';
import * as Location from 'expo-location';
import { useRouter, Stack } from 'expo-router';
import { colors, radius } from '@nodelink/shared';
import Button from '../../components/Button';
import { supabase } from '../../lib/supabaseClient';
import { useToast } from '../../lib/toast';

// Same Nigeria-wide fallback as pickup.js — see that file for why this isn't
// a hardcoded city.
const NIGERIA_WIDE_REGION = {
  latitude: 9.082,
  longitude: 8.6753,
  latitudeDelta: 8,
  longitudeDelta: 8,
};

// Sets the customer's business address (clients.address/address_lat/
// address_lng) — the pickup point create_order uses by default, per the
// portal's "Client (customer) app — business address + rating" spec.
// Map-picked coordinates only, never free text alone — a label with no
// coordinates can't route a rider.
export default function EditBusinessAddressScreen() {
  const router = useRouter();
  const { showToast } = useToast();
  const mapRef = useRef(null);
  const [userId, setUserId] = useState(null);
  const [loadingExisting, setLoadingExisting] = useState(true);
  const [mapReady, setMapReady] = useState(false);
  const [pin, setPin] = useState(null);
  const [label, setLabel] = useState('');
  const [locating, setLocating] = useState(false);
  const [resolvingLabel, setResolvingLabel] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const autoSearchedRef = useRef(false);

  useEffect(() => {
    supabase.auth.getUser().then(async ({ data }) => {
      const user = data?.user;
      if (!user?.id) {
        setLoadingExisting(false);
        return;
      }
      setUserId(user.id);

      const { data: client } = await supabase
        .from('clients')
        .select('address, address_lat, address_lng')
        .eq('id', user.id)
        .single();

      setLoadingExisting(false);

      if (client?.address_lat != null && client?.address_lng != null) {
        setPin({ latitude: client.address_lat, longitude: client.address_lng });
        setLabel(client.address || '');
        autoSearchedRef.current = true; // has a saved point — skip the GPS auto-search below
      }
    });
  }, []);

  const applyPoint = useCallback(async (latitude, longitude) => {
    setPin({ latitude, longitude });
    mapRef.current?.animateToRegion(
      { latitude, longitude, latitudeDelta: 0.01, longitudeDelta: 0.01 },
      400
    );
    setError(null);
    setResolvingLabel(true);
    try {
      const [place] = await Location.reverseGeocodeAsync({ latitude, longitude });
      if (place) {
        const resolved = [place.street, place.district || place.city, place.region]
          .filter(Boolean)
          .join(', ');
        setLabel(resolved || `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`);
      } else {
        setLabel(`${latitude.toFixed(5)}, ${longitude.toFixed(5)}`);
      }
    } catch {
      // Reverse geocoding is best-effort — keep a coordinate label on failure.
      setLabel(`${latitude.toFixed(5)}, ${longitude.toFixed(5)}`);
    } finally {
      setResolvingLabel(false);
    }
  }, []);

  const handleUseMyLocation = useCallback(async () => {
    setError(null);
    setLocating(true);
    try {
      // Requested once up front on Home (lib/permissions.js) — just check
      // the current status here, never re-prompt mid-flow.
      const { status } = await Location.getForegroundPermissionsAsync();
      if (status !== 'granted') {
        setError('Location permission denied. You can still drop a pin manually on the map.');
        return;
      }
      const position = await Location.getCurrentPositionAsync({});
      await applyPoint(position.coords.latitude, position.coords.longitude);
    } catch {
      setError('Could not get your location. Try dropping a pin manually.');
    } finally {
      setLocating(false);
    }
  }, [applyPoint]);

  // Same auto-search pattern as pickup.js — only kicks in when there's no
  // saved address already to center on.
  useEffect(() => {
    if (!mapReady || loadingExisting || autoSearchedRef.current) return;
    autoSearchedRef.current = true;
    handleUseMyLocation();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady, loadingExisting]);

  function handleMapPress(e) {
    const { latitude, longitude } = e.nativeEvent.coordinate;
    applyPoint(latitude, longitude);
  }

  async function handleSave() {
    if (!userId || !pin) return;
    setSaving(true);
    setError(null);

    const trimmedLabel = label.trim() || `${pin.latitude.toFixed(5)}, ${pin.longitude.toFixed(5)}`;

    // Direct table update, scoped to the caller's own row by clients_update_own
    // (see supabase/README.md). If this ever comes back 403/RLS-denied it means
    // that policy hasn't been widened to cover `address` yet — surface it rather
    // than silently retrying with something else.
    const { error: updateError } = await supabase
      .from('clients')
      .update({ address: trimmedLabel, address_lat: pin.latitude, address_lng: pin.longitude })
      .eq('id', userId);

    setSaving(false);

    if (updateError) {
      setError(updateError.message || 'Could not save your business address. Try again.');
      return;
    }

    showToast('Business address saved');
    router.back();
  }

  return (
    <View style={styles.wrap}>
      <Stack.Screen options={{ title: 'Business address' }} />
      <MapView
        ref={mapRef}
        style={styles.map}
        provider={PROVIDER_GOOGLE}
        initialRegion={pin ? { ...pin, latitudeDelta: 0.01, longitudeDelta: 0.01 } : NIGERIA_WIDE_REGION}
        onMapReady={() => setMapReady(true)}
        onPress={handleMapPress}
      >
        {pin ? <Marker coordinate={pin} pinColor={colors.blue} /> : null}
      </MapView>
      <View style={styles.sheet}>
        <Text style={styles.title}>Business address</Text>
        <Text style={styles.hint}>
          Used as the default pickup point for your orders. Tap the map to set it.
        </Text>
        <Pressable style={styles.chip} onPress={handleUseMyLocation} disabled={locating}>
          {locating ? (
            <ActivityIndicator size="small" color={colors.blue} />
          ) : (
            <Text style={styles.chipText}>Use my location</Text>
          )}
        </Pressable>
        <TextInput
          style={styles.labelInput}
          value={label}
          onChangeText={setLabel}
          placeholder="Address label"
          placeholderTextColor={colors.muted}
          editable={!resolvingLabel && !loadingExisting}
        />
        {resolvingLabel ? (
          <ActivityIndicator size="small" color={colors.blue} style={{ marginTop: 4 }} />
        ) : null}
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <Button
          label="Save business address"
          loading={saving}
          disabled={!pin || loadingExisting}
          onPress={handleSave}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.charcoal },
  map: { flex: 1 },
  sheet: {
    backgroundColor: colors.canvas,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: 24,
    gap: 8,
  },
  title: { fontSize: 24, fontWeight: '700', color: colors.charcoal },
  hint: { color: colors.muted, fontSize: 13, marginBottom: 4 },
  chip: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
    minWidth: 120,
    alignItems: 'center',
  },
  chipText: { color: colors.blue, fontWeight: '600' },
  labelInput: {
    backgroundColor: colors.white,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 15,
    fontWeight: '500',
    color: colors.charcoal,
    marginTop: 4,
  },
  error: { color: colors.orange, fontSize: 13 },
});
