import { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, Pressable, ActivityIndicator, TextInput } from 'react-native';
import MapView, { Marker, PROVIDER_GOOGLE } from 'react-native-maps';
import * as Location from 'expo-location';
import { useRouter, Stack } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radius, elevation, typography } from '../../lib/theme';
import Button from '../../components/Button';
import KeyboardAvoider from '../../components/KeyboardAvoider';
import { supabase } from '../../lib/supabaseClient';
import { useToast } from '../../lib/toast';

const NIGERIA_WIDE_REGION = {
  latitude: 9.082,
  longitude: 8.6753,
  latitudeDelta: 8,
  longitudeDelta: 8,
};

export default function EditBusinessAddressScreen() {
  const insets = useSafeAreaInsets();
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
        autoSearchedRef.current = true;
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
      setLabel(`${latitude.toFixed(5)}, ${longitude.toFixed(5)}`);
    } finally {
      setResolvingLabel(false);
    }
  }, []);

  const handleUseMyLocation = useCallback(async () => {
    setError(null);
    setLocating(true);
    try {
      const { status } = await Location.getForegroundPermissionsAsync();
      if (status !== 'granted') {
        setError('Location permission denied. Tap on the map to place your pin manually.');
        return;
      }
      const position = await Location.getCurrentPositionAsync({});
      await applyPoint(position.coords.latitude, position.coords.longitude);
    } catch {
      setError('Could not get current GPS location. Tap on the map to place pin.');
    } finally {
      setLocating(false);
    }
  }, [applyPoint]);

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
    <KeyboardAvoider style={styles.wrap}>
      <Stack.Screen options={{ title: 'Business Address' }} />
      <MapView
        ref={mapRef}
        style={styles.map}
        provider={PROVIDER_GOOGLE}
        initialRegion={pin ? { ...pin, latitudeDelta: 0.01, longitudeDelta: 0.01 } : NIGERIA_WIDE_REGION}
        onMapReady={() => setMapReady(true)}
        onPress={handleMapPress}
      >
        {pin ? <Marker coordinate={pin} pinColor={colors.green} /> : null}
      </MapView>

      <View style={[styles.sheet, { paddingBottom: 36 + insets.bottom }]}>
        <View style={styles.sheetHandle} />
        
        <Text style={styles.title}>Business Address</Text>
        <Text style={styles.hint}>
          Default pickup location for future orders. Tap anywhere on the map to reposition the pin.
        </Text>

        <Pressable
          style={[styles.chip, locating && styles.chipDisabled]}
          onPress={handleUseMyLocation}
          disabled={locating}
        >
          {locating ? (
            <ActivityIndicator size="small" color={colors.green} />
          ) : (
            <>
              <Ionicons name="navigate" size={15} color={colors.green} />
              <Text style={styles.chipText}>Use current location</Text>
            </>
          )}
        </Pressable>

        <View style={styles.inputWrap}>
          <TextInput
            style={styles.labelInput}
            value={label}
            onChangeText={setLabel}
            placeholder="Address label"
            placeholderTextColor={colors.muted}
            editable={!resolvingLabel && !loadingExisting}
          />
          {resolvingLabel ? (
            <ActivityIndicator size="small" color={colors.green} style={styles.inputSpinner} />
          ) : null}
        </View>

        {error ? <Text style={styles.error}>{error}</Text> : null}

        <View style={{ marginTop: 6 }}>
          <Button
            label="Save Business Address"
            loading={saving}
            disabled={!pin || loadingExisting}
            onPress={handleSave}
          />
        </View>
      </View>
    </KeyboardAvoider>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.charcoal },
  map: { flex: 1 },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    padding: 22,
    paddingBottom: 36,
    gap: 8,
    ...elevation.lg,
  },
  sheetHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    alignSelf: 'center',
    marginBottom: 8,
  },
  title: { fontSize: 20, fontWeight: '800', color: colors.charcoal },
  hint: { color: colors.muted, fontSize: 13, marginBottom: 4, lineHeight: 18 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    backgroundColor: colors.softGreen,
    borderWidth: 1,
    borderColor: colors.borderLight,
    borderRadius: radius.full,
    paddingHorizontal: 14,
    paddingVertical: 8,
    marginVertical: 4,
  },
  chipDisabled: { opacity: 0.6 },
  chipText: { color: colors.green, fontWeight: '700', fontSize: 13 },
  inputWrap: {
    position: 'relative',
    marginTop: 4,
  },
  labelInput: {
    backgroundColor: colors.bg,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    fontWeight: '600',
    color: colors.charcoal,
  },
  inputSpinner: {
    position: 'absolute',
    right: 12,
    top: 14,
  },
  error: { color: colors.orange, fontSize: 13, fontWeight: '500' },
});
