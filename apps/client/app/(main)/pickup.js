import { useState, useCallback, useRef, useEffect } from 'react';
import { View, Text, StyleSheet, Pressable, ActivityIndicator } from 'react-native';
import MapView, { Marker, Circle, PROVIDER_GOOGLE } from 'react-native-maps';
import * as Location from 'expo-location';
import { useRouter, Stack } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, elevation, typography } from '../../lib/theme';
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
        <View style={styles.dragHandle} />
        <View style={styles.sheetHeader}>
          <Text style={styles.title}>Pickup location</Text>
          <Text style={styles.hint}>Tap the map or use your GPS location</Text>
        </View>

        <View style={styles.actionsRow}>
          <Pressable
            style={({ pressed }) => [styles.pillBtn, pressed && styles.pillBtnPressed]}
            onPress={handleUseMyLocation}
            disabled={locating}
          >
            {locating ? (
              <ActivityIndicator size="small" color={colors.blue} />
            ) : (
              <>
                <Ionicons name="navigate" size={15} color={colors.blue} />
                <Text style={styles.pillBtnText}>Use my location</Text>
              </>
            )}
          </Pressable>

          <Pressable
            style={({ pressed }) => [styles.pillBtnSecondary, pressed && styles.pillBtnPressed]}
            onPress={() => router.push('/(main)/send-elsewhere')}
          >
            <Ionicons name="swap-horizontal" size={15} color={colors.charcoal} />
            <Text style={styles.pillBtnSecondaryText}>Send from elsewhere</Text>
          </Pressable>
        </View>

        <View style={styles.addressCard}>
          <View style={styles.addressIconWrap}>
            <Ionicons name="location" size={20} color={colors.blue} />
          </View>
          <View style={styles.addressTextCol}>
            <Text style={styles.addressLabel}>PICKUP POINT</Text>
            <Text style={styles.addr} numberOfLines={2}>
              {draft.pickupLabel || 'Drop a pin on the map'}
            </Text>
          </View>
        </View>

        {error ? <Text style={styles.error}>{error}</Text> : null}

        {/* Node status / geofence badge */}
        {checkingNode ? (
          <View style={[styles.statusBox, styles.statusBoxLoading]}>
            <ActivityIndicator size="small" color={colors.muted} />
            <Text style={styles.statusBoxText}>Checking nearest service node…</Text>
          </View>
        ) : node && !nodeHasGeofence ? (
          <View style={[styles.statusBox, styles.statusBoxWarning]}>
            <Ionicons name="alert-circle" size={16} color={colors.orange} />
            <Text style={styles.statusBoxWarningText}>
              Nearest node ({node.node_name}) has no active radius configured.
            </Text>
          </View>
        ) : node && nodeHasGeofence ? (
          <View style={[styles.statusBox, ready ? styles.statusBoxSuccess : styles.statusBoxWarning]}>
            <Ionicons
              name={ready ? 'checkmark-circle' : 'alert-circle'}
              size={16}
              color={ready ? colors.green : colors.orange}
            />
            <Text style={ready ? styles.statusBoxSuccessText : styles.statusBoxWarningText}>
              {ready
                ? `Inside ${node.node_name} (${Math.round(node.distance_meters)}m)`
                : `Outside ${node.node_name} (${Math.round(node.distance_meters)}m away)`}
            </Text>
          </View>
        ) : outsideNode ? (
          <View style={[styles.statusBox, styles.statusBoxWarning]}>
            <Ionicons name="alert-circle" size={16} color={colors.orange} />
            <Text style={styles.statusBoxWarningText}>No active service node found near this point.</Text>
          </View>
        ) : (
          <View style={[styles.statusBox, styles.statusBoxWarning]}>
            <Ionicons name="information-circle" size={16} color={colors.orange} />
            <Text style={styles.statusBoxWarningText}>Must be inside a service node to continue</Text>
          </View>
        )}

        {nodeHasGeofence && riderCount != null ? (
          <View style={[styles.riderBadge, riderCount > 0 ? styles.riderBadgeOn : styles.riderBadgeOff]}>
            <Ionicons
              name="bicycle"
              size={14}
              color={riderCount > 0 ? colors.green : colors.muted}
            />
            <Text style={riderCount > 0 ? styles.riderBadgeTextOn : styles.riderBadgeTextOff}>
              {ridersLabel(riderCount)}
            </Text>
          </View>
        ) : null}

        <Button
          label="Confirm pickup"
          disabled={!ready}
          onPress={() => setOptionSheetOpen(true)}
          style={styles.confirmBtn}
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
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    padding: 20,
    paddingBottom: 32,
    gap: 10,
    ...elevation.lg,
  },
  dragHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    alignSelf: 'center',
    marginBottom: 4,
  },
  sheetHeader: {
    marginBottom: 2,
  },
  title: { fontSize: 20, fontWeight: '700', color: colors.charcoal },
  hint: { color: colors.muted, fontSize: 13, marginTop: 2 },
  actionsRow: {
    flexDirection: 'row',
    gap: 8,
    marginVertical: 4,
  },
  pillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.softBlue,
    borderRadius: radius.full,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  pillBtnSecondary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.softGray,
    borderRadius: radius.full,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  pillBtnPressed: {
    opacity: 0.8,
  },
  pillBtnText: { color: colors.blue, fontSize: 13, fontWeight: '700' },
  pillBtnSecondaryText: { color: colors.charcoal, fontSize: 13, fontWeight: '600' },
  addressCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.bg,
    borderRadius: radius.md,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
  },
  addressIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.softBlue,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addressTextCol: { flex: 1 },
  addressLabel: { ...typography.micro, color: colors.muted, letterSpacing: 0.6 },
  addr: { color: colors.charcoal, fontSize: 14, fontWeight: '600', marginTop: 2 },
  error: { color: colors.orange, fontSize: 13 },
  statusBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.sm,
  },
  statusBoxLoading: { backgroundColor: colors.softGray },
  statusBoxSuccess: { backgroundColor: colors.softGreen },
  statusBoxWarning: { backgroundColor: colors.softOrange },
  statusBoxText: { color: colors.muted, fontSize: 13 },
  statusBoxSuccessText: { color: colors.green, fontSize: 13, fontWeight: '600' },
  statusBoxWarningText: { color: colors.orange, fontSize: 13, fontWeight: '600' },
  riderBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    borderRadius: radius.full,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  riderBadgeOn: { backgroundColor: colors.softGreen },
  riderBadgeOff: { backgroundColor: colors.softGray },
  riderBadgeTextOn: { color: colors.green, fontWeight: '600', fontSize: 12 },
  riderBadgeTextOff: { color: colors.muted, fontWeight: '500', fontSize: 12 },
  confirmBtn: { marginTop: 4 },
});
