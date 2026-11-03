import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, Pressable, ScrollView, Alert, Image, RefreshControl, useWindowDimensions, Animated, PanResponder, Share, Linking, AppState } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import MapView, { Marker, MarkerAnimated, Polyline, Circle, PROVIDER_GOOGLE } from 'react-native-maps';
import { useGlidingMarker } from '../../lib/useGlidingMarker';
import { useMarkerRedraw } from '../../lib/useMarkerRedraw';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import ViewShot from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import {
  ORDER_STATUSES,
  TERMINAL_ORDER_STATUSES,
  ORDER_STATUS_LABELS,
  isActiveDelivery,
  looksLikePhoneNumber,
  toNgPhone,
} from '@nodelink/shared';
import { colors, radius, elevation, typography } from '../../lib/theme';
import { supabase } from '../../lib/supabaseClient';
import { ORDER_COLUMNS } from '../../lib/orderColumns';
import { getRoutePolyline } from '../../lib/placesProxy';
import { cancelOrder, cancelNeedsReason, CANCELLABLE_ORDER_STATUSES } from '../../lib/orderCancel';
import { useOrderDraft } from '../../lib/orderDraft';
import { getRiderLocation, RIDER_LOCATION_POLL_MS } from '../../lib/riderLocation';
import { updateReceiverPhone } from '../../lib/orderReceiverPhone';
import { getOrderTrackingLink } from '../../lib/orderTracking';
import { orderLabel, orderNumber, formatCreated, formatTimeAgo, formatDateTime } from '../../lib/orderFormatting';
import { fetchAssignedRider } from '../../lib/calls';
import { onNetworkRestored } from '../../lib/network';
import { useToast } from '../../lib/toast';
import Field from '../../components/Field';
import CallButton from '../../components/CallButton';
import Icon from '../../components/Icon';
import StatusPill from '../../components/StatusPill';
import DotLoader from '../../components/DotLoader';
import RateRiderPrompt from '../../components/RateRiderPrompt';
import ChooseRiderPanel from '../../components/ChooseRiderPanel';
import FindingRiderCard from '../../components/FindingRiderCard';
import ConfirmingOrderCard from '../../components/ConfirmingOrderCard';
import InterstateOrderCard from '../../components/InterstateOrderCard';
import EtaBubble, { shortPlaceName } from '../../components/EtaBubble';
import { formatLagosClockTime } from '../../lib/deliveryOptions';
import { isHostHandled } from '../../lib/interstate';
import { cashToPayKobo, orderDiscountKobo } from '../../lib/rewards';
import ReturnPanel from '../../components/ReturnPanel';
import CashShortfallPanel from '../../components/CashShortfallPanel';
import PaymentCard from '../../components/PaymentCard';
import PhotoViewer from '../../components/PhotoViewer';
import SizeExtraCard from '../../components/SizeExtraCard';
import ReasonModal from '../../components/ReasonModal';
import ReportRiderSheet from '../../components/ReportRiderSheet';
import { useRiderChatUnread } from '../../lib/riderChatUnread';
import { extraForRiderLine, isAwaitingConfirmation, isManualMatching } from '../../lib/riderChoice';
import { playRiderArrivedChime, setTrackingOrderId } from '../../lib/riderArrived';
import { formatRiderRating } from '../../lib/ratings';

function naira(kobo) {
  if (kobo == null) return '—';
  return '₦' + Math.round(kobo / 100).toLocaleString('en-NG');
}

function getHaversineDistanceKm(lat1, lon1, lat2, lon2) {
  if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) return null;
  const R = 6371; // Earth radius in km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function getClientVehiclePin(vehicleType) {
  const t = String(vehicleType || '').toLowerCase().trim();
  if (t === 'nodesend' || t === 'van' || t === 'bus' || t === 'truck') {
    return require('../../assets/pins/van.png');
  }
  if (t === 'car' || t === 'sedan') {
    return require('../../assets/pins/car.png');
  }
  return require('../../assets/pins/rider.png');
}

// How often to retry match_rider_to_order for an unassigned order while this
// screen is open — same cadence as RIDER_LOCATION_POLL_MS, no cadence spec
// from the portal for this either.
const ORDER_MATCH_POLL_MS = 20000;
// A broadcast-only rider position (before pickup) older than this is shown
// as possibly out of date. The server uses 3 minutes for stored pings.
const BROADCAST_STALE_MS = 120000;
// Backstop re-read of the orders while one is active (Realtime pushes first).
const ORDER_REFRESH_MS = 15000;

// Nigeria-wide first paint, same rationale as pickup.js — never a specific
// city, replaced the moment an order is selected and the camera fits its route.
const NIGERIA_WIDE_REGION = {
  latitude: 9.082,
  longitude: 8.6753,
  latitudeDelta: 8,
  longitudeDelta: 8,
};

// Select full order details including package specs, price, vehicle type, and pickup verification photo
// Named columns only — `select('*')` on orders is denied since portal migration 0068.

// Columns the rider's GPS ping rewrites on every tick — not a "real" change.
const PING_ONLY_COLUMNS = new Set(['rider_last_lat', 'rider_last_lng', 'rider_last_ping_at', 'updated_at']);
const sameValue = (a, b) =>
  a === b || (typeof a === 'object' && a !== null && JSON.stringify(a) === JSON.stringify(b));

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
  const { orderId: initialOrderId, pay: payParam } = useLocalSearchParams();
  const router = useRouter();
  const { showToast } = useToast();
  const mapRef = useRef(null);

  const [orders, setOrders] = useState([]);
  const [loadingOrders, setLoadingOrders] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [ordersError, setOrdersError] = useState(null);
  const [selectedId, setSelectedId] = useState(initialOrderId ?? null);
  const [pickerOpen, setPickerOpen] = useState(false);
  // Bottom sheet: half-height by default, collapses to a compact pill so the
  // full-screen map is unobstructed (mirrors the rider home job card), and
  // now drags open to a near-full-screen view for reading everything at once.
  const [sheetMinimized, setSheetMinimized] = useState(false);
  const { height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const sheetMaxHeight = Math.round(windowHeight * 0.5);
  // Leaves a sliver of the map visible at the top so a fully-dragged-up sheet
  // still reads as a sheet, not a whole new screen.
  const sheetFullHeight = Math.round(windowHeight - insets.top - 16);

  // Animated height driving the drag gesture. A ref mirrors the live value
  // (via addListener) so the PanResponder handlers — created once — can read
  // "where is the sheet right now" without going through React state.
  const sheetHeightAnim = useRef(new Animated.Value(sheetMaxHeight)).current;
  const sheetHeightValue = useRef(sheetMaxHeight);
  const dragStartHeight = useRef(sheetMaxHeight);
  // Bounds refetched every render (cheap) so orientation/window changes don't
  // leave the gesture handlers reading stale sizes from the first render.
  const sheetBounds = useRef({ min: sheetMaxHeight * 0.65, max: sheetFullHeight, def: sheetMaxHeight });
  sheetBounds.current = { min: sheetMaxHeight * 0.65, max: sheetFullHeight, def: sheetMaxHeight };

  useEffect(() => {
    const id = sheetHeightAnim.addListener(({ value }) => {
      sheetHeightValue.current = value;
    });
    return () => sheetHeightAnim.removeListener(id);
  }, [sheetHeightAnim]);

  const snapSheetTo = useCallback(
    (height) => {
      Animated.spring(sheetHeightAnim, {
        toValue: height,
        useNativeDriver: false,
        bounciness: 4,
        speed: 14,
      }).start();
    },
    [sheetHeightAnim]
  );

  // Drag the handle up for full screen, down to shrink, or tap it (no real
  // movement) to collapse to the compact pill — same gesture area the
  // minimize button already used, now drag-aware too.
  const sheetPanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_evt, gesture) => Math.abs(gesture.dy) > 4,
      onPanResponderGrant: () => {
        dragStartHeight.current = sheetHeightValue.current;
        sheetHeightAnim.stopAnimation();
      },
      onPanResponderMove: (_evt, gesture) => {
        const { min, max } = sheetBounds.current;
        const next = dragStartHeight.current - gesture.dy;
        sheetHeightAnim.setValue(Math.min(Math.max(next, min), max));
      },
      onPanResponderRelease: (_evt, gesture) => {
        const { min, max, def } = sheetBounds.current;
        const moved = Math.abs(gesture.dy) > 6 || Math.abs(gesture.vy) > 0.15;
        if (!moved) {
          // A tap, not a drag — same behavior as the old minimize button.
          Haptics.selectionAsync().catch(() => {});
          setSheetMinimized(true);
          snapSheetTo(def);
          return;
        }
        Haptics.selectionAsync().catch(() => {});
        const current = sheetHeightValue.current;
        const midpoint = (def + max) / 2;
        if (gesture.vy < -0.4 || current > midpoint) {
          snapSheetTo(max);
        } else if (gesture.vy > 0.4 || current < def * 0.8) {
          setSheetMinimized(true);
          snapSheetTo(def);
        } else {
          snapSheetTo(def);
        }
      },
    })
  ).current;

  // Snapshot/share — captures the order details card as a PNG and hands it
  // to the OS share sheet (expo-sharing, not the RN Share API, since
  // Android's Share only reliably passes text — image files need a
  // FileProvider-backed share intent, which Sharing.shareAsync handles).
  const detailsCardShotRef = useRef(null);
  const [snapshotting, setSnapshotting] = useState(false);

  async function shareOrderDetailsSnapshot() {
    if (!detailsCardShotRef.current || snapshotting) return;
    setSnapshotting(true);
    try {
      const uri = await detailsCardShotRef.current.capture();
      const available = await Sharing.isAvailableAsync();
      if (!available) {
        showToast('Sharing is not available on this device');
        return;
      }
      await Sharing.shareAsync(uri, {
        mimeType: 'image/png',
        dialogTitle: 'Share order details',
      });
    } catch {
      showToast('Could not capture order details');
    } finally {
      setSnapshotting(false);
    }
  }

  // Public tracking link (PORTAL_SPEC_order_tracking_link.md) — a web page
  // for the sender/receiver who don't have the app. Cached per order id
  // since the token doesn't change once minted.
  const [trackingLinks, setTrackingLinks] = useState({});
  const [sharingTrackingLink, setSharingTrackingLink] = useState(false);

  async function resolveTrackingLink(order) {
    if (trackingLinks[order.id]) return trackingLinks[order.id];
    const url = await getOrderTrackingLink(order.id);
    if (url) setTrackingLinks((prev) => ({ ...prev, [order.id]: url }));
    return url;
  }

  async function shareTrackingLink() {
    if (!selected?.id || sharingTrackingLink) return;
    setSharingTrackingLink(true);
    try {
      const url = await resolveTrackingLink(selected);
      if (!url) throw new Error('Tracking link is not available yet.');
      await Share.share({
        message: `Track your NodeLink delivery ${orderNumber(selected)} live here: ${url}`,
      });
    } catch (err) {
      Alert.alert('Could not share tracking link', err?.message || 'Please try again.');
    } finally {
      setSharingTrackingLink(false);
    }
  }

  async function sendTrackingLinkToReceiver() {
    if (!selected?.id || !selected?.receiver_phone || sharingTrackingLink) return;
    setSharingTrackingLink(true);
    try {
      const url = await resolveTrackingLink(selected);
      if (!url) throw new Error('Tracking link is not available yet.');
      const receiver234 = toNgPhone(selected.receiver_phone);
      const text = encodeURIComponent(
        `Your package is on its way with NodeLink (${orderNumber(selected)}). Track it live: ${url}`
      );
      await Linking.openURL(`https://wa.me/${receiver234}?text=${text}`);
    } catch (err) {
      Alert.alert('Could not open WhatsApp', err?.message || 'Please try again.');
    } finally {
      setSharingTrackingLink(false);
    }
  }

  const [routeCoords, setRouteCoords] = useState([]);
  const [routeIsFallback, setRouteIsFallback] = useState(false);
  const [routeMeta, setRouteMeta] = useState({ distanceKm: null, durationMins: null });

  // Sync selectedId if local query param updates (e.g. tapping push notification)
  useEffect(() => {
    if (initialOrderId) {
      setSelectedId(initialOrderId);
    }
  }, [initialOrderId]);

  // Load the customer's orders with pull-to-refresh and network restored support
  // mode: undefined (first load, spinner), true (pull to refresh), or
  // 'silent' (background refresh: no spinner, no error, and unchanged orders
  // keep their object so nothing re-renders or re-fetches the route).
  const loadOrders = useCallback(async (mode) => {
    const silent = mode === 'silent';
    const isPull = mode === true;
    if (isPull) setRefreshing(true);
    else if (!silent) setLoadingOrders(true);
    if (!silent) setOrdersError(null);

    const { data, error } = await supabase
      .from('orders')
      .select(ORDER_COLUMNS)
      .order('created_at', { ascending: false })
      .limit(50);

    if (isPull) setRefreshing(false);
    else if (!silent) setLoadingOrders(false);

    if (error) {
      if (!silent) setOrdersError('Could not load your orders.');
      return;
    }
    const rows = data ?? [];
    if (silent) {
      setOrders((prev) => {
        let changed = rows.length !== prev.length;
        const next = rows.map((row, i) => {
          const old = prev.find((o) => o.id === row.id);
          if (!old) {
            changed = true;
            return row;
          }
          const differs = Object.keys(row).some((k) => !PING_ONLY_COLUMNS.has(k) && !sameValue(row[k], old[k]));
          if (differs || prev[i]?.id !== row.id) changed = true;
          return differs ? { ...old, ...row } : old;
        });
        return changed ? next : prev;
      });
    } else {
      setOrders(rows);
    }
    setSelectedId((current) => current ?? rows[0]?.id ?? null);
  }, []);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  // Realtime should push every status change, but a dropped socket (the app
  // was in the background, the network blinked) silently misses them. So
  // while an order is still moving, re-read every 15 s, and at once when the
  // app comes back to the foreground.
  const hasLiveOrder = orders.some((o) => !TERMINAL_ORDER_STATUSES.includes(o.status));
  useEffect(() => {
    if (!hasLiveOrder) return undefined;
    const t = setInterval(() => {
      if (AppState.currentState === 'active') loadOrders('silent');
    }, ORDER_REFRESH_MS);
    return () => clearInterval(t);
  }, [hasLiveOrder, loadOrders]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') loadOrders('silent');
    });
    return () => sub.remove();
  }, [loadOrders]);

  // Auto-refresh orders when network transitions from offline to online
  useEffect(() => {
    const unsub = onNetworkRestored(() => {
      loadOrders(true);
    });
    return unsub;
  }, [loadOrders]);

  // Realtime subscription for order updates (so status changes reflect live without manual reload)
  useEffect(() => {
    const channel = supabase
      .channel(`client-track-orders-${Date.now()}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'orders' },
        (payload) => {
          if (payload.eventType === 'UPDATE' && payload.new) {
            // rider_delivery_location_ping updates `orders` every few seconds
            // per delivering order (portal 0069), so this fires constantly.
            // Ignore updates that only moved the GPS/timestamp columns —
            // location comes from order_rider_location + the broadcast
            // channel, and replacing `selected` here would re-run the route
            // fetch and re-render the whole screen on every ping. The
            // payload only carries columns the customer may read (never
            // delivery_pin_hash) and `old` holds just the id, so compare
            // against what we already have.
            setOrders((prev) => {
              const current = prev.find((o) => o.id === payload.new.id);
              if (current) {
                const meaningful = Object.keys(payload.new).some(
                  (k) => !PING_ONLY_COLUMNS.has(k) && !sameValue(payload.new[k], current[k])
                );
                if (!meaningful) return prev;
              }
              return prev.map((o) => (o.id === payload.new.id ? { ...o, ...payload.new } : o));
            });
          } else if (payload.eventType === 'INSERT' && payload.new) {
            setOrders((prev) => [payload.new, ...prev.filter((o) => o.id !== payload.new.id)]);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const selected = useMemo(
    () => orders.find((o) => o.id === selectedId) ?? null,
    [orders, selectedId]
  );

  // Rider arrived at pickup (portal 0087): orders.rider_arrived_at goes
  // null → timestamp when they arrive, back to null if they walk away, and
  // gets a new timestamp when they return. Chime on each null → value change
  // for the order on screen; a value already set when we first saw the order
  // only shows the banner. A foreground push for this same order stays quiet
  // (lib/riderArrived.js) so the customer doesn't hear it twice.
  const seenArrivalRef = useRef(new Map()); // orderId -> rider_arrived_at last seen
  useEffect(() => {
    const seen = seenArrivalRef.current;
    for (const o of orders) {
      const known = seen.has(o.id);
      const before = seen.get(o.id) || null;
      const now = o.rider_arrived_at || null;
      seen.set(o.id, now);
      if (known && !before && now && o.id === selectedId && o.status === 'assigned') {
        playRiderArrivedChime();
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
    }
  }, [orders, selectedId]);

  useEffect(() => {
    setTrackingOrderId(selectedId);
    return () => setTrackingOrderId(null);
  }, [selectedId]);

  const riderAtPickup = selected?.status === 'assigned' && Boolean(selected?.rider_arrived_at);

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
      setRouteMeta({ distanceKm: null, durationMins: null });
      return;
    }

    let cancelled = false;
    const straight = [
      { latitude: selected.pickup_lat, longitude: selected.pickup_lng },
      { latitude: selected.dropoff_lat, longitude: selected.dropoff_lng },
    ];
    setRouteCoords(straight);
    setRouteIsFallback(true);

    // Initial geometric estimate so the distance/time pill shows immediately
    const directDist = getHaversineDistanceKm(
      selected.pickup_lat,
      selected.pickup_lng,
      selected.dropoff_lat,
      selected.dropoff_lng
    );
    if (directDist != null) {
      const estKm = Number((directDist * 1.25).toFixed(1));
      const estMins = Math.max(2, Math.round((estKm / 26) * 60));
      setRouteMeta({ distanceKm: estKm, durationMins: estMins });
    }

    getRoutePolyline(
      selected.pickup_lat,
      selected.pickup_lng,
      selected.dropoff_lat,
      selected.dropoff_lng
    ).then(({ coordinates, distanceMeters, durationSeconds, error }) => {
      if (cancelled) return;
      if (distanceMeters != null) {
        const km = Number((distanceMeters / 1000).toFixed(1));
        const mins = durationSeconds
          ? Math.round(durationSeconds / 60)
          : Math.max(2, Math.round((km / 26) * 60));
        setRouteMeta({ distanceKm: km, durationMins: mins });
      }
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
      edgePadding: {
        top: 110, // order picker floats over the top of the map
        right: 48,
        bottom: (sheetMinimized ? 96 : sheetMaxHeight) + 24,
        left: 48,
      },
      animated: true,
    });
  }, [routeCoords, sheetMinimized, sheetMaxHeight]);

  // Live rider location — polls order_rider_location while the order is
  // picked_up/in_transit (the RPC only returns a row in that window
  // anyway — no rider yet, or the delivery's over, both come back empty).
  // Poll interval is a default guess pending the portal confirming the
  // rider app's actual ping cadence — see
  // Live rider location — subscribes to Supabase Realtime broadcast channel
  // for instant sub-second courier movement, with 4-second DB RPC fallback.
  const [riderLocation, setRiderLocation] = useState(null);
  // Batch info (portal 0066) — kept apart from riderLocation because a fresh
  // realtime broadcast replaces that object and carries no batch fields.
  const [batchInfo, setBatchInfo] = useState(null);

  useEffect(() => {
    // Also while an accepted rider is on the way to the pickup: the rider app
    // broadcasts on every held job's channel from acceptance (order_rider_location
    // itself only answers from pickup, so that leg is broadcast-only).
    // Never for interstate: no rider, and in_transit there means on the bus.
    const trackable =
      selected &&
      !isHostHandled(selected) &&
      (['picked_up', 'in_transit'].includes(selected.status) ||
        (selected.status === 'assigned' && !!selected.accepted_by_rider_at));
    if (!trackable) {
      setRiderLocation(null);
      setBatchInfo(null);
      return;
    }

    let cancelled = false;

    // 1. Supabase Realtime broadcast subscription for sub-second smooth movement
    const channel = supabase.channel(`order-tracking-${selected.id}`);
    channel
      .on('broadcast', { event: 'location' }, ({ payload }) => {
        if (cancelled) return;
        if (payload?.latitude && payload?.longitude) {
          setRiderLocation({
            lat: payload.latitude,
            lng: payload.longitude,
            heading: payload.heading || 0,
            speed: payload.speed || 0,
            isStale: false,
            timestamp: payload.timestamp || Date.now(),
          });
        }
      })
      .subscribe();

    // 2. Database RPC polling every 4 seconds as fallback
    async function poll() {
      const { location } = await getRiderLocation(selected.id);
      // Nothing stored for this order (before pickup the server keeps no
      // position): a position only from the live broadcast goes stale when the
      // rider app stops sending, so say so rather than show it as live.
      if (!cancelled && !location) {
        setRiderLocation((prev) =>
          prev && !prev.isStale && prev.timestamp && Date.now() - prev.timestamp > BROADCAST_STALE_MS
            ? { ...prev, isStale: true }
            : prev
        );
        return;
      }
      if (!cancelled && location) {
        setBatchInfo({
          hasOtherJobs: location.hasOtherJobs,
          stopsBeforeYou: location.stopsBeforeYou,
        });
        setRiderLocation((prev) => {
          if (prev?.timestamp && Date.now() - prev.timestamp < 5000) return prev;
          return {
            ...location,
            heading: prev?.heading || 0,
          };
        });
      }
    }
    poll();
    const interval = setInterval(poll, 4000);

    return () => {
      cancelled = true;
      clearInterval(interval);
      supabase.removeChannel(channel);
    };
  }, [selected?.id, selected?.status, selected?.accepted_by_rider_at]);

  // Dynamic real-time remaining distance and minutes to arrive
  // (Before pickup, and during a return — portal 0094 — the rider is heading
  // to the pickup point, so that is what the distance is measured to.)
  const isReturning = !!selected?.return_status;
  const headingToPickup = isReturning || selected?.status === 'assigned';
  const riderTargetLat = headingToPickup ? selected?.pickup_lat : selected?.dropoff_lat;
  const riderTargetLng = headingToPickup ? selected?.pickup_lng : selected?.dropoff_lng;
  const remainingDropoffKm = useMemo(() => {
    if (!riderLocation?.lat || riderTargetLat == null) return null;
    const d = getHaversineDistanceKm(riderLocation.lat, riderLocation.lng, riderTargetLat, riderTargetLng);
    return d != null ? Number((d * 1.25).toFixed(1)) : null;
  }, [riderLocation?.lat, riderLocation?.lng, riderTargetLat, riderTargetLng]);

  // The courier's vehicle glides between updates and faces where it's going.
  const riderMarker = useGlidingMarker(riderLocation);

  const liveMinutesLeft = useMemo(() => {
    if (remainingDropoffKm == null) return null;
    return Math.max(1, Math.round((remainingDropoffKm / 24) * 60));
  }, [remainingDropoffKm]);

  // Stops the courier likely has before this order. The straight-line ETA
  // above assumes they come straight here, so hedge it when they don't.
  const stopsAhead = batchInfo?.stopsBeforeYou ?? (batchInfo?.hasOtherJobs ? 1 : 0);
  const etaHedge = stopsAhead > 0 ? ' or more' : '';
  const batchNote =
    stopsAhead > 0
      ? `Your courier has about ${stopsAhead} stop${stopsAhead === 1 ? '' : 's'} before yours`
      : batchInfo?.hasOtherJobs
        ? 'Your courier is carrying other parcels — yours is next'
        : null;

  const status = selected?.status ?? null;
  const isTerminal = TERMINAL_ORDER_STATUSES.includes(status);

  // Card over the pin the courier is heading to — the pickup until pickup,
  // the drop-off after (ride-hailing style): minutes left in a coloured block,
  // then the place name and the clock time. With no fresh position the card
  // stays, minus the minutes, rather than showing an old guess.
  const etaBubble = useMemo(() => {
    const tracking =
      selected &&
      !isHostHandled(selected) &&
      (['picked_up', 'in_transit'].includes(status) || (status === 'assigned' && !!selected.accepted_by_rider_at));
    if (!tracking) return null;
    const atPickup = headingToPickup;
    const place = shortPlaceName(atPickup ? selected.pickup_label : selected.dropoff_label);
    const stage = !atPickup ? 'Drop-off' : isReturning ? 'Back to pickup' : 'Pickup';
    if (status === 'assigned' && selected.rider_arrived_at) {
      return { atPickup: true, icon: 'checkmark', place, caption: 'Courier is here', tone: 'green' };
    }
    const live = riderLocation && !riderLocation.isStale && liveMinutesLeft != null;
    if (!live) {
      return { atPickup, icon: atPickup ? 'location' : 'flag', place, caption: stage };
    }
    const arrivesAt = new Date(Date.now() + liveMinutesLeft * 60000).toISOString();
    return {
      atPickup,
      minutes: liveMinutesLeft,
      plus: stopsAhead > 0,
      place,
      caption: `${stage} · ≈ ${formatLagosClockTime(arrivesAt)}`,
    };
  }, [selected, status, riderLocation, liveMinutesLeft, headingToPickup, isReturning, stopsAhead]);
  // Redraw the pin bitmaps only when the card's text actually changes.
  const bubbleKey = etaBubble
    ? [etaBubble.atPickup, etaBubble.minutes, etaBubble.plus, etaBubble.icon, etaBubble.place, etaBubble.caption, etaBubble.tone].join('|')
    : 'none';
  const pickupPinRedraw = useMarkerRedraw(`${selected?.id}|${etaBubble?.atPickup ? bubbleKey : 'none'}`);
  const dropoffPinRedraw = useMarkerRedraw(`${selected?.id}|${etaBubble && !etaBubble.atPickup ? bubbleKey : 'none'}`);

  // A return keeps the order `in_transit`, so the pill says what is really happening.
  const statusLabel = isReturning
    ? 'Being returned'
    : isAwaitingConfirmation(selected)
      ? 'Confirming'
      : ORDER_STATUS_LABELS[status] || status;
  const currentIndex = status && !isTerminal ? ORDER_STATUSES.indexOf(status) : -1;

  // Tracking link stays offered from creation until 7 days after the order
  // finishes — matches the page's own expiry (PORTAL_SPEC_order_tracking_link.md).
  // updated_at is the finished-at proxy for a terminal order (no dedicated
  // delivered_at column — see the comment near the banner's "Delivered" line).
  const canShareTracking =
    !!selected &&
    (!isTerminal ||
      (selected.updated_at && Date.now() - new Date(selected.updated_at).getTime() < 7 * 24 * 60 * 60 * 1000));

  // Retry rider matching while the order sits unassigned. match_rider_to_order
  // is otherwise only ever called once, right after create_order succeeds
  // (confirm-price.js) — if no rider was checked in at that exact moment,
  // nothing calls it again on its own, so an order can stay `created` forever
  // even after a rider checks in at the pickup node later. Safe to poll: the
  // RPC no-raises/no-ops when nobody's available (portal 0027, see
  // DEVELOPMENT.md → "Rider matching"). Manual orders (portal 0082) wait for
  // the customer's own pick instead — the RPC is a no-op for them.
  const [matchSearching, setMatchSearching] = useState(false);
  const [lastMatchAttemptAt, setLastMatchAttemptAt] = useState(null);
  const matchOrderNow = useCallback(async (orderId) => {
    setMatchSearching(true);
    const { data, error } = await supabase.rpc('match_rider_to_order', {
      p_order_id: orderId,
    });
    setMatchSearching(false);
    setLastMatchAttemptAt(Date.now());
    if (error) return;
    const matched = Array.isArray(data) ? data[0] : data;
    if (matched?.assigned_rider_id) {
      setOrders((prev) => prev.map((o) => (o.id === matched.id ? { ...o, ...matched } : o)));
    }
  }, []);

  useEffect(() => {
    if (
      !selected ||
      selected.status !== 'created' ||
      isAwaitingConfirmation(selected) ||
      isManualMatching(selected) ||
      isHostHandled(selected)
    )
      return;

    const orderId = selected.id;
    // Try straight away too — this also runs the moment an offer lapses and
    // the order drops back to `created`.
    matchOrderNow(orderId);
    const interval = setInterval(() => matchOrderNow(orderId), ORDER_MATCH_POLL_MS);
    return () => clearInterval(interval);
  }, [selected?.id, selected?.status, selected?.matching_mode, selected?.awaiting_confirmation_at, matchOrderNow]);

  // assigned → created on the same order = the offered rider declined or let
  // the offer expire. Remembered per order so the search card can say so.
  const prevStatusRef = useRef({ orderId: null, status: null });
  const [lapsedOrderIds, setLapsedOrderIds] = useState(() => new Set());
  useEffect(() => {
    const prev = prevStatusRef.current;
    const orderId = selected?.id ?? null;
    const nextStatus = selected?.status ?? null;
    if (orderId && prev.orderId === orderId && prev.status === 'assigned' && nextStatus === 'created') {
      setLapsedOrderIds((cur) => new Set(cur).add(orderId));
    }
    prevStatusRef.current = { orderId, status: nextStatus };
  }, [selected?.id, selected?.status]);

  // Web order the node agent hasn't confirmed yet (portal 0137): checked
  // before matching mode, which is 'manual' while it is held.
  const confirmingOrder =
    !!selected && selected.status === 'created' && isAwaitingConfirmation(selected);

  // Interstate order (portal 0158): hosts and a bus, never a rider. Shown
  // when delivered too, for the hosts' steps; not once cancelled.
  const hostOrder =
    !!selected &&
    isHostHandled(selected) &&
    (selected.status === 'delivered' || !TERMINAL_ORDER_STATUSES.includes(selected.status));

  // Automatic order with no rider yet — show the live search card.
  const findingRider =
    !!selected &&
    selected.status === 'created' &&
    !confirmingOrder &&
    !isManualMatching(selected) &&
    !isHostHandled(selected);

  // Unread rider messages for the Message button (live deliveries only).
  const riderChatUnread = useRiderChatUnread(
    selected?.assigned_rider_id && isActiveDelivery(selected.status)
      ? selected.id
      : null,
    () => {
      // Stands in for the server's chat push while Track is on screen
      // (lib/chatForeground.js keeps the push handler quiet for this order).
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast('New message from your rider');
    }
  );

  const patchOrder = useCallback((orderId, patch) => {
    setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, ...patch } : o)));
  }, []);

  // Manual order nobody has accepted yet → the customer's rider picker
  // replaces the courier card (spec "Screens by order state").
  const choosingRider =
    !!selected &&
    !confirmingOrder &&
    isManualMatching(selected) &&
    !selected.accepted_by_rider_at &&
    (selected.status === 'created' || selected.status === 'assigned');

  // Assigned courier info (name, bike/van, plate)
  const [riderInfo, setRiderInfo] = useState(null);
  const [reportingRiderId, setReportingRiderId] = useState(null); // order id
  const [pickupPhotoUrl, setPickupPhotoUrl] = useState(null);
  const [loadingPhoto, setLoadingPhoto] = useState(false);
  // The image itself, after the URL is signed: 'loading' | 'loaded' | 'error'.
  const [photoImageState, setPhotoImageState] = useState('loading');
  const [photoAttempt, setPhotoAttempt] = useState(0);
  const [photoViewerOpen, setPhotoViewerOpen] = useState(false);

  useEffect(() => {
    if (!selected?.id || !selected?.assigned_rider_id) {
      setRiderInfo(null);
      return;
    }
    let cancelled = false;
    fetchAssignedRider(selected.id).then(({ data }) => {
      if (!cancelled && data) setRiderInfo(data);
    });
    return () => {
      cancelled = true;
    };
  }, [selected?.id, selected?.assigned_rider_id]);

  // The rider's pickup photo only. package_photo_url is never shown as one:
  // a customer's own booking photo (portal 0177) is not proof of pickup.
  const photoPath = selected?.package_pickup_photo_path || selected?.pickup_photo_path || null;

  useEffect(() => {
    setPhotoImageState('loading');
    if (!photoPath) {
      setPickupPhotoUrl(null);
      return;
    }
    if (/^https?:\/\//i.test(photoPath)) {
      setPickupPhotoUrl(photoPath);
      return;
    }
    let cancelled = false;
    setLoadingPhoto(true);
    setPickupPhotoUrl(null);
    supabase.storage
      .from('pickup-photos')
      .createSignedUrl(photoPath, 3600)
      .then(({ data, error }) => {
        if (cancelled) return;
        setLoadingPhoto(false);
        if (data?.signedUrl) {
          setPickupPhotoUrl(data.signedUrl);
        } else {
          console.warn('[TrackOrder] pickup photo signed URL failed:', error?.message);
          setPhotoImageState('error');
        }
      })
      .catch((err) => {
        if (cancelled) return;
        console.warn('[TrackOrder] pickup photo signed URL failed:', err?.message);
        setLoadingPhoto(false);
        setPhotoImageState('error');
      });

    return () => {
      cancelled = true;
    };
  }, [photoPath, photoAttempt]);

  // Customer self-cancel (customer_cancel_order, rules from portal 0094) —
  // offered until the rider starts the trip. Once a rider has accepted, or
  // has picked up, a reason is required; from `in_transit` on the order can
  // only be delivered or returned. The RPC enforces all of this server-side;
  // hiding the button once it can't succeed just avoids a pointless error.
  const [cancelTarget, setCancelTarget] = useState(null); // the order being cancelled
  const [cancellingId, setCancellingId] = useState(null);
  const [cancelError, setCancelError] = useState(null);

  async function submitCancelOrder(reason) {
    const orderId = cancelTarget?.id;
    if (!orderId) return;
    setCancellingId(orderId);
    setCancelError(null);
    const { ok, error } = await cancelOrder(orderId, reason);
    setCancellingId(null);
    if (!ok) {
      setCancelError(error);
      return;
    }
    setCancelTarget(null);
    setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, status: 'cancelled' } : o)));
  }

  // "Send again" on a returned order: the normal create-order flow, pre-filled
  // from the old order so the customer can fix the address or receiver phone.
  // confirm-price.js links the new order to this one (customer_link_reorder).
  const { reset: resetDraft, patch: patchDraft } = useOrderDraft();
  function sendAgain(order) {
    resetDraft();
    patchDraft({
      orderMode: 'send',
      vehicleType: order.vehicle_type || 'BIKE',
      dropoffAddress: order.dropoff_label || '',
      dropoffLat: order.dropoff_lat ?? null,
      dropoffLng: order.dropoff_lng ?? null,
      dropoffZone: order.dropoff_zone || null,
      receiverPhone: order.receiver_phone || '',
      packageType: order.package_type || '',
      packageWeightKg: order.package_weight_kg != null ? String(order.package_weight_kg) : '',
      packageDescription: order.package_description || '',
      reorderOfOrderId: order.id,
    });
    router.push('/(main)/pickup');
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
                    {isAwaitingConfirmation(order)
                      ? 'Confirming'
                      : ORDER_STATUS_LABELS[order.status] ?? order.status}
                    {order.created_at ? ` · ${formatTimeAgo(order.created_at)}` : ''}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        ) : null}
      </View>

      <View style={styles.mapWrap}>
        <MapView
          ref={mapRef}
          style={styles.map}
          provider={PROVIDER_GOOGLE}
          initialRegion={NIGERIA_WIDE_REGION}
        >
          {hasRoutePoints ? (
            <>
              <Circle
                center={{ latitude: selected.pickup_lat, longitude: selected.pickup_lng }}
                radius={85}
                fillColor="rgba(16, 185, 129, 0.12)"
                strokeColor="rgba(16, 185, 129, 0.45)"
                strokeWidth={1.5}
                zIndex={5}
              />
              <Marker
                coordinate={{ latitude: selected.pickup_lat, longitude: selected.pickup_lng }}
                title={isHostHandled(selected) ? 'Pickup' : 'Service Node (Pickup)'}
                description={selected.pickup_label}
                image={require('../../assets/pins/node.png')}
                anchor={{ x: 0.5, y: 0.5 }}
                zIndex={12}
              />
              {etaBubble?.atPickup ? (
                <Marker
                  coordinate={{ latitude: selected.pickup_lat, longitude: selected.pickup_lng }}
                  anchor={{ x: 0.5, y: 1.0 }}
                  zIndex={20}
                  tracksViewChanges={pickupPinRedraw}
                >
                  <View style={styles.pickupBubbleWrap}>
                    <EtaBubble {...etaBubble} />
                  </View>
                </Marker>
              ) : null}
              <Marker
                coordinate={{ latitude: selected.dropoff_lat, longitude: selected.dropoff_lng }}
                title="Dropoff Destination"
                description={selected.dropoff_label}
                anchor={{ x: 0.5, y: 1.0 }}
                zIndex={15}
                tracksViewChanges={dropoffPinRedraw}
              >
                <View style={styles.flagPinWrap}>
                  {etaBubble && !etaBubble.atPickup ? (
                    <EtaBubble {...etaBubble} />
                  ) : null}
                  <View style={styles.flagPinBadge}>
                    <Ionicons name="flag" size={13} color="#FFFFFF" />
                  </View>
                  <View style={styles.flagPinNeedle} />
                  <View style={styles.flagPinDot} />
                </View>
              </Marker>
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
              {riderLocation && riderMarker.coordinate ? (
                <>
                  <MarkerAnimated
                    coordinate={riderMarker.coordinate}
                    title="Your courier"
                    description={
                      liveMinutesLeft
                        ? `${headingToPickup ? 'At pickup' : 'Arriving'} in ~${liveMinutesLeft} mins${etaHedge} (${remainingDropoffKm || ''} km away)`
                        : riderLocation.isStale
                        ? 'Location may be out of date'
                        : 'Courier en route'
                    }
                    image={getClientVehiclePin(riderInfo?.vehicle_type || selected?.vehicle_type)}
                    rotation={riderMarker.rotation}
                    anchor={{ x: 0.5, y: 0.5 }}
                    flat={true}
                    zIndex={25}
                    opacity={riderLocation.isStale ? 0.55 : 1}
                  />
                </>
              ) : null}
            </>
          ) : null}
        </MapView>
        {selected?.status === 'in_transit' && riderLocation ? (
          <View style={[styles.navMetricBadge, styles.navMetricBadgeActive]} pointerEvents="none">
            <View style={[styles.navMetricDot, styles.navMetricDotPulse]} />
            <Text style={styles.navMetricText}>
              {liveMinutesLeft ? `Arriving in ~${liveMinutesLeft}m${stopsAhead > 0 ? '+' : ''}` : 'In transit'}
              {remainingDropoffKm ? ` • ${remainingDropoffKm} km` : ''}
            </Text>
          </View>
        ) : routeMeta?.distanceKm ? (
          <View style={styles.navMetricBadge} pointerEvents="none">
            <View style={styles.navMetricDot} />
            <Text style={styles.navMetricText}>
              {routeMeta.distanceKm} km{routeMeta.durationMins ? ` • ~${routeMeta.durationMins}m` : ''}
            </Text>
          </View>
        ) : null}
      </View>

      <Animated.View
        style={[
          styles.sheetContainer,
          sheetMinimized ? styles.sheetContainerMin : { height: sheetHeightAnim },
          // The floating pill lifts clear of the system nav bar; the full sheet pads for it.
          sheetMinimized
            ? { bottom: insets.bottom + 12 }
            : { paddingBottom: Math.max(insets.bottom, 12) },
        ]}
      >
      {sheetMinimized ? (
        <Pressable
          style={styles.minimizedRow}
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            setSheetMinimized(false);
            sheetHeightAnim.setValue(sheetMaxHeight);
          }}
          accessibilityRole="button"
          accessibilityLabel="Expand order details"
        >
          <View style={styles.minimizedLeft}>
            <View style={styles.minimizedTopRow}>
              {selected ? (
                <StatusPill
                  label={statusLabel}
                  variant={status === 'delivered' ? 'green' : isTerminal ? 'orange' : 'green'}
                  pulse={!isTerminal && status !== 'delivered'}
                  size="sm"
                />
              ) : null}
            </View>
            <Text style={styles.minimizedTitle} numberOfLines={1}>
              {selected
                ? status === 'in_transit' && liveMinutesLeft
                  ? `${isReturning ? 'Returning' : 'Arriving'} in ~${liveMinutesLeft} mins${etaHedge}`
                  : orderLabel(selected)
                : loadingOrders
                  ? 'Loading orders…'
                  : 'No order selected'}
            </Text>
          </View>
          <View style={styles.expandChevronCircle}>
            <Ionicons name="chevron-up" size={18} color="#10B981" />
          </View>
        </Pressable>
      ) : (
      <>
      <View
        {...sheetPanResponder.panHandlers}
        style={styles.sheetHandleArea}
        accessibilityRole="adjustable"
        accessibilityLabel="Drag to resize order details, or tap to minimize"
      >
        <View style={styles.sheetHandle} />
        <View style={styles.minimizeBtn}>
          <Ionicons name="chevron-down" size={18} color="#64748B" />
        </View>
      </View>
      <ScrollView
        style={styles.sheet}
        contentContainerStyle={styles.sheetContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => loadOrders(true)}
            colors={[colors.green]}
            tintColor={colors.green}
          />
        }
      >
        {routeIsFallback && hasRoutePoints ? (
          <Text style={styles.routeNote}>
            Approximate straight-line route — live directions unavailable right now.
          </Text>
        ) : null}

        {riderLocation?.isStale ? (
          <Text style={styles.routeNote}>
            Your courier's location hasn't updated recently.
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
                  label={statusLabel}
                  variant={status === 'delivered' ? 'green' : isTerminal ? 'orange' : 'green'}
                  pulse={!isTerminal && status !== 'delivered'}
                  size="sm"
                />
              ) : null}
            </View>
            {selected?.created_at ? (
              <Text style={styles.bannerSub}>Placed {formatCreated(selected.created_at)}</Text>
            ) : null}
            {/* No dedicated delivered_at column — updated_at is the finished-at
                proxy once an order is terminal (see order-history.js / DEVELOPMENT.md). */}
            {status === 'delivered' && selected?.updated_at ? (
              <Text style={styles.bannerSub}>
                Delivered {formatTimeAgo(selected.updated_at)} · {formatCreated(selected.updated_at)}
              </Text>
            ) : null}
          </View>
        </View>

        {/* Public tracking page — for the sender/receiver without the app.
            No order details, phone numbers or price on that page, just
            status + live rider position while they hold the parcel. */}
        {canShareTracking ? (
          <View style={styles.trackingLinkRow}>
            <Pressable
              style={styles.trackingLinkBtn}
              onPress={shareTrackingLink}
              disabled={sharingTrackingLink}
              accessibilityRole="button"
              accessibilityLabel="Share tracking link"
            >
              {sharingTrackingLink ? (
                <ActivityIndicator size="small" color="#16A34A" />
              ) : (
                <Ionicons name="link-outline" size={16} color="#16A34A" />
              )}
              <Text style={styles.trackingLinkBtnText}>Share tracking link</Text>
            </Pressable>
            {selected?.receiver_phone ? (
              <Pressable
                style={styles.trackingLinkWaBtn}
                onPress={sendTrackingLinkToReceiver}
                disabled={sharingTrackingLink}
                accessibilityRole="button"
                accessibilityLabel="Send tracking link to receiver on WhatsApp"
                hitSlop={8}
              >
                <Ionicons name="logo-whatsapp" size={20} color="#16A34A" />
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {selected ? (
          <ReturnPanel
            order={selected}
            onChanged={(changes) =>
              setOrders((prev) => prev.map((o) => (o.id === selected.id ? { ...o, ...changes } : o)))
            }
            onSendAgain={sendAgain}
          />
        ) : null}

        {/* The rider reported being paid short on this cash delivery (portal 0108) */}
        {selected ? <CashShortfallPanel order={selected} /> : null}

        {/* Standard re-weighed at 20%+ over: accept / pay the extra (portal 0177) */}
        {selected ? (
          <SizeExtraCard
            order={selected}
            onUpdated={(fields) =>
              setOrders((prev) => prev.map((o) => (o.id === selected.id ? { ...o, ...fields } : o)))
            }
          />
        ) : null}

        {riderAtPickup ? (
          <View style={styles.arrivedBanner}>
            <View style={styles.arrivedIconWrap}>
              <Ionicons name="bicycle" size={18} color="#047857" />
            </View>
            <View style={styles.flex}>
              <Text style={styles.arrivedTitle}>Your rider is here</Text>
              <Text style={styles.arrivedText}>
                Your rider is at the pickup point. Please have the package ready.
              </Text>
            </View>
          </View>
        ) : null}

        {/* Cash on delivery — receiver pays the rider on arrival (payment_method 'cash') */}
        {/* Interstate: paid to the sending host, said on InterstateOrderCard. */}
        {selected?.payment_method === 'cash' && !isTerminal && !isReturning && !isHostHandled(selected) ? (
          <View style={styles.codBanner}>
            <View style={styles.codIconWrap}>
              <Ionicons name="cash-outline" size={18} color="#B45309" />
            </View>
            <View style={styles.flex}>
              <Text style={styles.codTitle}>
                {selected.cash_received_from === 'sender' ? 'Paid in cash' : 'Cash on delivery'}
              </Text>
              {/* Who the rider says paid them (portal 0108) */}
              <Text style={styles.codText}>
                {selected.cash_received_from === 'sender'
                  ? `Your rider confirmed you paid ${naira(cashToPayKobo(selected))} in cash. The receiver pays nothing. Contact support if that is not right.`
                  : selected.cash_received_from === 'receiver'
                    ? `Your rider confirmed the receiver paid ${naira(cashToPayKobo(selected))} in cash.`
                    : selected.price_kobo != null
                      ? `The receiver pays ${naira(cashToPayKobo(selected))} in cash to the courier on delivery.`
                      : 'The receiver pays the courier in cash on delivery.'}
              </Text>
            </View>
          </View>
        ) : null}

        {/* Card or cash, the Pay button, and refund status (portal 0096) */}
        {/* No card payment for interstate (portal 0175 §4). */}
        {selected && !isReturning && status !== 'returned' && !isHostHandled(selected) ? (
          <PaymentCard
            order={selected}
            autoPay={payParam === '1' && selected.id === initialOrderId}
            onChanged={(changes) =>
              setOrders((prev) => prev.map((o) => (o.id === selected.id ? { ...o, ...changes } : o)))
            }
          />
        ) : null}

        {loadingOrders && orders.length === 0 ? (
          <View style={styles.skeletonContainer}>
            <View style={styles.skeletonBanner}>
              <View style={[styles.skeletonBlock, { width: '55%', height: 18, marginBottom: 8 }]} />
              <View style={[styles.skeletonBlock, { width: '35%', height: 12 }]} />
            </View>
            <View style={styles.skeletonCard}>
              <View style={styles.skeletonHeaderRow}>
                <View style={[styles.skeletonBlock, { width: 44, height: 44, borderRadius: 22 }]} />
                <View style={{ flex: 1, gap: 6 }}>
                  <View style={[styles.skeletonBlock, { width: '60%', height: 16 }]} />
                  <View style={[styles.skeletonBlock, { width: '40%', height: 12 }]} />
                </View>
              </View>
              <View style={[styles.skeletonBlock, { width: '100%', height: 75, marginTop: 14 }]} />
            </View>
          </View>
        ) : loadingOrders ? (
          <DotLoader color={colors.green} size={8} style={{ marginBottom: 16 }} />
        ) : null}

        {ordersError ? <Text style={styles.errorText}>{ordersError}</Text> : null}
        {!loadingOrders && !ordersError && orders.length === 0 ? (
          <Text style={styles.emptyText}>
            Your orders will show up here once you send a package.
          </Text>
        ) : null}

        {confirmingOrder ? <ConfirmingOrderCard order={selected} /> : null}

        {hostOrder ? <InterstateOrderCard order={selected} /> : null}

        {findingRider ? (
          <FindingRiderCard
            order={selected}
            onOrderPatch={(patch) => patchOrder(selected.id, patch)}
            riderLapsed={lapsedOrderIds.has(selected.id)}
            searching={matchSearching}
            lastAttemptAt={lastMatchAttemptAt}
            onRetry={() => matchOrderNow(selected.id)}
          />
        ) : null}

        {choosingRider ? (
          <ChooseRiderPanel
            order={selected}
            assignedRiderName={riderInfo?.name}
            onOrderPatch={(patch) => patchOrder(selected.id, patch)}
            onSwitchedToAuto={matchOrderNow}
          />
        ) : null}

        {/* Courier Details Card (Bolt benchmark) */}
        {selected?.assigned_rider_id && !choosingRider ? (
          <View style={styles.courierCard}>
            <View style={styles.courierHeader}>
              <View style={styles.courierAvatarWrap}>
                <View style={styles.courierAvatar}>
                  <Ionicons
                    name={selected.vehicle_type === 'NODESEND' ? 'car' : 'bicycle'}
                    size={22}
                    color={colors.green}
                  />
                </View>
                <View style={styles.courierBadgeShield}>
                  <Ionicons name="shield-checkmark" size={11} color="#FFFFFF" />
                </View>
              </View>

              <View style={styles.flex}>
                {/* Name gets its own line: sharing a row with the pills let
                    them squeeze it to "D…" or nothing on large font sizes. */}
                <Text style={styles.courierName} numberOfLines={1}>
                  {riderInfo?.name || 'Assigned Courier'}
                </Text>
                <View style={styles.courierPillRow}>
                  <StatusPill label="COURIER" variant="green" size="sm" />
                  {formatRiderRating(riderInfo?.rating) ? (
                    <View style={styles.courierRatingPill}>
                      <Ionicons name="star" size={11} color="#F59E0B" />
                      <Text style={styles.courierRatingText}>
                        {formatRiderRating(riderInfo.rating)}
                        {riderInfo.rating_count === 0 ? ' · New' : ''}
                      </Text>
                    </View>
                  ) : null}
                </View>

                <View style={styles.courierVehicleRow}>
                  <Text style={styles.courierVehicleText} numberOfLines={1}>
                    {[riderInfo?.bike_make, riderInfo?.bike_model].filter(Boolean).join(' ') ||
                      (selected.vehicle_type === 'NODESEND' ? 'NodeSend Vehicle' : 'Courier Motorcycle')}
                  </Text>
                  {riderInfo?.plate_number ? (
                    <View style={styles.courierPlatePill}>
                      <Text style={styles.courierPlateText}>{riderInfo.plate_number}</Text>
                    </View>
                  ) : null}
                </View>
              </View>
            </View>

            {selected.status === 'in_transit' && (liveMinutesLeft || remainingDropoffKm) ? (
              <View style={styles.liveEtaBanner}>
                <View style={styles.liveEtaDot} />
                <Text style={styles.liveEtaText}>
                  {isReturning ? 'Courier is bringing your package back' : 'Courier is en route'} •{' '}
                  {liveMinutesLeft ? `~${liveMinutesLeft} mins away${etaHedge}` : ''}
                  {remainingDropoffKm ? ` (${remainingDropoffKm} km)` : ''}
                  {batchNote ? `\n${batchNote}` : ''}
                </Text>
              </View>
            ) : null}

            {isActiveDelivery(selected.status) ? (
              <View style={styles.courierActions}>
                <Pressable
                  style={styles.courierMsgBtn}
                  onPress={() =>
                    router.push({
                      pathname: '/(main)/rider-chat',
                      params: {
                        orderId: selected.id,
                        orderStatus: selected.status,
                        closed: '0',
                      },
                    })
                  }
                >
                  <Ionicons name="chatbubble-ellipses-outline" size={16} color={colors.green} />
                  <Text style={styles.courierMsgBtnText}>Message</Text>
                  {riderChatUnread > 0 ? (
                    <View style={styles.courierMsgBadge}>
                      <Text style={styles.courierMsgBadgeText}>
                        {riderChatUnread > 9 ? '9+' : riderChatUnread}
                      </Text>
                    </View>
                  ) : null}
                </Pressable>
                <CallButton order={selected} compact style={styles.courierCallBtn} />
              </View>
            ) : null}

            {/* Report the rider to NodeLink support (portal 0118) */}
            <Pressable
              style={styles.reportRiderLink}
              onPress={() => setReportingRiderId(selected.id)}
              hitSlop={6}
              accessibilityRole="button"
            >
              <Ionicons name="flag-outline" size={13} color={colors.muted} />
              <Text style={styles.reportRiderText}>Report rider</Text>
            </Pressable>
            <ReportRiderSheet
              visible={reportingRiderId === selected.id}
              orderId={selected.id}
              onClose={() => setReportingRiderId(null)}
            />
          </View>
        ) : null}

        {/* Customer self-cancel — until the rider starts the trip */}
        {selected && CANCELLABLE_ORDER_STATUSES.includes(selected.status) ? (
          <View style={{ marginBottom: 14 }}>
            <Pressable
              style={styles.cancelBtn}
              onPress={() => {
                setCancelError(null);
                setCancelTarget(selected);
              }}
              disabled={cancellingId === selected.id}
            >
              {cancellingId === selected.id ? (
                <ActivityIndicator size="small" color={colors.orange} />
              ) : (
                <Text style={styles.cancelBtnText}>Cancel order</Text>
              )}
            </Pressable>
            <ReasonModal
              visible={cancelTarget?.id === selected.id}
              title="Cancel this order?"
              message={
                cancelNeedsReason(selected)
                  ? selected.status === 'picked_up'
                    ? "Your rider already has the package. Tell us why you are cancelling. This can't be undone."
                    : "A rider has accepted this order. Tell us why you are cancelling. This can't be undone."
                  : "This can't be undone."
              }
              placeholder="e.g. I no longer need to send it"
              required={cancelNeedsReason(selected)}
              confirmLabel="Cancel order"
              cancelLabel="Keep order"
              loading={cancellingId === selected.id}
              error={cancelError}
              onConfirm={submitCancelOrder}
              onCancel={() => setCancelTarget(null)}
            />
          </View>
        ) : null}

        {/* Order Details Card — also holds receiver phone + pickup photo now,
            so the one snapshot/share button captures a full proof-of-order:
            what was sent, where, to whom, and photo evidence it was picked up. */}
        {selected ? (
          <ViewShot
            ref={detailsCardShotRef}
            options={{ format: 'png', quality: 0.92, backgroundColor: colors.surface }}
          >
          <View style={styles.detailsCard}>
            <View style={styles.detailsHeader}>
              <Ionicons name="receipt-outline" size={16} color={colors.muted} />
              <Text style={styles.detailsHeaderTitle}>ORDER DETAILS</Text>
              <StatusPill
                label={statusLabel}
                variant={status === 'delivered' ? 'green' : isTerminal ? 'orange' : 'green'}
                pulse={!isTerminal && status !== 'delivered'}
                size="sm"
              />
              <Pressable
                onPress={shareOrderDetailsSnapshot}
                disabled={snapshotting}
                hitSlop={8}
                style={styles.snapshotBtn}
                accessibilityRole="button"
                accessibilityLabel="Share a snapshot of order details"
              >
                {snapshotting ? (
                  <ActivityIndicator size="small" color={colors.muted} />
                ) : (
                  <Ionicons name="share-social-outline" size={16} color={colors.muted} />
                )}
              </Pressable>
            </View>
            {/* Stamped fresh on every render — reassures whoever the customer
                shares this snapshot with that it reflects the current state,
                not a stale screenshot from earlier in the delivery. */}
            <Text style={styles.detailsTimestamp}>
              Generated {formatDateTime(new Date())}
            </Text>

            <View style={styles.detailsGrid}>
              <View style={styles.detailsRow}>
                <Text style={styles.detailsLabel}>Order Number</Text>
                <Text style={styles.detailsValue}>{orderNumber(selected)}</Text>
              </View>

              {selected.created_at ? (
                <View style={styles.detailsRow}>
                  <Text style={styles.detailsLabel}>Order Created</Text>
                  <Text style={styles.detailsValue}>{formatCreated(selected.created_at)}</Text>
                </View>
              ) : null}

              <View style={styles.detailsRow}>
                <Text style={styles.detailsLabel}>Fleet</Text>
                <View style={styles.detailsFleetPill}>
                  <Ionicons
                    name={selected.vehicle_type === 'NODESEND' ? 'car' : 'bicycle'}
                    size={13}
                    color={selected.vehicle_type === 'NODESEND' ? colors.blue : colors.green}
                  />
                  <Text
                    style={[
                      styles.detailsFleetText,
                      { color: selected.vehicle_type === 'NODESEND' ? colors.blue : colors.green },
                    ]}
                  >
                    {selected.vehicle_type === 'NODESEND' ? 'NodeSend' : 'Bike'}
                  </Text>
                </View>
              </View>

              <View style={styles.detailsRow}>
                <Text style={styles.detailsLabel}>Package Type</Text>
                <Text style={styles.detailsValue}>
                  {selected.package_type === 'wet'
                    ? 'Wet / Food'
                    : selected.package_type === 'fragile'
                      ? 'Fragile'
                      : 'Dry Goods'}
                </Text>
              </View>

              {selected.package_weight_kg != null ? (
                <View style={styles.detailsRow}>
                  <Text style={styles.detailsLabel}>Weight</Text>
                  <Text style={styles.detailsValue}>{selected.package_weight_kg} kg</Text>
                </View>
              ) : null}

              <View style={styles.detailsRow}>
                <Text style={styles.detailsLabel}>Payment</Text>
                <Text style={styles.detailsValue}>
                  {selected.payment_method === 'cash'
                    ? selected.cash_received_from === 'sender'
                      ? 'Cash, paid by you'
                      : selected.cash_received_from === 'receiver'
                        ? 'Cash, paid by the receiver'
                        : 'Cash on delivery'
                    : selected.customer_paid_at
                      ? 'Card, paid'
                      : 'Card, not paid yet'}
                </Text>
              </View>

              {selected.price_kobo != null ? (
                <View style={styles.detailsRow}>
                  <Text style={styles.detailsLabel}>Delivery Fee</Text>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={styles.detailsPrice}>{naira(selected.price_kobo)}</Text>
                    {extraForRiderLine(selected, naira) ? (
                      <Text style={styles.detailsExtraNote}>{extraForRiderLine(selected, naira)}</Text>
                    ) : null}
                    {orderDiscountKobo(selected) > 0 ? (
                      <Text style={styles.detailsExtraNote}>
                        {`${selected.promo_code ? `Code ${selected.promo_code}` : 'Discount'} −${naira(
                          orderDiscountKobo(selected)
                        )} · you pay ${naira(cashToPayKobo(selected))}`}
                      </Text>
                    ) : null}
                  </View>
                </View>
              ) : null}
            </View>

            <View style={styles.detailsRouteBox}>
              <View style={styles.routeItem}>
                <View style={styles.routeIconNode}>
                  <Ionicons name="storefront-outline" size={14} color="#2563EB" />
                </View>
                <View style={styles.routeTextCol}>
                  <Text style={styles.routeLabel}>PICKUP POINT (SERVICE NODE)</Text>
                  <Text style={styles.routeAddr}>
                    {selected.pickup_label || 'Service Node'}
                  </Text>
                </View>
              </View>

              <View style={styles.routeConnector} />

              <View style={styles.routeItem}>
                <View style={styles.routeIconDropoff}>
                  <Ionicons name="flag" size={14} color="#EA580C" />
                </View>
                <View style={styles.routeTextCol}>
                  <Text style={styles.routeLabel}>DROPOFF DESTINATION</Text>
                  <Text style={styles.routeAddr}>
                    {selected.dropoff_label || 'Destination'}
                  </Text>
                </View>
              </View>
            </View>

            {/* Receiver phone — shown even once terminal (proof of who the
                order went to); only editable before then. */}
            <View style={styles.detailsSection}>
              <View style={styles.phoneRow}>
                <View style={styles.cardHeaderLeft}>
                  <Ionicons name="person-outline" size={16} color={colors.muted} />
                  <Text style={styles.phoneLabel}>Receiver phone</Text>
                </View>
                {!isTerminal && editingPhoneId !== selected.id ? (
                  <Pressable onPress={() => startEditPhone(selected)} hitSlop={8} style={styles.editBtn}>
                    <Text style={styles.editBtnText}>Edit</Text>
                  </Pressable>
                ) : null}
              </View>
              {!isTerminal && editingPhoneId === selected.id ? (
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

            {/* Pickup verification photo — proof the package was collected. */}
            {/* Not on interstate: no rider takes a pickup photo. */}
            {photoPath || (['picked_up', 'in_transit', 'delivered'].includes(status) && !isHostHandled(selected)) ? (
              <View style={styles.detailsSection}>
                <View style={styles.photoHeader}>
                  <View style={styles.photoIconBadge}>
                    <Ionicons name="camera-outline" size={18} color={colors.green} />
                  </View>
                  <View style={styles.photoHeaderTextCol}>
                    <Text style={styles.photoTitle}>Pickup Verification Photo</Text>
                    <Text style={styles.photoSubtitle}>
                      {pickupPhotoUrl
                        ? 'Captured and verified by courier at pickup'
                        : 'Physical inspection completed at pickup'}
                    </Text>
                  </View>
                  <View style={styles.verifiedCheckBadge}>
                    <Ionicons name="checkmark-circle" size={22} color="#16A34A" />
                  </View>
                </View>

                {loadingPhoto ? (
                  <View style={styles.photoLoadingBox}>
                    <ActivityIndicator size="small" color={colors.green} />
                    <Text style={styles.photoLoadingText}>Loading verified photo…</Text>
                  </View>
                ) : photoImageState === 'error' ? (
                  <Pressable
                    style={styles.photoErrorBox}
                    onPress={() => setPhotoAttempt((n) => n + 1)}
                    accessibilityRole="button"
                    accessibilityLabel="Retry loading the pickup photo"
                  >
                    <Ionicons name="refresh" size={18} color={colors.charcoal} />
                    <Text style={styles.photoErrorText}>Couldn't load the photo. Tap to retry.</Text>
                  </Pressable>
                ) : pickupPhotoUrl ? (
                  <Pressable
                    style={styles.photoFrame}
                    onPress={() => setPhotoViewerOpen(true)}
                    disabled={photoImageState !== 'loaded'}
                    accessibilityRole="imagebutton"
                    accessibilityLabel="Open the pickup photo"
                  >
                    <Image
                      // A new key per attempt makes a retry really re-request it.
                      key={`${pickupPhotoUrl}#${photoAttempt}`}
                      source={{ uri: pickupPhotoUrl }}
                      style={styles.photoImage}
                      resizeMode="cover"
                      // Phone photos are ~2000x4000; decode at the frame's
                      // size, not full resolution, for the thumbnail.
                      resizeMethod="resize"
                      onLoad={() => setPhotoImageState('loaded')}
                      onError={(e) => {
                        console.warn('[TrackOrder] pickup photo failed to load:', e?.nativeEvent?.error);
                        setPhotoImageState('error');
                      }}
                    />
                    {photoImageState === 'loading' ? (
                      <View style={styles.photoOverlay} pointerEvents="none">
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      </View>
                    ) : (
                      <View style={styles.photoZoomBadge} pointerEvents="none">
                        <Ionicons name="expand" size={14} color="#FFFFFF" />
                        <Text style={styles.photoZoomText}>Tap to view</Text>
                      </View>
                    )}
                  </Pressable>
                ) : (
                  <View style={styles.photoFallbackBox}>
                    <Ionicons name="shield-checkmark" size={20} color={colors.green} />
                    <Text style={styles.photoFallbackText}>
                      Package verified and secured by courier upon pickup.
                    </Text>
                  </View>
                )}
              </View>
            ) : null}
          </View>
          </ViewShot>
        ) : null}

        <PhotoViewer
          visible={photoViewerOpen && !!pickupPhotoUrl}
          uri={pickupPhotoUrl}
          title="Pickup photo"
          onClose={() => setPhotoViewerOpen(false)}
        />

        {selected && status === 'delivered' && !isHostHandled(selected) ? (
          <RateRiderPrompt orderId={selected.id} />
        ) : null}

        {selected && isTerminal ? (
          <View style={styles.terminalCard}>
            <Ionicons name="information-circle" size={24} color={colors.orange} />
            <Text style={styles.terminalText}>{ORDER_STATUS_LABELS[status]}</Text>
            {selected.status_reason ? (
              <Text style={styles.terminalReason}>{selected.status_reason}</Text>
            ) : null}
          </View>
        ) : selected && !isHostHandled(selected) ? (
          // Interstate shows the hosts' steps on InterstateOrderCard instead.
          <View style={styles.timelineCard}>
            <View style={styles.timelineHeader}>
              <Text style={styles.timelineTitle}>TRIP PROGRESS</Text>
              <StatusPill
                label={statusLabel}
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
                // Same rule as the rider's OrderStepper: a step is ticked as
                // soon as the order reaches it, and the dot sits on the next
                // one. (It used to put the dot on the reached step, so a
                // picked-up order showed "Picked Up" unticked here while the
                // rider's app had it ticked.)
                // `assigned` without accepted_by_rider_at is only an offer
                // the rider hasn't taken, so it counts as still `created`.
                // While no rider has accepted, nothing is ticked or marked
                // next — the finding-a-rider card says what's happening.
                const reached =
                  status === 'assigned' && !selected?.accepted_by_rider_at ? 0 : currentIndex;
                const done = reached >= stepIdx;
                const isCurrent = reached >= 1 && reached + 1 === stepIdx;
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
                        style={[styles.stepperLine, done && styles.stepperLineDone]}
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
      </>
      )}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.bg },
  pickerWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 16,
    paddingTop: 12,
    zIndex: 40,
  },
  pickerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.98)',
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: colors.border,
    ...elevation.md,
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
  mapWrap: {
    ...StyleSheet.absoluteFillObject,
  },
  map: { flex: 1 },
  navMetricBadge: {
    position: 'absolute',
    top: 76,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(15, 23, 42, 0.88)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    zIndex: 30,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  navMetricDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#10B981',
  },
  navMetricDotPulse: {
    backgroundColor: '#34D399',
  },
  navMetricBadgeActive: {
    backgroundColor: '#064E3B',
    borderWidth: 1,
    borderColor: '#059669',
  },
  navMetricText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: 0.3,
  },
  arrivedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0',
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 14,
  },
  arrivedIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#D1FAE5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  arrivedTitle: { fontSize: 13, fontWeight: '800', color: '#065F46' },
  arrivedText: { fontSize: 12, fontWeight: '600', color: '#047857', marginTop: 1 },
  codBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 14,
  },
  codIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  codTitle: { fontSize: 13, fontWeight: '800', color: '#92400E' },
  codText: { fontSize: 12, fontWeight: '600', color: '#B45309', marginTop: 1 },
  liveEtaBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0',
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginTop: 12,
  },
  liveEtaDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#10B981',
  },
  liveEtaText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#065F46',
  },
  sheetContainer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 35,
    backgroundColor: colors.bg,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: 'rgba(226, 232, 240, 0.9)',
    overflow: 'hidden',
    ...elevation.lg,
  },
  sheetContainerMin: {
    left: 16,
    right: 16,
    bottom: 12,
    borderRadius: 20,
    borderBottomWidth: 1,
    paddingBottom: 0,
  },
  sheetHandleArea: {
    alignItems: 'center',
    justifyContent: 'center',
    height: 32,
  },
  sheetHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: '#CBD5E1' },
  minimizeBtn: {
    position: 'absolute',
    right: 14,
    top: 2,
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
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderLeftWidth: 4,
    borderLeftColor: '#10B981',
    backgroundColor: '#FFFFFF',
  },
  minimizedLeft: { flex: 1, marginRight: 10 },
  minimizedTopRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 4 },
  minimizedTitle: { fontSize: 14, fontWeight: '800', color: '#1E293B' },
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
  sheet: { flexGrow: 0, backgroundColor: colors.bg },
  sheetContent: { padding: 16, paddingTop: 4, paddingBottom: 16 },
  routeNote: {
    color: colors.muted,
    fontSize: 12,
    marginBottom: 10,
    lineHeight: 16,
    backgroundColor: colors.softGray,
    padding: 8,
    borderRadius: radius.sm,
  },
  flagPinWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Lifts the pickup bubble's tail clear of the node pin (anchored at its centre).
  pickupBubbleWrap: { paddingBottom: 20 },
  flagPinBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#EA580C',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  flagPinNeedle: {
    width: 2,
    height: 6,
    backgroundColor: '#EA580C',
  },
  flagPinDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#EA580C',
  },
  skeletonContainer: {
    marginBottom: 16,
    gap: 12,
  },
  skeletonBanner: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  skeletonCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  skeletonHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  skeletonBlock: {
    backgroundColor: '#E2E8F0',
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
  courierCard: {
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
  courierHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  courierAvatarWrap: {
    position: 'relative',
  },
  courierAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#F0FDF4',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#DCFCE7',
  },
  courierBadgeShield: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#16A34A',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  courierPillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 4,
  },
  courierName: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.charcoal,
  },
  courierRatingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.full,
  },
  courierRatingText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#92400E',
  },
  courierVehicleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 3,
    flexWrap: 'wrap',
  },
  courierVehicleText: {
    fontSize: 12,
    color: colors.muted,
    fontWeight: '500',
  },
  courierPlatePill: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radius.xs,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  courierPlateText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.charcoal,
    letterSpacing: 0.5,
  },
  courierActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
  },
  courierMsgBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#F0FDF4',
    borderRadius: radius.full,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: '#86EFAC',
  },
  courierMsgBtnText: {
    color: '#16A34A',
    fontSize: 13,
    fontWeight: '700',
  },
  courierMsgBadge: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 5,
    backgroundColor: '#DC2626',
    alignItems: 'center',
    justifyContent: 'center',
  },
  courierMsgBadgeText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  courierCallBtn: {
    flex: 1,
    backgroundColor: '#EFF6FF',
    borderRadius: radius.full,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  reportRiderLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    gap: 5,
    marginTop: 12,
    paddingVertical: 2,
  },
  reportRiderText: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  cancelBtn: {
    alignItems: 'center',
    backgroundColor: '#FEECEC',
    borderRadius: radius.md,
    paddingVertical: 12,
  },
  cancelBtnText: { color: colors.danger, fontSize: 13, fontWeight: '700' },
  trackingLinkRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  trackingLinkBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#F0FDF4',
    borderRadius: radius.full,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: '#86EFAC',
  },
  trackingLinkBtnText: {
    color: '#16A34A',
    fontSize: 13,
    fontWeight: '700',
  },
  trackingLinkWaBtn: {
    width: 40,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F0FDF4',
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: '#86EFAC',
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
  // Shared by the receiver-phone and pickup-photo blocks now embedded inside
  // detailsCard — a top divider instead of each being its own card.
  detailsSection: {
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
  },
  photoHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
  },
  photoIconBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#F0FDF4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoHeaderTextCol: {
    flex: 1,
    flexShrink: 1,
  },
  verifiedCheckBadge: {
    marginLeft: 6,
  },
  photoTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.charcoal,
  },
  photoSubtitle: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 1,
  },
  photoLoadingBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 24,
    backgroundColor: '#F8FAFC',
    borderRadius: radius.md,
  },
  photoLoadingText: {
    fontSize: 12,
    color: colors.muted,
    fontWeight: '500',
  },
  photoFrame: {
    width: '100%',
    height: 200,
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: '#0F172A',
  },
  photoImage: {
    width: '100%',
    height: '100%',
  },
  photoOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoZoomBadge: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
    backgroundColor: 'rgba(15,23,42,0.7)',
  },
  photoZoomText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '600',
  },
  photoErrorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    backgroundColor: '#F8FAFC',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  photoErrorText: {
    flex: 1,
    fontSize: 12,
    color: colors.charcoal,
    fontWeight: '500',
  },
  photoFallbackBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    backgroundColor: '#F0FDF4',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: '#DCFCE7',
  },
  photoFallbackText: {
    fontSize: 12,
    color: '#166534',
    lineHeight: 16,
    fontWeight: '500',
    flex: 1,
  },
  detailsCard: {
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
  detailsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  detailsHeaderTitle: {
    flex: 1,
    fontSize: 11,
    fontWeight: '700',
    color: colors.muted,
    letterSpacing: 0.8,
  },
  detailsTimestamp: {
    fontSize: 11,
    color: colors.subtle,
    fontWeight: '500',
    marginBottom: 14,
  },
  snapshotBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.softGray,
  },
  detailsGrid: {
    gap: 10,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  detailsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  detailsLabel: {
    fontSize: 13,
    color: colors.muted,
    fontWeight: '500',
  },
  detailsValue: {
    fontSize: 13,
    color: colors.charcoal,
    fontWeight: '600',
  },
  detailsPrice: {
    fontSize: 15,
    color: colors.green,
    fontWeight: '800',
  },
  detailsExtraNote: { color: colors.muted, fontSize: 11, fontWeight: '600', marginTop: 2 },
  detailsFleetPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
  },
  detailsFleetText: {
    fontSize: 12,
    fontWeight: '700',
  },
  detailsRouteBox: {
    marginTop: 14,
    gap: 2,
  },
  routeItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  routeIconNode: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    marginTop: 1,
  },
  routeIconDropoff: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#FFF7ED',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#FED7AA',
    marginTop: 1,
  },
  routeConnector: {
    width: 2,
    height: 16,
    backgroundColor: '#E2E8F0',
    marginLeft: 12,
    marginVertical: 2,
  },
  routeTextCol: {
    flex: 1,
    flexShrink: 1,
  },
  routeLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.muted,
    letterSpacing: 0.5,
  },
  routeAddr: {
    fontSize: 13,
    color: colors.charcoal,
    fontWeight: '600',
    lineHeight: 18,
    marginTop: 1,
    flexWrap: 'wrap',
  },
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
  terminalReason: { color: colors.muted, fontSize: 13, lineHeight: 19, textAlign: 'center' },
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
