import { useState, useCallback, useRef } from 'react';
import { View, Text, StyleSheet, Pressable, ActivityIndicator } from 'react-native';
import MapView, { Marker, Circle, PROVIDER_GOOGLE } from 'react-native-maps';
import * as Location from 'expo-location';
import { useRouter, Stack } from 'expo-router';
import { colors, radius, STUB_SERVICE_NODES } from '@nodelink/shared';
import Button from '../../components/Button';
import { useOrderDraft } from '../../lib/orderDraft';
import { supabase } from '../../lib/supabaseClient';

// Fallback center (Port Harcourt GRA) for when we don't have a GPS fix yet —
// same point the old stub used, so "Use my location" still lands somewhere
// sensible on a simulator with no location provider.
const DEFAULT_REGION = {
  latitude: 4.8156,
  longitude: 7.0498,
  latitudeDelta: 0.02,
  longitudeDelta: 0.02,
};

export default function PickupScreen() {
  const router = useRouter();
  const { draft, patch } = useOrderDraft();
  const mapRef = useRef(null);
  const [pin, setPin] = useState(null);
  const [locating, setLocating] = useState(false);
  const [checkingNode, setCheckingNode] = useState(false);
  const [error, setError] = useState(null);

  const applyPoint = useCallback(
    async (latitude, longitude) => {
      setPin({ latitude, longitude });
      mapRef.current?.animateToRegion(
        { latitude, longitude, latitudeDelta: 0.01, longitudeDelta: 0.01 },
        400
      );
      setError(null);
      setCheckingNode(true);

      let label = `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;
      try {
        const [place] = await Location.reverseGeocodeAsync({ latitude, longitude });
        if (place) {
          label = [place.street, place.district || place.city].filter(Boolean).join(', ') || label;
        }
      } catch {
        // Reverse geocoding is best-effort — keep the coordinate label on failure.
      }

      const { data, error: rpcError } = await supabase.rpc('find_service_node', {
        p_lat: latitude,
        p_lng: longitude,
      });
      setCheckingNode(false);

      if (rpcError) {
        setError('Could not check service nodes. Check your connection and try again.');
        patch({ pickupLabel: label, pickupLat: latitude, pickupLng: longitude, nodeId: null, nodeName: null, riderCount: null });
        return;
      }

      const nearest = data?.[0];
      const inside = nearest && nearest.distance_meters <= nearest.radius_meters;

      if (inside) {
        patch({
          pickupLabel: label,
          pickupLat: latitude,
          pickupLng: longitude,
          nodeId: nearest.id,
          nodeName: nearest.name,
          riderCount: nearest.rider_count,
        });
      } else {
        patch({
          pickupLabel: label,
          pickupLat: latitude,
          pickupLng: longitude,
          nodeId: null,
          nodeName: null,
          riderCount: null,
        });
      }
    },
    [patch]
  );

  async function handleUseMyLocation() {
    setError(null);
    setLocating(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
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
  }

  function handleMapPress(e) {
    const { latitude, longitude } = e.nativeEvent.coordinate;
    applyPoint(latitude, longitude);
  }

  const ready = Boolean(draft.nodeId);
  const outsideNode = Boolean(pin) && !checkingNode && !ready;

  return (
    <View style={styles.wrap}>
      <Stack.Screen options={{ title: 'Pickup' }} />
      <MapView
        ref={mapRef}
        style={styles.map}
        provider={PROVIDER_GOOGLE}
        initialRegion={DEFAULT_REGION}
        onPress={handleMapPress}
      >
        {STUB_NODE_CIRCLES}
        {pin ? <Marker coordinate={pin} pinColor={ready ? colors.green : colors.orange} /> : null}
      </MapView>
      <View style={styles.sheet}>
        <Text style={styles.title}>Pickup</Text>
        <Pressable style={styles.chip} onPress={handleUseMyLocation} disabled={locating}>
          {locating ? (
            <ActivityIndicator size="small" color={colors.blue} />
          ) : (
            <Text style={styles.chipText}>Use my location</Text>
          )}
        </Pressable>
        <Text style={styles.hint}>Or tap the map to drop a pin</Text>
        <Text style={styles.addr}>{draft.pickupLabel || 'No point selected yet'}</Text>
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {checkingNode ? (
          <Text style={styles.warn}>Checking service nodes…</Text>
        ) : ready ? (
          <Text style={styles.riders}>
            {draft.nodeName} · {draft.riderCount} riders online
          </Text>
        ) : outsideNode ? (
          <Text style={styles.warn}>That point is outside any service node. Try somewhere closer to GRA.</Text>
        ) : (
          <Text style={styles.warn}>Must be inside a service node to continue</Text>
        )}
        <Button
          label="Confirm pickup"
          disabled={!ready}
          onPress={() => router.push('/(main)/dropoff')}
        />
      </View>
    </View>
  );
}

// Purely visual — draws the known node boundary so there's something to aim
// for on the map. The actual inside/outside decision and rider count come
// from the find_service_node RPC above, not this list. Keeping it here (not
// deleted) means the coordinates are already public in the shipped app
// either way, so this isn't a new exposure — just a rendering convenience.
const STUB_NODE_CIRCLES = STUB_SERVICE_NODES.map((node) => (
  <Circle
    key={node.id}
    center={{ latitude: node.lat, longitude: node.lng }}
    radius={node.radiusMeters}
    strokeColor={colors.green}
    fillColor="rgba(0,135,81,0.18)"
    strokeWidth={2}
  />
));

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.charcoal },
  map: { flex: 1 },
  sheet: {
    backgroundColor: colors.white,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: 24,
    gap: 8,
  },
  title: { fontSize: 24, fontWeight: '700', color: colors.charcoal },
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
  hint: { color: colors.muted, fontSize: 12 },
  addr: { color: colors.charcoal, fontSize: 16, marginTop: 4 },
  error: { color: colors.orange, fontSize: 13 },
  riders: { color: colors.green, fontWeight: '600', marginBottom: 8 },
  warn: { color: colors.orange, marginBottom: 8 },
});
