import { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, Pressable, ScrollView, Alert } from 'react-native';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import {
  colors,
  radius,
  ORDER_STATUSES,
  TERMINAL_ORDER_STATUSES,
  ORDER_STATUS_LABELS,
  isActiveDelivery,
  looksLikePhoneNumber,
} from '@nodelink/shared';
import { supabase } from '../../lib/supabaseClient';
import { getRoutePolyline } from '../../lib/placesProxy';
import { sendDeliveryPin, hasSentDeliveryPin } from '../../lib/deliveryPin';
import { cancelOrder, CANCELLABLE_ORDER_STATUSES } from '../../lib/orderCancel';
import { getRiderLocation, RIDER_LOCATION_POLL_MS } from '../../lib/riderLocation';
import { updateReceiverPhone } from '../../lib/orderReceiverPhone';
import { orderLabel, formatCreated } from '../../lib/orderFormatting';
import { useToast } from '../../lib/toast';
import Field from '../../components/Field';
import CallButton from '../../components/CallButton';
import Icon from '../../components/Icon';

// How often to retry match_rider_to_order for an unassigned order while this
// screen is open — same cadence as RIDER_LOCATION_POLL_MS, no cadence spec
// from the portal for this either.
const ORDER_MATCH_POLL_MS = 20000;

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
  'id, reference, status, assigned_rider_id, pickup_label, pickup_lat, pickup_lng, dropoff_label, dropoff_lat, dropoff_lng, receiver_phone, created_at';

export default function TrackOrderScreen() {
  const { orderId: initialOrderId } = useLocalSearchParams();
  const router = useRouter();
  const { showToast } = useToast();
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

  // Live rider location — polls order_rider_location while the order is
  // picked_up/in_transit (the RPC only returns a row in that window
  // anyway — no rider yet, or the delivery's over, both come back empty).
  // Poll interval is a default guess pending the portal confirming the
  // rider app's actual ping cadence — see
  // supabase/PORTAL_REQUEST_order_lifecycle_and_gps_tracking.md.
  const [riderLocation, setRiderLocation] = useState(null);

  useEffect(() => {
    const trackable = selected && ['picked_up', 'in_transit'].includes(selected.status);
    if (!trackable) {
      setRiderLocation(null);
      return;
    }

    let cancelled = false;
    async function poll() {
      const { location } = await getRiderLocation(selected.id);
      if (!cancelled) setRiderLocation(location);
    }
    poll();
    const interval = setInterval(poll, RIDER_LOCATION_POLL_MS);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [selected?.id, selected?.status]);

  const status = selected?.status ?? null;
  const isTerminal = TERMINAL_ORDER_STATUSES.includes(status);
  const currentIndex = status && !isTerminal ? ORDER_STATUSES.indexOf(status) : -1;

  // Retry rider matching while the order sits unassigned. match_rider_to_order
  // is otherwise only ever called once, right after create_order succeeds
  // (confirm-price.js) — if no rider was checked in at that exact moment,
  // nothing calls it again on its own, so an order can stay `created` forever
  // even after a rider checks in at the pickup node later. Safe to poll: the
  // RPC no-raises/no-ops when nobody's available (portal 0027, see
  // DEVELOPMENT.md → "Rider matching").
  useEffect(() => {
    if (!selected || selected.status !== 'created') return;

    let cancelled = false;
    async function retryMatch() {
      const { data, error } = await supabase.rpc('match_rider_to_order', {
        p_order_id: selected.id,
      });
      if (cancelled || error) return;
      const matched = Array.isArray(data) ? data[0] : data;
      if (matched?.assigned_rider_id) {
        setOrders((prev) => prev.map((o) => (o.id === matched.id ? { ...o, ...matched } : o)));
      }
    }

    const interval = setInterval(retryMatch, ORDER_MATCH_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [selected?.id, selected?.status]);

  // Delivery verification PIN (portal migration 0048) — sent manually by
  // the customer once the rider is `in_transit`, per product decision
  // (2026-09-14). Was auto-sent on screen visit until 2026-09-15; dropped
  // because that meant a portal-side bug in generate_delivery_pin could
  // surface as a failure on this screen for orders already `in_transit`
  // before the feature shipped, and sending only happened if the customer
  // opened this screen at the right time. See
  // supabase/PORTAL_REQUEST_delivery_pin_server_trigger.md — the real fix
  // is a portal-owned server-side trigger; this is the manual stopgap.
  // Keyed by order id, not a single flat value — the customer can switch
  // between multiple active orders in the picker above, each needing its
  // own status shown correctly, not whatever the last-touched order's was.
  // sendDeliveryPin() isn't idempotent — each call invalidates and re-sends
  // a fresh code, which is fine for an explicit tap but would be a
  // surprise if it fired on its own.
  const [pinStatusByOrder, setPinStatusByOrder] = useState({}); // { [orderId]: 'idle'|'sending'|'sent'|'error' }
  const [pinErrorByOrder, setPinErrorByOrder] = useState({});
  const pinCheckedForRef = useRef(new Set());

  async function fireDeliveryPin(orderId) {
    setPinStatusByOrder((m) => ({ ...m, [orderId]: 'sending' }));
    setPinErrorByOrder((m) => ({ ...m, [orderId]: null }));
    const { ok, error } = await sendDeliveryPin(orderId);
    setPinStatusByOrder((m) => ({ ...m, [orderId]: ok ? 'sent' : 'error' }));
    if (!ok) setPinErrorByOrder((m) => ({ ...m, [orderId]: error }));
  }

  // Only reflects whether a code was already sent from this device, so the
  // button below reads "Send" vs "Resend" — does not send anything itself.
  useEffect(() => {
    if (!selected || status !== 'in_transit') return;
    if (pinCheckedForRef.current.has(selected.id)) return; // already resolved this order this session
    pinCheckedForRef.current.add(selected.id);

    hasSentDeliveryPin(selected.id).then((already) => {
      if (already) {
        setPinStatusByOrder((m) => ({ ...m, [selected.id]: 'sent' }));
      }
    });
  }, [selected, status]);

  const pinStatus = selected ? (pinStatusByOrder[selected.id] ?? 'idle') : 'idle';
  const pinError = selected ? pinErrorByOrder[selected.id] : null;

  // Customer self-cancel (portal migration 0050, customer_cancel_order) —
  // only offered while the order is `created`/`assigned`, i.e. before the
  // rider has physically picked up. The RPC enforces this server-side too;
  // hiding the button once it can't succeed just avoids a pointless error.
  const [cancellingId, setCancellingId] = useState(null);
  const [cancelError, setCancelError] = useState(null);

  function confirmCancelOrder(orderId) {
    Alert.alert(
      'Cancel this order?',
      "Your rider will be unassigned and this can't be undone.",
      [
        { text: 'Keep order', style: 'cancel' },
        {
          text: 'Cancel order',
          style: 'destructive',
          onPress: async () => {
            setCancellingId(orderId);
            setCancelError(null);
            const { ok, error } = await cancelOrder(orderId);
            setCancellingId(null);
            if (!ok) {
              setCancelError(error);
              return;
            }
            setOrders((prev) =>
              prev.map((o) =>
                o.id === orderId ? { ...o, status: 'cancelled', assigned_rider_id: null } : o
              )
            );
          },
        },
      ]
    );
  }

  // Receiver phone — editable any time before the order finishes (portal
  // migration 0054, customer_update_receiver_phone). Uses TERMINAL_ORDER_STATUSES
  // (same as isTerminal below) rather than CANCELLABLE_ORDER_STATUSES — this
  // stays editable through picked_up/in_transit too, unlike cancellation.
  // Reissuing the PIN and pushing the rider on an actual change is entirely
  // server-side; nothing extra to do here beyond calling the RPC.
  const [editingPhoneId, setEditingPhoneId] = useState(null);
  const [phoneDraft, setPhoneDraft] = useState('');
  const [savingPhone, setSavingPhone] = useState(false);
  const [phoneError, setPhoneError] = useState(null);

  function startEditPhone(order) {
    setEditingPhoneId(order.id);
    setPhoneDraft(order.receiver_phone || '');
    setPhoneError(null);
  }

  async function saveReceiverPhone(orderId) {
    setSavingPhone(true);
    setPhoneError(null);
    const { ok, error } = await updateReceiverPhone(orderId, phoneDraft);
    setSavingPhone(false);
    if (!ok) {
      setPhoneError(error);
      return;
    }
    setOrders((prev) =>
      prev.map((o) => (o.id === orderId ? { ...o, receiver_phone: phoneDraft } : o))
    );
    setEditingPhoneId(null);
    showToast('Receiver phone updated');
  }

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
            {riderLocation ? (
              <Marker
                coordinate={{ latitude: riderLocation.lat, longitude: riderLocation.lng }}
                title="Your rider"
                description={riderLocation.isStale ? 'Location may be out of date' : undefined}
                pinColor={colors.orange}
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

        {riderLocation?.isStale ? (
          <Text style={styles.routeNote}>
            Your rider's location hasn't updated recently.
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

        {/* Customer self-cancel — before pickup only (see the comment above
            confirmCancelOrder). Deliberately its own row, not merged into
            contactRow above, since it's available even with no rider
            assigned yet (status `created`), unlike Message/Call. */}
        {selected && CANCELLABLE_ORDER_STATUSES.includes(selected.status) ? (
          <View style={{ marginBottom: 20 }}>
            <Pressable
              style={styles.cancelBtn}
              onPress={() => confirmCancelOrder(selected.id)}
              disabled={cancellingId === selected.id}
            >
              {cancellingId === selected.id ? (
                <ActivityIndicator size="small" color={colors.orange} />
              ) : (
                <Text style={styles.cancelBtnText}>Cancel order</Text>
              )}
            </Pressable>
            {cancelError ? <Text style={styles.pinTextError}>{cancelError}</Text> : null}
          </View>
        ) : null}

        {/* Receiver phone — editable through the whole active lifecycle
            (see the comment above startEditPhone), not just before pickup
            like cancellation. */}
        {selected && !isTerminal ? (
          <View style={styles.phoneCard}>
            <View style={styles.phoneRow}>
              <Text style={styles.phoneLabel}>Receiver phone</Text>
              {editingPhoneId !== selected.id ? (
                <Pressable onPress={() => startEditPhone(selected)} hitSlop={8}>
                  <Text style={styles.pinLink}>Edit</Text>
                </Pressable>
              ) : null}
            </View>
            {editingPhoneId === selected.id ? (
              <>
                <Field
                  placeholder="0802 000 0000"
                  keyboardType="phone-pad"
                  value={phoneDraft}
                  onChangeText={setPhoneDraft}
                  editable={!savingPhone}
                />
                {phoneError ? <Text style={styles.pinTextError}>{phoneError}</Text> : null}
                <View style={styles.phoneActions}>
                  <Pressable onPress={() => setEditingPhoneId(null)} disabled={savingPhone} hitSlop={8}>
                    <Text style={styles.phoneCancelText}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => saveReceiverPhone(selected.id)}
                    disabled={savingPhone || !looksLikePhoneNumber(phoneDraft)}
                    hitSlop={8}
                  >
                    {savingPhone ? (
                      <ActivityIndicator size="small" color={colors.blue} />
                    ) : (
                      <Text style={styles.pinLink}>Save</Text>
                    )}
                  </Pressable>
                </View>
              </>
            ) : (
              <Text style={styles.phoneValue}>{selected.receiver_phone || '—'}</Text>
            )}
          </View>
        ) : null}

        {/* Delivery verification PIN — only relevant once the rider is
            actually en route with the package (2026-09-14 product decision).
            Manual send/resend only — see the comment above the pin state
            hooks for why this isn't auto-fired on screen visit anymore. */}
        {selected && status === 'in_transit' ? (
          <View style={styles.pinCard}>
            {pinStatus === 'idle' ? (
              <>
                <Text style={styles.pinText}>
                  Send a verification code to{' '}
                  {selected.receiver_phone || 'the receiver'} — your rider will ask for it on
                  delivery.
                </Text>
                <Pressable onPress={() => fireDeliveryPin(selected.id)}>
                  <Text style={styles.pinLink}>Send verification code</Text>
                </Pressable>
              </>
            ) : pinStatus === 'sending' ? (
              <View style={styles.pinRow}>
                <ActivityIndicator size="small" color={colors.blue} />
                <Text style={styles.pinText}>Sending verification code…</Text>
              </View>
            ) : pinStatus === 'error' ? (
              <>
                <Text style={styles.pinTextError}>
                  {pinError || 'Could not send the verification code.'}
                </Text>
                <Pressable onPress={() => fireDeliveryPin(selected.id)}>
                  <Text style={styles.pinLink}>Try again</Text>
                </Pressable>
              </>
            ) : (
              <>
                <Text style={styles.pinText}>
                  A verification code was sent to{' '}
                  {selected.receiver_phone || 'the receiver'}. Your rider will ask for it on
                  delivery — don't share it with anyone else.
                </Text>
                <Pressable onPress={() => fireDeliveryPin(selected.id)}>
                  <Text style={styles.pinLink}>Resend code</Text>
                </Pressable>
              </>
            )}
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
  cancelBtn: {
    alignItems: 'center',
    backgroundColor: colors.white,
    borderRadius: radius.md,
    paddingVertical: 14,
  },
  cancelBtnText: { color: colors.orange, fontSize: 15, fontWeight: '700' },
  phoneCard: {
    backgroundColor: colors.white,
    borderRadius: radius.md,
    padding: 16,
    marginBottom: 20,
  },
  phoneRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  phoneLabel: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  phoneValue: { color: colors.charcoal, fontSize: 15, fontWeight: '600', marginTop: 4 },
  phoneActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 20,
    marginTop: 4,
  },
  phoneCancelText: { color: colors.muted, fontSize: 13, fontWeight: '600' },
  pinCard: {
    backgroundColor: colors.white,
    borderRadius: radius.md,
    padding: 16,
    marginBottom: 20,
  },
  pinRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  pinText: { color: colors.charcoal, fontSize: 13, lineHeight: 19 },
  pinTextError: { color: colors.orange, fontSize: 13, lineHeight: 19 },
  pinLink: { color: colors.blue, fontSize: 13, fontWeight: '700', marginTop: 8 },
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
