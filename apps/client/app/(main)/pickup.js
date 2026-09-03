import { useState, useCallback, useRef, useEffect } from 'react';
import { View, Text, StyleSheet, Pressable, ActivityIndicator } from 'react-native';
import MapView, { Marker, Circle, PROVIDER_GOOGLE } from 'react-native-maps';
import * as Location from 'expo-location';
import { useRouter, Stack } from 'expo-router';
import { colors, radius } from '@nodelink/shared';
import Button from '../../components/Button';
import { useOrderDraft } from '../../lib/orderDraft';
import { supabase } from '../../lib/supabaseClient';

// Nigeria-wide fallback for the very first paint, before we know where the
// user actually is (permission not yet granted/resolved, or GPS still
// acquiring). Deliberately NOT a specific city — an earlier version of this
// hardcoded Port Harcourt, which meant anyone outside PH saw the map open
// hundreds of km from them until they tapped "Use my location". This is
// replaced by a real animateToRegion the moment we get an actual fix (see
// the mount effect below), so it's only ever visible for a brief flash.
const NIGERIA_WIDE_REGION = {
  latitude: 9.082,
  longitude: 8.6753,
  latitudeDelta: 8,
  longitudeDelta: 8,
};

export default function PickupScreen() {
  const router = useRouter();
  const { draft, patch } = useOrderDraft();
  const mapRef = useRef(null);
  const [mapReady, setMapReady] = useState(false);
  const [pin, setPin] = useState(null);
  const [node, setNode] = useState(null); // last nearby_service_node() result, for drawing the circle
  const [locating, setLocating] = useState(false);
  const [checkingNode, setCheckingNode] = useState(false);
  const [error, setError] = useState(null);

  // Center the map on the user's real position as soon as it's available —
  // this only moves the camera, it does NOT drop a pin or call
  // nearby_service_node. Picking an actual pickup point still requires an
  // explicit tap or "Use my location" press. Silently gives up on any
  // failure (permission denied, no fix, etc.) — the Nigeria-wide fallback
  // stays up and the user can still use the explicit button/tap.
  useEffect(() => {
    if (!mapReady) return;
    let cancelled = false;

    (async () => {
      try {
        const { status } = await Location.getForegroundPermissionsAsync();
        if (status !== 'granted') return;
        const position = await Location.getCurrentPositionAsync({});
        if (cancelled) return;
        mapRef.current?.animateToRegion(
          {
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            latitudeDelta: 0.05,
            longitudeDelta: 0.05,
          },
          400
        );
      } catch {
        // Best-effort only — leave the Nigeria-wide view up.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [mapReady]);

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

      // Real portal data — see MOBILE_GEOFENCE_DISPLAY_GUIDE.md. Read-only,
      // doesn't check anyone in; just tells us the nearest node and whether
      // this point falls inside its geofence.
      const { data, error: rpcError } = await supabase.rpc('nearby_service_node', {
        p_lat: latitude,
        p_lng: longitude,
      });
      setCheckingNode(false);

      if (rpcError) {
        setError('Could not check service nodes. Check your connection and try again.');
        setNode(null);
        patch({ pickupLabel: label, pickupLat: latitude, pickupLng: longitude, nodeId: null, nodeName: null });
        return;
      }

      // PostgREST returns an array for any `returns table(...)` function,
      // even a single-row one — MOBILE_GEOFENCE_DISPLAY_GUIDE.md's example
      // code reads `data.field` directly, which silently returns undefined
      // for every field on an array. Unwrap defensively either way.
      const found = Array.isArray(data) ? data[0] : data;

      setNode(found ?? null);

      // service_nodes.latitude/longitude are nullable on the portal side
      // (a node can exist before its geofence is set) — within_geofence
      // can only be meaningfully true if the node actually has coordinates.
      const hasGeofence = found && found.latitude != null && found.longitude != null;
      const inside = hasGeofence && found.within_geofence;

      if (inside) {
        patch({
          pickupLabel: label,
          pickupLat: latitude,
          pickupLng: longitude,
          nodeId: found.node_id,
          nodeName: found.node_name,
        });
      } else {
        patch({
          pickupLabel: label,
          pickupLat: latitude,
          pickupLng: longitude,
          nodeId: null,
          nodeName: null,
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
  const nodeHasGeofence = node && node.latitude != null && node.longitude != null;

  return (
    <View style={styles.wrap}>
      <Stack.Screen options={{ title: 'Pickup' }} />
      <MapView
        ref={mapRef}
        style={styles.map}
        provider={PROVIDER_GOOGLE}
        initialRegion={NIGERIA_WIDE_REGION}
        onMapReady={() => setMapReady(true)}
        onPress={handleMapPress}
      >
        {nodeHasGeofence ? (
          <Circle
            center={{ latitude: node.latitude, longitude: node.longitude }}
            radius={node.geofence_radius_meters}
            strokeColor={colors.green}
            fillColor="rgba(0,135,81,0.18)"
            strokeWidth={2}
          />
        ) : null}
        {nodeHasGeofence ? (
          <Marker
            coordinate={{ latitude: node.latitude, longitude: node.longitude }}
            title={node.node_name}
          />
        ) : null}
        {pin ? <Marker coordinate={pin} pinColor={colors.blue} title="You" /> : null}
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
        ) : node && !nodeHasGeofence ? (
          <Text style={styles.warn}>Nearest node ({node.node_name}) has no geofence set yet.</Text>
        ) : node && nodeHasGeofence ? (
          <Text style={ready ? styles.riders : styles.warn}>
            You are {Math.round(node.distance_meters)}m from {node.node_name}
            {ready ? ' — inside the geofence' : ' — outside the geofence'}
          </Text>
        ) : outsideNode ? (
          <Text style={styles.warn}>No active service node found near this point.</Text>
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
