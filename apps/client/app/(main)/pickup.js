import { useState, useCallback, useRef, useEffect } from 'react';
import { View, Text, StyleSheet, Pressable, ActivityIndicator, ScrollView, useWindowDimensions, AppState } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import MapView, { Marker, Circle, PROVIDER_GOOGLE } from 'react-native-maps';
import * as Location from 'expo-location';
import { useRouter, Stack, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, radius, elevation, typography } from '../../lib/theme';
import Button from '../../components/Button';
import StatusPill from '../../components/StatusPill';
import { courierCounts, courierIcon, courierPillLabel } from '../../lib/courierCount';
import DeliveryOptionSheet from '../../components/DeliveryOptionSheet';
import PickupLabelModal from '../../components/PickupLabelModal';
import { useOrderDraft } from '../../lib/orderDraft';
import { supabase } from '../../lib/supabaseClient';
import { resolvePickupLabel } from '../../lib/pickupLabel';
import NodeRequestButton from '../../components/NodeRequestButton';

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

// The map zooms out to show the pin AND the nearest node (with its zone)
// whenever that node is within this distance, so a customer just outside a
// zone can see where it is, like the rider home screen. Farther than this,
// the map stays on the pin rather than zooming out across the city.
const MAX_FRAMED_NODE_DISTANCE_M = 30000;
// The app-review demo node's geofence covers the whole globe (portal 0100);
// a circle that size doesn't render, and framing it would zoom out to the
// planet. Drawing/framing only — the geofence check is server-side.
const MAX_DRAWN_RADIUS_M = 50000;
// How often the node's courier count is re-read while this screen is open.
const COURIER_REFRESH_MS = 20000;

export default function PickupScreen() {
  const router = useRouter();
  const { draft, patch } = useOrderDraft();
  const mapRef = useRef(null);
  const [mapReady, setMapReady] = useState(false);
  const [pin, setPin] = useState(null);
  const [node, setNode] = useState(null); // last nearby_service_node() result, for drawing the circle
  const [couriers, setCouriers] = useState(null); // node row with rider/bike/nodesend counts
  const [locating, setLocating] = useState(false);
  const [checkingNode, setCheckingNode] = useState(false);
  const [optionSheetOpen, setOptionSheetOpen] = useState(false);
  const [labelEditorOpen, setLabelEditorOpen] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null); // e.g. "using your business address"
  // Map is full screen with the sheet floating over it (mirrors the rider
  // home screen). The sheet can collapse to a pill to reveal the whole map.
  const [sheetMinimized, setSheetMinimized] = useState(false);
  const [sheetHeight, setSheetHeight] = useState(0);
  const { height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const sheetMaxHeight = Math.round(windowHeight * 0.55);

  // Always start from where the customer is right now: as soon as the map's
  // ready, run the same search as the "Use my location" button. Neither the
  // saved business address nor the last order's pickup is used as a default —
  // a customer who has moved (say Abuja to Lagos) was being shown their old
  // node. The business address is only the fallback when GPS can't be used
  // (see fallbackToBusinessAddress below). Runs once per screen visit (autoSearchedRef), so a pin dropped by
  // hand afterwards isn't overridden by this effect re-firing.
  const autoSearchedRef = useRef(false);

  useEffect(() => {
    if (!mapReady || autoSearchedRef.current) return;
    autoSearchedRef.current = true;
    // Drop whatever pickup an earlier visit left in the draft, so the old node
    // isn't shown (or submitted) while the GPS fix is still coming in.
    patch({ pickupLabel: '', pickupLat: null, pickupLng: null, nodeId: null, nodeName: '', nodeLat: null, nodeLng: null });
    handleUseMyLocation();
    // Deliberately once per visit — not re-run when patch/handleUseMyLocation change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady]);

  const applyPoint = useCallback(
    // presetLabel: skip reverse geocoding when the label is already known
    // (e.g. the customer's saved business address text).
    // accuracyMeters: GPS accuracy when the point came from a location fix.
    async (latitude, longitude, presetLabel, accuracyMeters) => {
      setPin({ latitude, longitude });
      mapRef.current?.animateToRegion(
        { latitude, longitude, latitudeDelta: 0.01, longitudeDelta: 0.01 },
        400
      );
      setError(null);
      setCheckingNode(true);

      // Best-effort — keeps the coordinate label when nothing resolves. Worded
      // as "Near …" unless the named place is right at the pin (lib/pickupLabel.js).
      // Started now but awaited after the node lookup, so the map zooms to the
      // node without first waiting on reverse geocoding.
      const labelPromise = presetLabel
        ? Promise.resolve(presetLabel)
        : resolvePickupLabel(latitude, longitude, accuracyMeters).catch(() => null);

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
        const label = (await labelPromise) || `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;
        setError('Could not check service nodes. Check your connection and try again.');
        setNode(null);
        setCouriers(null);
        patch({ pickupLabel: label, pickupLat: latitude, pickupLng: longitude, nodeId: null, nodeName: null, nodeLat: null, nodeLng: null });
        return;
      }

      // PostgREST returns an array for any `returns table(...)` function,
      // even a single-row one. Unwrap defensively either way.
      const found = Array.isArray(data) ? data[0] : data;

      setNode(found ?? null);

      // Zoom so the pin, the node and its whole zone are on screen, whether
      // the pin is inside the zone or not. Was gated on the pin being within
      // 2 km of the node centre, so anyone a little outside a zone (or deep
      // inside a big one) stayed zoomed on the pin with the node off-screen.
      if (
        found &&
        found.latitude != null &&
        found.longitude != null &&
        found.distance_meters <= MAX_FRAMED_NODE_DISTANCE_M
      ) {
        const r = found.geofence_radius_meters > MAX_DRAWN_RADIUS_M ? 0 : found.geofence_radius_meters || 0;
        const dLat = r / 111320;
        const dLng = r / (111320 * Math.cos((found.latitude * Math.PI) / 180));
        mapRef.current?.fitToCoordinates(
          [
            { latitude: found.latitude, longitude: found.longitude },
            { latitude: found.latitude + dLat, longitude: found.longitude },
            { latitude: found.latitude - dLat, longitude: found.longitude },
            { latitude: found.latitude, longitude: found.longitude + dLng },
            { latitude: found.latitude, longitude: found.longitude - dLng },
            { latitude, longitude },
          ],
          { edgePadding: { top: 60, right: 60, bottom: 60, left: 60 }, animated: true }
        );
      }

      const label = (await labelPromise) || `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;

      // service_nodes.latitude/longitude are nullable on the portal side
      // (a node can exist before its geofence is set) — within_geofence
      // can only be meaningfully true if the node actually has coordinates.
      const hasGeofence = found && found.latitude != null && found.longitude != null;
      const inside = hasGeofence && found.within_geofence;

      setCouriers(hasGeofence ? found : null);

      if (inside) {
        patch({
          pickupLabel: label,
          pickupLat: latitude,
          pickupLng: longitude,
          nodeId: found.node_id,
          nodeName: found.node_name,
          nodeLat: found.latitude,
          nodeLng: found.longitude,
        });
      } else {
        patch({
          pickupLabel: label,
          pickupLat: latitude,
          pickupLng: longitude,
          nodeId: null,
          nodeName: null,
          nodeLat: null,
          nodeLng: null,
        });
      }
    },
    [patch]
  );

  // Fallback for when GPS can't be used (permission denied, no fix): pick up
  // from the customer's saved business address instead. Returns false when
  // none is saved, so the caller can show its own error.
  const fallbackToBusinessAddress = useCallback(
    async (why) => {
      try {
        const { data } = await supabase.auth.getUser();
        const userId = data?.user?.id;
        if (!userId) return false;
        const { data: client } = await supabase
          .from('clients')
          .select('address, address_lat, address_lng')
          .eq('id', userId)
          .single();
        if (client?.address_lat == null || client?.address_lng == null) return false;
        await applyPoint(client.address_lat, client.address_lng, client.address || null);
        setNotice(`${why} Using your business address instead. You can also drop a pin on the map.`);
        return true;
      } catch {
        return false;
      }
    },
    [applyPoint]
  );

  const handleUseMyLocation = useCallback(async () => {
    setError(null);
    setNotice(null);
    setLocating(true);
    try {
      // Requested once up front on Home (lib/permissions.js) — just check
      // the current status here, never re-prompt mid-flow.
      const { status } = await Location.getForegroundPermissionsAsync();
      if (status !== 'granted') {
        if (!(await fallbackToBusinessAddress('Location permission denied.'))) {
          setError('Location permission denied. You can still drop a pin manually on the map.');
        }
        return;
      }
      let position;
      try {
        position = await Location.getCurrentPositionAsync({});
      } catch {
        if (!(await fallbackToBusinessAddress('Could not get your location.'))) {
          setError('Could not get your location. Try dropping a pin manually.');
        }
        return;
      }
      await applyPoint(position.coords.latitude, position.coords.longitude, null, position.coords.accuracy);
    } catch {
      setError('Could not get your location. Try dropping a pin manually.');
    } finally {
      setLocating(false);
    }
  }, [applyPoint, fallbackToBusinessAddress]);

  function handleMapPress(e) {
    setNotice(null);
    const { latitude, longitude } = e.nativeEvent.coordinate;
    applyPoint(latitude, longitude);
  }

  const ready = Boolean(draft.nodeId);

  // Keep "N couriers waiting" current while the customer is on this screen:
  // couriers check in and out all the time, and the count was only read when
  // the pin moved. Re-reads the same spot quietly, without moving the map or
  // touching the booking; only the counts on the node card change.
  const pinLat = pin?.latitude ?? null;
  const pinLng = pin?.longitude ?? null;
  const nodeId = node?.node_id ?? null;
  useFocusEffect(
    useCallback(() => {
      if (pinLat == null || pinLng == null || !nodeId) return undefined;
      let cancelled = false;
      const refresh = async () => {
        if (AppState.currentState !== 'active') return;
        const { data, error: rpcError } = await supabase.rpc('nearby_service_node', { p_lat: pinLat, p_lng: pinLng });
        if (cancelled || rpcError) return;
        const found = Array.isArray(data) ? data[0] : data;
        if (!found || found.node_id !== nodeId) return; // the spot changed hands: leave it to a pin move
        setNode(found);
        if (found.latitude != null && found.longitude != null) setCouriers(found);
      };
      const t = setInterval(refresh, COURIER_REFRESH_MS);
      const sub = AppState.addEventListener('change', (next) => {
        if (next === 'active') refresh();
      });
      return () => {
        cancelled = true;
        clearInterval(t);
        sub.remove();
      };
    }, [pinLat, pinLng, nodeId])
  );
  const outsideNode = Boolean(pin) && !checkingNode && !ready;
  const nodeHasGeofence = node && node.latitude != null && node.longitude != null;

  return (
    <View style={styles.wrap}>
      <Stack.Screen options={{ title: 'Pickup' }} />
      <MapView
        ref={mapRef}
        style={styles.map}
        // Keeps animateToRegion/centering on the part of the map that isn't
        // hidden behind the floating sheet.
        mapPadding={{ top: 0, right: 0, bottom: sheetHeight, left: 0 }}
        provider={PROVIDER_GOOGLE}
        initialRegion={NIGERIA_WIDE_REGION}
        onMapReady={() => setMapReady(true)}
        onPress={handleMapPress}
      >
        {nodeHasGeofence ? (
          <Circle
            center={{ latitude: node.latitude, longitude: node.longitude }}
            radius={Math.min(node.geofence_radius_meters, MAX_DRAWN_RADIUS_M)}
            strokeColor={colors.green}
            fillColor="rgba(0,135,81,0.18)"
            strokeWidth={2}
          />
        ) : null}
        {nodeHasGeofence ? (
          <Marker
            coordinate={{ latitude: node.latitude, longitude: node.longitude }}
            title={node.node_name}
            description="NodeLink Service Node"
            image={require('../../assets/pins/node-sm.png')}
            anchor={{ x: 0.5, y: 0.5 }}
            zIndex={5}
          />
        ) : null}
        {pin ? (
          <Marker
            coordinate={pin}
            title="Pickup point"
            description={draft.pickupLabel || 'Collect package here'}
            image={require('../../assets/pins/pickup-sm.png')}
            anchor={{ x: 0.5, y: 0.9 }}
            zIndex={10}
          />
        ) : null}
      </MapView>
      <View
        // Keyed so the pill and the full sheet are separate native views: restyling one
        // view between the two shapes left the restored sheet clipped to a blank panel.
        key={sheetMinimized ? 'pill' : 'sheet'}
        style={[styles.sheet, sheetMinimized && styles.sheetMin, sheetMinimized && { bottom: insets.bottom + 12 }]}
        onLayout={(e) => setSheetHeight(Math.round(e.nativeEvent.layout.height))}
      >
        {sheetMinimized ? (
          <Pressable
            style={styles.minimizedRow}
            onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            setSheetMinimized(false);
          }}
            accessibilityRole="button"
            accessibilityLabel="Expand pickup details"
          >
            <View style={styles.minimizedIconWrap}>
              {checkingNode ? (
                <ActivityIndicator size="small" color={colors.blue} />
              ) : (
                <Ionicons
                  name={ready ? 'checkmark-circle' : pin ? 'alert-circle' : 'location'}
                  size={20}
                  color={ready ? colors.green : pin ? colors.orange : colors.blue}
                />
              )}
            </View>
            <View style={styles.minimizedTextCol}>
              <Text style={styles.addressLabel}>PICKUP POINT</Text>
              <Text style={styles.addr} numberOfLines={1}>
                {draft.pickupLabel || 'Drop a pin on the map'}
              </Text>
            </View>
            <View style={styles.expandChevronCircle}>
              <Ionicons name="chevron-up" size={18} color="#10B981" />
            </View>
          </Pressable>
        ) : (
          <>
            <Pressable
              onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            setSheetMinimized(true);
          }}
              style={styles.handleArea}
              accessibilityRole="button"
              accessibilityLabel="Minimize pickup details to see full map"
            >
              <View style={styles.dragHandle} />
              <View style={styles.minimizeBtn}>
                <Ionicons name="chevron-down" size={18} color="#64748B" />
              </View>
            </Pressable>
            <ScrollView
              style={{ maxHeight: sheetMaxHeight, flexGrow: 0 }}
              contentContainerStyle={[styles.sheetContent, { paddingBottom: 8 }]}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
                <View style={styles.sheetHeader}>
                  <Text style={styles.title}>Pickup location</Text>
                  {/* Covered: say so here instead of a separate box, so the sheet
                      stays short. within_geofence reaches 300 m past the drawn
                      circle (portal 0141), so a covered pin can sit just outside it. */}
                  {ready && node ? (
                    <View style={styles.coveredRow}>
                      <Ionicons name="checkmark-circle" size={15} color={colors.green} />
                      <Text style={styles.coveredText} numberOfLines={1}>
                        Covered by {node.node_name}
                      </Text>
                    </View>
                  ) : (
                    <Text style={styles.hint}>Drop a pin on the map or use your GPS location</Text>
                  )}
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
                        <Text style={styles.pillBtnText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                          Use my location
                        </Text>
                      </>
                    )}
                  </Pressable>

                  <Pressable
                    style={({ pressed }) => [styles.pillBtnSecondary, pressed && styles.pillBtnPressed]}
                    onPress={() => router.push('/(main)/send-elsewhere')}
                  >
                    <Ionicons name="swap-horizontal" size={15} color={colors.charcoal} />
                    <Text style={styles.pillBtnSecondaryText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                      Send from elsewhere
                    </Text>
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
                  {/* The looked-up name can be the wrong place — let the sender put their own. */}
                  {pin && !checkingNode ? (
                    <Pressable
                      style={({ pressed }) => [styles.editLabelBtn, pressed && styles.pillBtnPressed]}
                      onPress={() => setLabelEditorOpen(true)}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel="Edit pickup point name"
                    >
                      <Ionicons name="pencil" size={14} color={colors.blue} />
                      <Text style={styles.editLabelText}>Edit</Text>
                    </Pressable>
                  ) : null}
                </View>
                {pin && !checkingNode ? (
                  <Text style={styles.labelHint}>Wrong name? Tap Edit to type the place or a nearby landmark.</Text>
                ) : null}

                {error ? <Text style={styles.error}>{error}</Text> : null}
                {notice ? <Text style={styles.notice}>{notice}</Text> : null}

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
                  ready ? null : (
                    <View style={[styles.statusBox, styles.statusBoxWarning]}>
                      <Ionicons name="alert-circle" size={16} color={colors.orange} />
                      <Text style={styles.statusBoxWarningText}>
                        Outside {node.node_name} ({Math.round(node.distance_meters)}m away)
                      </Text>
                    </View>
                  )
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

                {/* No node covers this spot: let the customer ask for one (portal 0178). */}
                {outsideNode && !error ? (
                  <NodeRequestButton
                    latitude={pin.latitude}
                    longitude={pin.longitude}
                    label={draft.pickupLabel}
                    onCovered={() => applyPoint(pin.latitude, pin.longitude, draft.pickupLabel)}
                    style={styles.nodeRequest}
                  />
                ) : null}

                {nodeHasGeofence && courierPillLabel(couriers) ? (
                  <StatusPill
                    label={courierPillLabel(couriers)}
                    variant={courierCounts(couriers).total > 0 ? 'green' : 'muted'}
                    pulse={courierCounts(couriers).total > 0}
                    icon={
                      <Ionicons
                        name={courierIcon(couriers)}
                        size={13}
                        color={courierCounts(couriers).total > 0 ? '#16A34A' : '#64748B'}
                      />
                    }
                  />
                ) : null}
            </ScrollView>
            {/* Pinned under the scroll so it's always on screen, however
                tall the sheet's contents get. */}
            <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
              <Button
                label="Confirm pickup"
                disabled={!ready}
                onPress={() => setOptionSheetOpen(true)}
              />
            </View>
          </>
        )}
      </View>

      <PickupLabelModal
        visible={labelEditorOpen}
        initialValue={draft.pickupLabel}
        onCancel={() => setLabelEditorOpen(false)}
        onSave={(text) => {
          patch({ pickupLabel: text });
          setLabelEditorOpen(false);
        }}
      />

      <DeliveryOptionSheet
        visible={optionSheetOpen}
        selected={draft.deliveryOption}
        onClose={() => setOptionSheetOpen(false)}
        onSelect={(option) => {
          patch({ deliveryOption: option });
          setOptionSheetOpen(false);
          router.push('/(main)/dropoff');
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  nodeRequest: { marginTop: 10 },
  wrap: { flex: 1, backgroundColor: colors.charcoal },
  map: { ...StyleSheet.absoluteFillObject },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 35,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    borderColor: colors.borderLight,
    shadowColor: '#0F172A',
    shadowOpacity: 0.08,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: -4 },
    elevation: 6,
  },
  sheetMin: {
    left: 16,
    right: 16,
    bottom: 12,
    borderRadius: 20,
    borderWidth: 1,
    borderLeftWidth: 4,
    borderLeftColor: '#10B981',
  },
  sheetContent: { paddingHorizontal: 22, paddingTop: 4, gap: 12 },
  handleArea: {
    alignItems: 'center',
    justifyContent: 'center',
    height: 36,
    marginTop: 8,
  },
  dragHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.borderStrong,
  },
  minimizeBtn: {
    position: 'absolute',
    right: 18,
    top: 4,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  minimizedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  minimizedIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  minimizedTextCol: { flex: 1 },
  expandChevronCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#ECFDF5',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  sheetHeader: {
    marginBottom: 2,
  },
  title: { fontSize: 20, fontWeight: '800', color: colors.charcoal, letterSpacing: -0.2 },
  hint: { color: colors.muted, fontSize: 13, marginTop: 2 },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginVertical: 2,
  },
  pillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexGrow: 1,
    flexShrink: 1,
    gap: 6,
    backgroundColor: '#EFF6FF',
    borderRadius: radius.full,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  pillBtnSecondary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexGrow: 1,
    flexShrink: 1,
    gap: 6,
    backgroundColor: '#F8FAFC',
    borderRadius: radius.full,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pillBtnPressed: {
    opacity: 0.8,
    transform: [{ scale: 0.98 }],
  },
  pillBtnText: { color: colors.blue, fontSize: 13, fontWeight: '700', flexShrink: 1 },
  pillBtnSecondaryText: { color: colors.charcoal, fontSize: 13, fontWeight: '600', flexShrink: 1 },
  addressCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: radius.lg,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
  },
  addressIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  addressTextCol: { flex: 1 },
  addressLabel: { ...typography.micro, color: colors.muted, letterSpacing: 0.6 },
  addr: { color: colors.charcoal, fontSize: 14, fontWeight: '700', marginTop: 2 },
  editLabelBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EFF6FF',
    borderRadius: radius.full,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  editLabelText: { color: colors.blue, fontSize: 12, fontWeight: '700' },
  labelHint: { color: colors.muted, fontSize: 12, marginTop: -6 },
  error: { color: colors.orange, fontSize: 13 },
  notice: { color: colors.muted, fontSize: 13 },
  statusBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  statusBoxLoading: { backgroundColor: '#F8FAFC', borderColor: colors.border },
  statusBoxWarning: { backgroundColor: '#FFF7ED', borderColor: '#FDBA74' },
  statusBoxText: { color: colors.muted, fontSize: 13, fontWeight: '500' },
  statusBoxWarningText: { color: '#EA580C', fontSize: 13, fontWeight: '700' },
  coveredRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 3 },
  coveredText: { flexShrink: 1, color: '#16A34A', fontSize: 13, fontWeight: '700' },
  footer: {
    paddingHorizontal: 22,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
    backgroundColor: colors.surface,
  },
});
