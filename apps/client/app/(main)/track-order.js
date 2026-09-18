import { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, Pressable, ScrollView, Alert } from 'react-native';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  ORDER_STATUSES,
  TERMINAL_ORDER_STATUSES,
  ORDER_STATUS_LABELS,
  isActiveDelivery,
  looksLikePhoneNumber,
} from '@nodelink/shared';
import { colors, radius, elevation, typography } from '../../lib/theme';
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
import StatusPill from '../../components/StatusPill';
import DotLoader from '../../components/DotLoader';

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

const MILESTONE_META = {
  created: {
    icon: 'document-text',
    label: 'Order Placed',
    detail: 'Order received and matching with nearest node courier',
  },
  assigned: {
    icon: 'person',
    label: 'Rider Assigned',
    detail: 'Courier accepted and heading to pickup location',
  },
  picked_up: {
    icon: 'cube',
    label: 'Package Picked Up',
    detail: 'Package verified and secured in transit bag',
  },
  in_transit: {
    icon: 'bicycle',
    label: 'In Transit',
    detail: 'Courier en route to recipient destination',
  },
  delivered: {
    icon: 'checkmark-circle',
    label: 'Delivered',
    detail: 'Package handed over and recipient verified',
  },
};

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
          <View style={styles.pickerIcon}>
            <Ionicons name="cube-outline" size={18} color={colors.green} />
          </View>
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
            <Ionicons
              name={pickerOpen ? 'chevron-up' : 'chevron-down'}
              size={16}
              color={colors.muted}
            />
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
              <>
                <Polyline
                  coordinates={routeCoords}
                  strokeColor="rgba(16, 185, 129, 0.35)"
                  strokeWidth={8}
                  lineCap="round"
                  lineJoin="round"
                />
                <Polyline
                  coordinates={routeCoords}
                  strokeColor="#10B981"
                  strokeWidth={4.5}
                  lineCap="round"
                  lineJoin="round"
                />
              </>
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

      <ScrollView style={styles.sheet} contentContainerStyle={styles.sheetContent} showsVerticalScrollIndicator={false}>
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
          <View style={styles.bannerCol}>
            <View style={styles.bannerRefRow}>
              <Text style={styles.liveText} numberOfLines={1}>
                {selected ? orderLabel(selected) : 'No order selected'}
              </Text>
              {selected ? (
                <StatusPill
                  label={ORDER_STATUS_LABELS[status] || status}
                  variant={status === 'delivered' ? 'green' : isTerminal ? 'orange' : 'green'}
                  pulse={!isTerminal && status !== 'delivered'}
                  size="sm"
                />
              ) : null}
            </View>
            {selected?.created_at ? (
              <Text style={styles.bannerSub}>Placed {formatCreated(selected.created_at)}</Text>
            ) : null}
          </View>
        </View>

        {loadingOrders ? <DotLoader color={colors.green} size={8} style={{ marginBottom: 16 }} /> : null}
        {ordersError ? <Text style={styles.errorText}>{ordersError}</Text> : null}
        {!loadingOrders && !ordersError && orders.length === 0 ? (
          <Text style={styles.emptyText}>
            Your orders will show up here once you send a package.
          </Text>
        ) : null}

        {/* Contact the rider — inline action buttons */}
        {selected?.assigned_rider_id && isActiveDelivery(selected.status) ? (
          <View style={styles.contactRow}>
            <Pressable
              style={styles.contactBtnMessage}
              onPress={() =>
                router.push({
                  pathname: '/(main)/rider-chat',
                  params: {
                    orderId: selected.id,
                    orderStatus: selected.status,
                    closed: (selected.status === 'delivered' || !isActiveDelivery(selected.status)) ? '1' : '0',
                  },
                })
              }
            >
              <Ionicons name="chatbubble-ellipses" size={18} color={colors.green} />
              <Text style={styles.contactBtnTextMessage}>Message</Text>
            </Pressable>
            <CallButton order={selected} compact style={styles.contactBtnCall} />
          </View>
        ) : null}

        {/* Customer self-cancel — before pickup only */}
        {selected && CANCELLABLE_ORDER_STATUSES.includes(selected.status) ? (
          <View style={{ marginBottom: 16 }}>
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

        {/* Receiver phone */}
        {selected && !isTerminal ? (
          <View style={styles.phoneCard}>
            <View style={styles.phoneRow}>
              <View style={styles.cardHeaderLeft}>
                <Ionicons name="person-outline" size={16} color={colors.muted} />
                <Text style={styles.phoneLabel}>Receiver phone</Text>
              </View>
              {editingPhoneId !== selected.id ? (
                <Pressable onPress={() => startEditPhone(selected)} hitSlop={8} style={styles.editBtn}>
                  <Text style={styles.editBtnText}>Edit</Text>
                </Pressable>
              ) : null}
            </View>
            {editingPhoneId === selected.id ? (
              <View style={{ marginTop: 10 }}>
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
                    style={styles.saveBtn}
                  >
                    {savingPhone ? (
                      <ActivityIndicator size="small" color={colors.white} />
                    ) : (
                      <Text style={styles.saveBtnText}>Save</Text>
                    )}
                  </Pressable>
                </View>
              </View>
            ) : (
              <Text style={styles.phoneValue}>{selected.receiver_phone || '—'}</Text>
            )}
          </View>
        ) : null}

        {/* Delivery verification PIN */}
        {selected && status === 'in_transit' ? (
          <View style={styles.pinCard}>
            <View style={styles.pinHeader}>
              <View style={styles.pinShieldBadge}>
                <Ionicons name="shield-checkmark" size={16} color={colors.green} />
              </View>
              <Text style={styles.pinHeaderTitle}>Delivery Verification Code</Text>
            </View>
            {pinStatus === 'idle' ? (
              <>
                <Text style={styles.pinText}>
                  Send a 4-digit code to{' '}
                  <Text style={styles.boldText}>{selected.receiver_phone || 'the receiver'}</Text>. Your rider
                  will ask for it on delivery.
                </Text>
                <Pressable style={styles.pinActionBtn} onPress={() => fireDeliveryPin(selected.id)}>
                  <Text style={styles.pinActionBtnText}>Send verification code</Text>
                </Pressable>
              </>
            ) : pinStatus === 'sending' ? (
              <View style={styles.pinRow}>
                <ActivityIndicator size="small" color={colors.green} />
                <Text style={styles.pinText}>Sending verification code…</Text>
              </View>
            ) : pinStatus === 'error' ? (
              <>
                <Text style={styles.pinTextError}>
                  {pinError || 'Could not send the verification code.'}
                </Text>
                <Pressable style={styles.pinActionBtn} onPress={() => fireDeliveryPin(selected.id)}>
                  <Text style={styles.pinActionBtnText}>Try again</Text>
                </Pressable>
              </>
            ) : (
              <>
                <Text style={styles.pinText}>
                  A verification code was sent to{' '}
                  <Text style={styles.boldText}>{selected.receiver_phone || 'the receiver'}</Text>. Your rider
                  will ask for it on delivery.
                </Text>
                <Pressable style={styles.pinResendBtn} onPress={() => fireDeliveryPin(selected.id)}>
                  <Ionicons name="refresh" size={14} color={colors.blue} />
                  <Text style={styles.pinLink}>Resend code</Text>
                </Pressable>
              </>
            )}
          </View>
        ) : null}

        {selected && isTerminal ? (
          <View style={styles.terminalCard}>
            <Ionicons name="information-circle" size={24} color={colors.orange} />
            <Text style={styles.terminalText}>{ORDER_STATUS_LABELS[status]}</Text>
          </View>
        ) : selected ? (
          <View style={styles.timelineCard}>
            <View style={styles.timelineHeader}>
              <Text style={styles.timelineTitle}>TRIP PROGRESS</Text>
              <StatusPill
                label={ORDER_STATUS_LABELS[status] || status}
                variant={status === 'delivered' ? 'green' : 'orange'}
                pulse={status !== 'delivered'}
                size="sm"
              />
            </View>

            {/* Clean horizontal milestone stepper matching rider OrderStepper */}
            <View style={styles.stepperRow}>
              {['assigned', 'picked_up', 'in_transit', 'delivered'].map((stepKey, idx, arr) => {
                const stepOrder = ['created', 'assigned', 'picked_up', 'in_transit', 'delivered'];
                const stepIdx = stepOrder.indexOf(stepKey);
                const isDelivered = status === 'delivered';
                const done = isDelivered ? true : currentIndex > stepIdx;
                const isCurrent = !isDelivered && currentIndex === stepIdx;
                const isLast = idx === arr.length - 1;
                const labels = {
                  assigned: 'Accepted',
                  picked_up: 'Picked Up',
                  in_transit: 'In Transit',
                  delivered: 'Delivered',
                };
                return (
                  <View key={stepKey} style={styles.stepperStep}>
                    <View style={styles.stepperCol}>
                      <View
                        style={[
                          styles.stepperCircle,
                          done && styles.stepperCircleDone,
                          isCurrent && styles.stepperCircleCurrent,
                        ]}
                      >
                        {done ? (
                          <Ionicons name="checkmark" size={11} color="#FFFFFF" />
                        ) : isCurrent ? (
                          <View style={styles.stepperDot} />
                        ) : null}
                      </View>
                      <Text
                        style={[
                          styles.stepperLabel,
                          (done || isCurrent) && styles.stepperLabelActive,
                          isCurrent && styles.stepperLabelCurrent,
                        ]}
                        numberOfLines={1}
                      >
                        {labels[stepKey]}
                      </Text>
                    </View>
                    {!isLast && (
                      <View
                        style={[styles.stepperLine, (done || isCurrent) && styles.stepperLineDone]}
                      />
                    )}
                  </View>
                );
              })}
            </View>

            {/* Active milestone callout */}
            {MILESTONE_META[status]?.detail ? (
              <View style={styles.activeMilestoneBox}>
                <Ionicons
                  name={MILESTONE_META[status]?.icon || 'information-circle'}
                  size={15}
                  color={colors.green}
                />
                <Text style={styles.activeMilestoneText}>
                  {MILESTONE_META[status].detail}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}

        {selected?.assigned_rider_id && !isActiveDelivery(selected.status) ? (
          <Pressable
            style={styles.riderChatBtn}
            onPress={() =>
              router.push({
                pathname: '/(main)/rider-chat',
                params: {
                  orderId: selected.id,
                  orderStatus: selected.status,
                  closed: '1',
                },
              })
            }
          >
            <Ionicons name="chatbubbles-outline" size={18} color={colors.muted} />
            <Text style={[styles.riderChatText, styles.riderChatTextMuted]}>
              View conversation with rider
            </Text>
            <Ionicons name="chevron-forward" size={18} color={colors.muted} />
          </Pressable>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.bg },
  pickerWrap: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    zIndex: 10,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  pickerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.bg,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pickerIcon: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.softGreen,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickerLabel: { flex: 1, color: colors.charcoal, fontSize: 14, fontWeight: '700' },
  pickerList: {
    marginTop: 6,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
    ...elevation.md,
  },
  pickerScroll: { maxHeight: 240 },
  pickerRow: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  pickerRowActive: { backgroundColor: colors.softGreen },
  pickerRowText: { color: colors.charcoal, fontSize: 14, fontWeight: '600' },
  pickerRowSub: { color: colors.muted, fontSize: 12, marginTop: 2 },
  map: { height: 260 },
  sheet: { flex: 1, backgroundColor: colors.bg },
  sheetContent: { padding: 16, paddingBottom: 40 },
  routeNote: {
    color: colors.muted,
    fontSize: 12,
    marginBottom: 10,
    lineHeight: 16,
    backgroundColor: colors.softGray,
    padding: 8,
    borderRadius: radius.sm,
  },
  banner: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: '#0F172A',
    shadowOpacity: 0.04,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  bannerCol: { flex: 1 },
  bannerRefRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  liveText: { color: colors.charcoal, fontSize: 16, fontWeight: '800', flex: 1 },
  bannerSub: { color: colors.muted, fontSize: 12, marginTop: 4, fontWeight: '500' },
  contactRow: { flexDirection: 'row', gap: 10, marginBottom: 14 },
  contactBtnMessage: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#F0FDF4',
    borderRadius: radius.full,
    paddingVertical: 13,
    borderWidth: 1,
    borderColor: '#86EFAC',
  },
  contactBtnTextMessage: { color: '#16A34A', fontSize: 14, fontWeight: '700' },
  contactBtnCall: {
    flex: 1,
    backgroundColor: '#EFF6FF',
    borderRadius: radius.full,
    paddingVertical: 13,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  cancelBtn: {
    alignItems: 'center',
    backgroundColor: '#FEECEC',
    borderRadius: radius.md,
    paddingVertical: 12,
  },
  cancelBtnText: { color: colors.danger, fontSize: 13, fontWeight: '700' },
  phoneCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: '#0F172A',
    shadowOpacity: 0.04,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  cardHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  phoneRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  phoneLabel: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  phoneValue: { color: colors.charcoal, fontSize: 15, fontWeight: '700', marginTop: 6 },
  editBtn: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.full,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  editBtnText: { color: colors.blue, fontSize: 11, fontWeight: '700' },
  phoneActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 16,
    marginTop: 8,
  },
  phoneCancelText: { color: colors.muted, fontSize: 13, fontWeight: '600' },
  saveBtn: {
    backgroundColor: colors.blue,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.sm,
  },
  saveBtnText: { color: colors.white, fontSize: 13, fontWeight: '700' },
  pinCard: {
    backgroundColor: '#F0FDF4',
    borderRadius: radius.xl,
    padding: 18,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#86EFAC',
  },
  pinHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  pinShieldBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinHeaderTitle: {
    color: '#166534',
    fontSize: 14,
    fontWeight: '800',
  },
  pinRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  pinText: { color: colors.charcoal, fontSize: 13, lineHeight: 19 },
  boldText: { fontWeight: '700' },
  pinTextError: { color: colors.orange, fontSize: 13, lineHeight: 19, marginTop: 4 },
  pinActionBtn: {
    alignSelf: 'flex-start',
    backgroundColor: colors.green,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: radius.md,
    marginTop: 10,
  },
  pinActionBtnText: {
    color: colors.white,
    fontSize: 13,
    fontWeight: '700',
  },
  pinResendBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 8,
  },
  pinLink: { color: colors.blue, fontSize: 13, fontWeight: '700' },
  errorText: { color: colors.orange, marginBottom: 16 },
  emptyText: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  terminalCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 20,
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: colors.borderLight,
    ...elevation.sm,
  },
  terminalText: { color: colors.orange, fontSize: 16, fontWeight: '700' },
  timelineCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: 20,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: '#0F172A',
    shadowOpacity: 0.04,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  timelineHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  timelineTitle: {
    color: colors.muted,
    ...typography.label,
    fontSize: 11,
    letterSpacing: 0.8,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 8,
    marginBottom: 8,
  },
  stepperStep: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-start',
    position: 'relative',
  },
  stepperCol: {
    alignItems: 'center',
    width: '100%',
  },
  stepperCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperCircleDone: {
    backgroundColor: '#10B981',
    borderColor: '#10B981',
  },
  stepperCircleCurrent: {
    borderColor: colors.orange,
    backgroundColor: '#FFFFFF',
  },
  stepperDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.orange,
  },
  stepperLabel: {
    marginTop: 4,
    fontSize: 10,
    fontWeight: '600',
    color: '#94A3B8',
    textAlign: 'center',
  },
  stepperLabelActive: {
    color: colors.charcoal,
    fontWeight: '700',
  },
  stepperLabelCurrent: {
    color: colors.orange,
    fontWeight: '700',
  },
  stepperLine: {
    position: 'absolute',
    top: 10,
    left: '52%',
    right: -4,
    height: 2,
    backgroundColor: '#E2E8F0',
  },
  stepperLineDone: {
    backgroundColor: '#10B981',
  },
  activeMilestoneBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#DCFCE7',
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 12,
  },
  activeMilestoneText: {
    color: '#166534',
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
    flex: 1,
  },
  step: { flexDirection: 'row', alignItems: 'flex-start', position: 'relative', marginBottom: 20 },
  stepActive: {
    backgroundColor: 'transparent',
  },
  stepTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  activePill: {
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radius.full,
  },
  activePillText: {
    color: '#EA580C',
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  rail: {
    position: 'absolute',
    left: 10,
    top: 22,
    width: 2,
    bottom: -16,
    backgroundColor: colors.border,
  },
  railOn: { backgroundColor: colors.green },
  dotSlot: {
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  dotDone: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotCurrentOuter: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#F0FDF4',
    borderWidth: 2,
    borderColor: '#86EFAC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotCurrentInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.green,
  },
  dotPending: {
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  stepInfo: {
    flex: 1,
    paddingTop: 1,
  },
  label: { color: colors.muted, fontSize: 15, fontWeight: '600' },
  labelOn: { color: colors.charcoal, fontWeight: '800' },
  labelDone: { color: colors.charcoal, fontWeight: '700' },
  stepDetail: {
    color: colors.muted,
    fontSize: 12,
    marginTop: 2,
    lineHeight: 16,
    fontWeight: '500',
  },
  stepDetailDone: {
    color: '#64748B',
  },
  riderChatBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    marginTop: 8,
    shadowColor: '#0F172A',
    shadowOpacity: 0.04,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  riderChatText: { flex: 1, color: colors.charcoal, fontSize: 14, fontWeight: '700' },
  riderChatTextMuted: { color: colors.muted },
});
