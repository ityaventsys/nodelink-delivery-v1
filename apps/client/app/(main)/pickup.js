import { useState, useCallback, useRef, useEffect } from 'react';
import { View, Text, StyleSheet, Pressable, ActivityIndicator } from 'react-native';
import MapView, { Marker, Circle, PROVIDER_GOOGLE } from 'react-native-maps';
import * as Location from 'expo-location';
import { useRouter, Stack } from 'expo-router';
import { colors, radius } from '@nodelink/shared';
import Button from '../../components/Button';
import DeliveryOptionSheet from '../../components/DeliveryOptionSheet';
import { useOrderDraft } from '../../lib/orderDraft';
import { supabase } from '../../lib/supabaseClient';
import { cargoRedirectFor } from '../../lib/deliveryOptions';

// Nigeria-wide fallback for the very first paint, before we know where the
// user actually is (permission not yet granted/resolved, or GPS still
// acquiring). Deliberately NOT a specific city — an earlier version of this
// hardcoded Port Harcourt, which meant anyone outside PH saw the map open
// hundreds of km from them. Replaced within moments by the auto-search
// effect below, which recenters AND runs the real geofence check — this
// fallback is only ever visible for a brief flash.
const NIGERIA_WIDE_REGION = {
  latitude: 9.082,
  longitude: 8.6753,
  latitudeDelta: 8,
  longitudeDelta: 8,
};

function ridersLabel(count) {
  if (count == null) return null;
  if (count <= 0) return 'No riders currently at this node';
  if (count === 1) return '1 rider waiting for packages';
  if (count >= 10) return '10+ riders waiting for packages';
  return `${count} riders waiting for packages`;
}

export default function PickupScreen() {
  const router = useRouter();
  const { draft, patch } = useOrderDraft();
  const mapRef = useRef(null);
  const [mapReady, setMapReady] = useState(false);
  const [pin, setPin] = useState(null);
  const [node, setNode] = useState(null); // last nearby_service_node() result, for drawing the circle
  const [riderCount, setRiderCount] = useState(null);
  const [locating, setLocating] = useState(false);
  const [checkingNode, setCheckingNode] = useState(false);
  const [optionSheetOpen, setOptionSheetOpen] = useState(false);
  const [error, setError] = useState(null);
  const [savedAddress, setSavedAddress] = useState(null); // client's saved business address, if any
  const [addressLookupDone, setAddressLookupDone] = useState(false);

  // The customer's saved business address is the default pickup point —
  // create_order sends it as-is unless they override the pin below for this
  // one order. Loaded once up front so the auto-search effect can prefer it
  // over GPS.
  useEffect(() => {
    supabase.auth.getUser().then(async ({ data }) => {
      const user = data?.user;
      if (!user?.id) {
        setAddressLookupDone(true);
        return;
      }
      const { data: client } = await supabase
        .from('clients')
        .select('address, address_lat, address_lng')
        .eq('id', user.id)
        .single();
      if (client?.address_lat != null && client?.address_lng != null) {
        setSavedAddress({
          label: client.address || null,
          latitude: client.address_lat,
          longitude: client.address_lng,
        });
      }
      setAddressLookupDone(true);
    });
  }, []);

  // Search automatically as soon as the map's ready and we have a position —
  // "Use my location" is now for re-searching after moving, not the only
  // way to start. Only runs once per screen visit (autoSearchedRef), so
  // walking away and tapping the button again doesn't get overridden by
  // this effect re-firing. Prefers the saved business address over GPS when
  // one's set (see savedAddress above); waits for that lookup to settle
  // first so it doesn't start a GPS search that immediately gets overridden
  // a moment later.
  const autoSearchedRef = useRef(false);

  useEffect(() => {
    if (!mapReady || !addressLookupDone || autoSearchedRef.current) return;
    autoSearchedRef.current = true;
    if (savedAddress) {
      applyPoint(savedAddress.latitude, savedAddress.longitude, savedAddress.label);
    } else {
      handleUseMyLocation();
    }
    // applyPoint/handleUseMyLocation are stable (useCallback below).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady, addressLookupDone, savedAddress]);

  const applyPoint = useCallback(
    // presetLabel: skip reverse geocoding when the label is already known
    // (e.g. the customer's saved business address text).
    async (latitude, longitude, presetLabel) => {
      setPin({ latitude, longitude });
      mapRef.current?.animateToRegion(
        { latitude, longitude, latitudeDelta: 0.01, longitudeDelta: 0.01 },
        400
      );
      setError(null);
      setCheckingNode(true);

      let label = presetLabel || `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;
      if (!presetLabel) {
        try {
          const [place] = await Location.reverseGeocodeAsync({ latitude, longitude });
          if (place) {
            label = [place.street, place.district || place.city].filter(Boolean).join(', ') || label;
          }
        } catch {
          // Reverse geocoding is best-effort — keep the coordinate label on failure.
        }
      }

      // Real portal data — see MOBILE_GEOFENCE_DISPLAY_GUIDE.md (historical
      // snapshot — verified against live calls, see DEVELOPMENT.md). Read-only,
      // doesn't check anyone in; just tells us the nearest node, whether this
      // point falls inside its geofence, and how many riders are checked in
      // (rider_count — folded into this same call, not a separate RPC; see
      // DEVELOPMENT.md for why the standalone count_riders_at_node was retired).
      const { data, error: rpcError } = await supabase.rpc('nearby_service_node', {
        p_lat: latitude,
        p_lng: longitude,
      });
      setCheckingNode(false);

      if (rpcError) {
        setError('Could not check service nodes. Check your connection and try again.');
        setNode(null);
        setRiderCount(null);
        patch({ pickupLabel: label, pickupLat: latitude, pickupLng: longitude, nodeId: null, nodeName: null });
        return;
      }

      // PostgREST returns an array for any `returns table(...)` function,
      // even a single-row one. Unwrap defensively either way.
      const found = Array.isArray(data) ? data[0] : data;

      setNode(found ?? null);

      // service_nodes.latitude/longitude are nullable on the portal side
      // (a node can exist before its geofence is set) — within_geofence
      // can only be meaningfully true if the node actually has coordinates.
      const hasGeofence = found && found.latitude != null && found.longitude != null;
      const inside = hasGeofence && found.within_geofence;

      setRiderCount(hasGeofence ? found.rider_count : null);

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
        <Pressable onPress={() => router.push('/(main)/send-elsewhere')}>
          <Text style={styles.remoteLink}>Not there? Send from elsewhere</Text>
        </Pressable>
        <Text style={styles.addr}>{draft.pickupLabel || 'No point selected yet'}</Text>
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {checkingNode ? (
          <Text style={styles.warn}>Checking service nodes…</Text>
        ) : node && !nodeHasGeofence ? (
          <Text style={styles.warn}>Nearest node ({node.node_name}) has no service node radius set yet.</Text>
        ) : node && nodeHasGeofence ? (
          <Text style={ready ? styles.riders : styles.warn}>
            You are {Math.round(node.distance_meters)}m from {node.node_name}
            {ready ? ' — inside the service node' : ' — outside the service node'}
          </Text>
        ) : outsideNode ? (
          <Text style={styles.warn}>No active service node found near this point.</Text>
        ) : (
          <Text style={styles.warn}>Must be inside a service node to continue</Text>
        )}
        {nodeHasGeofence && riderCount != null ? (
          <View style={[styles.riderBadge, riderCount > 0 ? styles.riderBadgeOn : styles.riderBadgeOff]}>
            <Text style={riderCount > 0 ? styles.riderBadgeTextOn : styles.riderBadgeTextOff}>
              {ridersLabel(riderCount)}
            </Text>
          </View>
        ) : null}
        <Button
          label="Confirm pickup"
          disabled={!ready}
          onPress={() => setOptionSheetOpen(true)}
        />
      </View>

      <DeliveryOptionSheet
        visible={optionSheetOpen}
        selected={draft.deliveryOption}
        onClose={() => setOptionSheetOpen(false)}
        onSelect={(option) => {
          patch({ deliveryOption: option });
          setOptionSheetOpen(false);
          router.push(cargoRedirectFor(option) || '/(main)/dropoff');
        }}
      />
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
  hint: { color: colors.muted, fontSize: 13 },
  remoteLink: { color: colors.blue, fontSize: 13, fontWeight: '600', marginTop: 4 },
  addr: { color: colors.charcoal, fontSize: 16, marginTop: 4 },
  error: { color: colors.orange, fontSize: 13 },
  riders: { color: colors.green, fontWeight: '600', marginBottom: 8 },
  riderBadge: {
    alignSelf: 'flex-start',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginTop: 2,
    marginBottom: 8,
  },
  riderBadgeOn: { backgroundColor: 'rgba(0,135,81,0.12)' },
  riderBadgeOff: { backgroundColor: colors.white },
  riderBadgeTextOn: { color: colors.green, fontWeight: '600', fontSize: 13 },
  riderBadgeTextOff: { color: colors.muted, fontWeight: '500', fontSize: 13 },
  warn: { color: colors.orange, marginBottom: 8 },
});
