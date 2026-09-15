import { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, Pressable, ScrollView } from 'react-native';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import {
  colors,
  radius,
  ORDER_STATUSES,
  TERMINAL_ORDER_STATUSES,
  ORDER_STATUS_LABELS,
  isActiveDelivery,
} from '@nodelink/shared';
import { supabase } from '../../lib/supabaseClient';
import { getRoutePolyline } from '../../lib/placesProxy';
import CallButton from '../../components/CallButton';
import Icon from '../../components/Icon';

// Nigeria-wide first paint, same rationale as pickup.js — never a specific
// city, replaced the moment an order is selected and the camera fits its route.
const NIGERIA_WIDE_REGION = {
  latitude: 9.082,
  longitude: 8.6753,
  latitudeDelta: 8,
  longitudeDelta: 8,
};

// orders has RLS scoping it to the customer's own orders (`customer_id =
// auth.uid()`), read directly with the app's authed session — see
// DEVELOPMENT.md → "Orders". The anon grant was revoked in portal 0035.
//
// `reference` (`NL-XXXXXXXXXX`, unique/not-null, existing rows backfilled) was
// restored in portal migration 0035 — it's the human-facing order id now,
// shown in place of the masked UUID.
const ORDER_COLUMNS =
  'id, reference, status, assigned_rider_id, pickup_label, pickup_lat, pickup_lng, dropoff_label, dropoff_lat, dropoff_lng, created_at';

// Fallback only — `reference` is not-null on the live schema, but a row read
// before 0035's backfill (or a schema hiccup) shouldn't render blank. First
// UUID group, upper-cased: "37D91B16" out of "37d91b16-8f52-…".
function maskOrderId(id) {
  const str = String(id ?? '');
  return `Order ${(str.split('-')[0] || str.slice(0, 8)).toUpperCase()}`;
}

// The first one or two comma-separated parts of the dropoff address —
// "92 Bimbo Akintola, Utako" out of the full geocoded string — so the row
// stays one line and the recognisable bit is what shows.
function maskDropoff(label) {
  if (!label) return null;
  const parts = String(label)
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.slice(0, 2).join(', ') || null;
}

function orderLabel(order) {
  const id = order.reference || maskOrderId(order.id);
  const where = maskDropoff(order.dropoff_label);
  return where ? `${id} · ${where}` : id;
}

// "9 Sep 2026" — the day the order was placed.
function formatCreated(iso) {
  if (!iso) return null;
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return null;
  }
}

export default function TrackOrderScreen() {
  const { orderId: initialOrderId } = useLocalSearchParams();
  const router = useRouter();
  const mapRef = useRef(null);

  const [orders, setOrders] = useState([]);
  const [loadingOrders, setLoadingOrders] = useState(true);
  const [ordersError, setOrdersError] = useState(null);
  const [selectedId, setSelectedId] = useState(initialOrderId ?? null);
  const [pickerOpen, setPickerOpen] = useState(false);

  const [routeCoords, setRouteCoords] = useState([]);
  const [routeIsFallback, setRouteIsFallback] = useState(false);

  // Load the customer's orders once. Realtime subscription still not wired
  // (see DEVELOPMENT.md) — reopen the screen to refresh.
  useEffect(() => {
    let cancelled = false;
    setLoadingOrders(true);

    supabase
      .from('orders')
      .select(ORDER_COLUMNS)
      .order('created_at', { ascending: false })
      .limit(50)
      .then(({ data, error }) => {
        if (cancelled) return;
        setLoadingOrders(false);
        if (error) {
          setOrdersError('Could not load your orders.');
          return;
        }
        const rows = data ?? [];
        setOrders(rows);
        setSelectedId((current) => current ?? rows[0]?.id ?? null);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const selected = useMemo(
    () => orders.find((o) => o.id === selectedId) ?? null,
    [orders, selectedId]
  );

  const hasRoutePoints =
    selected &&
    selected.pickup_lat != null &&
    selected.pickup_lng != null &&
    selected.dropoff_lat != null &&
    selected.dropoff_lng != null;

  // Fetch the road-following route for the selected order. Start with the
  // straight pickup→dropoff line so the map always shows *something*, then
  // upgrade to the real routed polyline when directions comes back.
  useEffect(() => {
    if (!hasRoutePoints) {
      setRouteCoords([]);
      setRouteIsFallback(false);
      return;
    }

    let cancelled = false;
    const straight = [
      { latitude: selected.pickup_lat, longitude: selected.pickup_lng },
      { latitude: selected.dropoff_lat, longitude: selected.dropoff_lng },
    ];
    setRouteCoords(straight);
    setRouteIsFallback(true);

    getRoutePolyline(
      selected.pickup_lat,
      selected.pickup_lng,
      selected.dropoff_lat,
      selected.dropoff_lng
    ).then(({ coordinates, error }) => {
      if (cancelled) return;
      if (error || coordinates.length < 2) return; // keep the straight-line fallback
      setRouteCoords(coordinates);
      setRouteIsFallback(false);
    });

    return () => {
      cancelled = true;
    };
  }, [hasRoutePoints, selected]);

  // Fit the camera to the whole route whenever it changes.
  useEffect(() => {
    if (routeCoords.length < 2 || !mapRef.current) return;
    mapRef.current.fitToCoordinates(routeCoords, {
      edgePadding: { top: 64, right: 48, bottom: 64, left: 48 },
      animated: true,
    });
  }, [routeCoords]);

  const status = selected?.status ?? null;
  const isTerminal = TERMINAL_ORDER_STATUSES.includes(status);
  const currentIndex = status && !isTerminal ? ORDER_STATUSES.indexOf(status) : -1;

  return (
    <View style={styles.wrap}>
      <Stack.Screen options={{ title: 'Track' }} />

      <View style={styles.pickerWrap}>
        <Pressable
          style={styles.pickerButton}
          onPress={() => setPickerOpen((open) => !open)}
          disabled={loadingOrders || orders.length === 0}
        >
          <Text style={styles.pickerLabel} numberOfLines={1}>
            {loadingOrders
              ? 'Loading orders…'
              : orders.length === 0
                ? 'No orders yet'
                : selected
                  ? orderLabel(selected)
                  : 'Select an order'}
          </Text>
          {orders.length > 0 ? (
            <Text style={styles.pickerChevron}>{pickerOpen ? '▲' : '▼'}</Text>
          ) : null}
        </Pressable>

        {pickerOpen ? (
          <View style={styles.pickerList}>
            <ScrollView style={styles.pickerScroll} keyboardShouldPersistTaps="handled">
              {orders.map((order) => (
                <Pressable
                  key={order.id}
                  style={[styles.pickerRow, order.id === selectedId && styles.pickerRowActive]}
                  onPress={() => {
                    setSelectedId(order.id);
                    setPickerOpen(false);
                  }}
                >
                  <Text style={styles.pickerRowText} numberOfLines={1}>
                    {orderLabel(order)}
                  </Text>
                  <Text style={styles.pickerRowSub}>
                    {ORDER_STATUS_LABELS[order.status] ?? order.status}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        ) : null}
      </View>

      <MapView
        ref={mapRef}
        style={styles.map}
        provider={PROVIDER_GOOGLE}
        initialRegion={NIGERIA_WIDE_REGION}
      >
        {hasRoutePoints ? (
          <>
            <Marker
              coordinate={{ latitude: selected.pickup_lat, longitude: selected.pickup_lng }}
              title="Pickup"
              description={selected.pickup_label}
              pinColor={colors.blue}
            />
            <Marker
              coordinate={{ latitude: selected.dropoff_lat, longitude: selected.dropoff_lng }}
              title="Dropoff"
              description={selected.dropoff_label}
              pinColor={colors.green}
            />
            {routeCoords.length >= 2 ? (
              <Polyline
                coordinates={routeCoords}
                strokeColor={colors.green}
                strokeWidth={4}
                {...(routeIsFallback ? { lineDashPattern: [8, 8] } : {})}
              />
            ) : null}
          </>
        ) : null}
      </MapView>

      <ScrollView style={styles.sheet} contentContainerStyle={styles.sheetContent}>
        {routeIsFallback && hasRoutePoints ? (
          <Text style={styles.routeNote}>
            Approximate straight-line route — live directions unavailable right now.
          </Text>
        ) : null}

        <View style={styles.banner}>
          <View style={[styles.live, isTerminal && styles.liveTerminal]} />
          <View style={styles.bannerCol}>
            <Text style={styles.liveText} numberOfLines={1}>
              {selected ? orderLabel(selected) : 'No order selected'}
            </Text>
            {selected?.created_at ? (
              <Text style={styles.bannerSub}>Created {formatCreated(selected.created_at)}</Text>
            ) : null}
          </View>
        </View>

        {loadingOrders ? <ActivityIndicator style={{ marginBottom: 16 }} /> : null}
        {ordersError ? <Text style={styles.errorText}>{ordersError}</Text> : null}
        {!loadingOrders && !ordersError && orders.length === 0 ? (
          <Text style={styles.emptyText}>
            Your orders will show up here once you send a package.
          </Text>
        ) : null}

        {/* Contact the rider — inline, above the timeline. Only while a rider
            is assigned and the delivery is active (the RPCs gate on this). */}
        {selected?.assigned_rider_id && isActiveDelivery(selected.status) ? (
          <View style={styles.contactRow}>
            <Pressable
              style={styles.contactBtn}
              onPress={() =>
                router.push({
                  pathname: '/(main)/rider-chat',
                  params: { orderId: selected.id },
                })
              }
            >
              <Icon name="chat" size={19} color={colors.green} />
              <Text style={styles.contactBtnText}>Message</Text>
            </Pressable>
            <CallButton order={selected} compact style={styles.contactBtn} />
          </View>
        ) : null}

        {selected && isTerminal ? (
          <View style={styles.terminalCard}>
            <Text style={styles.terminalText}>{ORDER_STATUS_LABELS[status]}</Text>
          </View>
        ) : selected ? (
          ORDER_STATUSES.map((s, i) => {
            const done = currentIndex >= 0 && i <= currentIndex;
            const on = s === status;
            return (
              <View key={s} style={styles.step}>
                <View style={[styles.rail, done && styles.railOn]} />
                <View style={[styles.dot, done && styles.dotOn, on && styles.dotCurrent]} />
                <Text style={[styles.label, on && styles.labelOn]}>{ORDER_STATUS_LABELS[s]}</Text>
              </View>
            );
          })
        ) : null}

        {selected?.assigned_rider_id && !isActiveDelivery(selected.status) ? (
          // Finished delivery — the transcript stays readable for 7 days
          // (portal 0037), then chat_open_rider_thread reports it's gone.
          <Pressable
            style={styles.riderChatBtn}
            onPress={() =>
              router.push({
                pathname: '/(main)/rider-chat',
                params: { orderId: selected.id, closed: '1' },
              })
            }
          >
            <Text style={[styles.riderChatText, styles.riderChatTextMuted]}>
              View conversation with rider
            </Text>
            <Text style={styles.riderChatChev}>›</Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.canvas },
  pickerWrap: { padding: 16, paddingBottom: 8, zIndex: 10 },
  pickerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.white,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  pickerLabel: { flex: 1, color: colors.charcoal, fontSize: 15, fontWeight: '600' },
  pickerChevron: { color: colors.muted, fontSize: 12 },
  pickerList: {
    marginTop: 6,
    backgroundColor: colors.white,
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  pickerScroll: { maxHeight: 240 },
  pickerRow: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  pickerRowActive: { backgroundColor: colors.canvas },
  pickerRowText: { color: colors.charcoal, fontSize: 15, fontWeight: '500' },
  pickerRowSub: { color: colors.muted, fontSize: 12, marginTop: 2 },
  map: { height: 300 },
  sheet: { flex: 1, backgroundColor: colors.canvas },
  sheetContent: { padding: 24 },
  routeNote: { color: colors.muted, fontSize: 13, marginBottom: 12, lineHeight: 18 },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.white,
    borderRadius: radius.md,
    padding: 12,
    marginBottom: 20,
  },
  bannerCol: { flex: 1 },
  live: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.blue },
  liveTerminal: { backgroundColor: colors.orange },
  liveText: { color: colors.blue, fontWeight: '600' },
  bannerSub: { color: colors.muted, fontSize: 13, marginTop: 2 },
  contactRow: { flexDirection: 'row', gap: 12, marginBottom: 20 },
  contactBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.white,
    borderRadius: radius.md,
    paddingVertical: 14,
  },
  contactBtnText: { color: colors.green, fontSize: 15, fontWeight: '700' },
  errorText: { color: colors.orange, marginBottom: 16 },
  emptyText: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  terminalCard: {
    backgroundColor: colors.white,
    borderRadius: radius.md,
    padding: 20,
    alignItems: 'center',
  },
  terminalText: { color: colors.orange, fontSize: 18, fontWeight: '700' },
  step: { flexDirection: 'row', alignItems: 'center', marginBottom: 20 },
  rail: {
    position: 'absolute',
    left: 6,
    top: 18,
    width: 2,
    height: 28,
    backgroundColor: colors.border,
  },
  railOn: { backgroundColor: colors.green },
  dot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: colors.border,
    marginRight: 12,
  },
  dotOn: { backgroundColor: colors.green },
  dotCurrent: { backgroundColor: colors.orange },
  label: { color: colors.muted, fontSize: 16 },
  labelOn: { color: colors.charcoal, fontWeight: '700' },
  riderChatBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.white,
    borderRadius: radius.md,
    paddingHorizontal: 16,
    paddingVertical: 16,
    marginTop: 4,
  },
  riderChatText: { flex: 1, color: colors.charcoal, fontSize: 15, fontWeight: '700' },
  riderChatTextMuted: { color: colors.muted, fontWeight: '600' },
  riderChatChev: { color: colors.muted, fontSize: 22, lineHeight: 22 },
});
