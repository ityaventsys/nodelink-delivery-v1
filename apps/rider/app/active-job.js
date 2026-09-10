import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Linking, Pressable, Alert, Modal } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ORDER_STATUS_LABELS } from '@nodelink/shared';
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import { colors, spacing, radius, typography, elevation, icons } from '../lib/theme';
import { Button } from '../components/Button';
import { SlideToConfirm } from '../components/SlideToConfirm';
import { OrderStepper } from '../components/OrderStepper';
import { StatusPill } from '../components/StatusPill';
import { GlassPanel } from '../components/GlassPanel';
import { EmptyState } from '../components/EmptyState';
import { getState, subscribe, updateActiveStatus, setActiveOrder } from '../lib/riderState';
import { updateOrderStatus, rejectOrder, acceptOrder, formatOrderRef, broadcastOrderLocation, stopOrderTracking } from '../lib/orders';
import { requestForegroundLocation, watchForegroundLocation } from '../lib/location';
import { pingLocation } from '../lib/presence';
import { formatKobo } from '../lib/payments';
import { getDirectionsRoute } from '../lib/directions';

const DARK_MAP_STYLE = [
  { elementType: 'geometry', stylers: [{ color: '#242f3e' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#242f3e' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#746855' }] },
  { featureType: 'administrative.locality', elementType: 'labels.text.fill', stylers: [{ color: '#d59563' }] },
  { featureType: 'poi', elementType: 'labels.text.fill', stylers: [{ color: '#d59563' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#263c3f' }] },
  { featureType: 'poi.park', elementType: 'labels.text.fill', stylers: [{ color: '#6b9a76' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#38414e' }] },
  { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#212a37' }] },
  { featureType: 'road', elementType: 'labels.text.fill', stylers: [{ color: '#9ca5b3' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#746855' }] },
  { featureType: 'road.highway', elementType: 'geometry.stroke', stylers: [{ color: '#1f2835' }] },
  { featureType: 'road.highway', elementType: 'labels.text.fill', stylers: [{ color: '#f3d19c' }] },
  { featureType: 'transit', elementType: 'geometry', stylers: [{ color: '#2f3948' }] },
  { featureType: 'transit.station', elementType: 'labels.text.fill', stylers: [{ color: '#d59563' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#17263c' }] },
  { featureType: 'water', elementType: 'labels.text.fill', stylers: [{ color: '#515c6d' }] },
  { featureType: 'water', elementType: 'labels.text.stroke', stylers: [{ color: '#17263c' }] },
];

const GOOGLE_MAPS_API_KEY = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY;
const FALLBACK_REGION = { latitude: 9.0765, longitude: 7.3986, latitudeDelta: 0.05, longitudeDelta: 0.05 };

function numberOf(...values) {
  const value = values.find((item) => item !== undefined && item !== null && item !== '');
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function pointFrom(order, prefix) {
  if (!order) return null;
  const lat = numberOf(
    order[`${prefix}_lat`],
    order[`${prefix}_latitude`],
    order[`${prefix}`]?.lat,
    order[`${prefix}`]?.latitude
  );
  const lng = numberOf(
    order[`${prefix}_lng`],
    order[`${prefix}_lon`],
    order[`${prefix}`]?.longitude,
    order[`${prefix}`]?.lng,
    order[`${prefix}`]?.lon,
    order[`${prefix}`]?.longitude
  );
  return lat !== null && lng !== null ? { latitude: lat, longitude: lng } : null;
}

export default function ActiveJobScreen() {
  const [state, setState] = useState(getState());
  const [riderLocation, setRiderLocation] = useState(null);
  const [justDelivered, setJustDelivered] = useState(false);
  const [completedOrder, setCompletedOrder] = useState(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const [routeCoordinates, setRouteCoordinates] = useState([]);
  const [routeMeta, setRouteMeta] = useState({ distanceKm: null, durationMins: null });
  const [navigating, setNavigating] = useState(false);
  const [copied, setCopied] = useState(false);
  const [mapTheme, setMapTheme] = useState('dark');
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [callModalVisible, setCallModalVisible] = useState(false);

  const mapRef = useRef(null);
  const currentRegionRef = useRef(null);
  const insets = useSafeAreaInsets();

  useEffect(() => subscribe(setState), []);

  // Poll / check unread customer messages for active order
  useEffect(() => {
    const currentOrderId = state.activeOrder?.id;
    if (!currentOrderId) return;
    let isMounted = true;
    const checkUnread = async () => {
      try {
        const { getUnreadChatCount } = await import('../lib/orderChat');
        const count = await getUnreadChatCount({ orderId: currentOrderId });
        if (isMounted) setUnreadChatCount(count);
      } catch (_) {}
    };
    checkUnread();
    const interval = setInterval(checkUnread, 4000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [state.activeOrder?.id]);

  // Track and broadcast location continuously to portal and customer
  useEffect(() => {
    let mounted = true;
    let subscription;

    const currentOrderId = state.activeOrder?.id;

    requestForegroundLocation().then(({ granted, position }) => {
      if (mounted && position?.coords) {
        setRiderLocation(position.coords);
        pingLocation(position.coords.latitude, position.coords.longitude).catch(() => {});
        if (currentOrderId) {
          broadcastOrderLocation(currentOrderId, position.coords).catch(() => {});
        }
      }
      if (granted) {
        watchForegroundLocation((next) => {
          if (mounted && next?.coords) {
            setRiderLocation(next.coords);
            pingLocation(next.coords.latitude, next.coords.longitude).catch(() => {});
            if (state.activeOrder?.id) {
              broadcastOrderLocation(state.activeOrder.id, next.coords).catch(() => {});
            }
          }
        }).then((sub) => {
          subscription = sub;
        });
      }
    });

    return () => {
      mounted = false;
      if (subscription?.remove) subscription.remove();
      stopOrderTracking();
    };
  }, [state.activeOrder?.id]);

  const order = state.activeOrder;
  const status = order?.status || null;

  const pickup = useMemo(() => pointFrom(order, 'pickup'), [order]);
  const dropoff = useMemo(() => pointFrom(order, 'dropoff'), [order]);

  const mapRegion = useMemo(() => {
    const point = riderLocation || pickup || dropoff;
    if (point?.latitude && point?.longitude) {
      return {
        latitude: point.latitude,
        longitude: point.longitude,
        latitudeDelta: 0.015,
        longitudeDelta: 0.015,
      };
    }
    return FALLBACK_REGION;
  }, [riderLocation, pickup, dropoff]);

  // Determine active route destination:
  // Since rider is already at the service node, destination is dropoff location
  const routeTarget = useMemo(() => {
    if (status === 'assigned') {
      return dropoff || pickup;
    }
    return dropoff || pickup;
  }, [status, dropoff, pickup]);

  // Fetch direction plot whenever rider location or route destination changes
  useEffect(() => {
    const origin = riderLocation || pickup;
    if (!origin || !routeTarget) return;

    let mounted = true;
    getDirectionsRoute(origin, routeTarget, GOOGLE_MAPS_API_KEY).then((res) => {
      if (!mounted) return;
      if (Array.isArray(res)) {
        setRouteCoordinates(res);
      } else if (res && res.coordinates) {
        setRouteCoordinates(res.coordinates);
        setRouteMeta({ distanceKm: res.distanceKm, durationMins: res.durationMins });
      }
    });

    return () => {
      mounted = false;
    };
  }, [riderLocation?.latitude, riderLocation?.longitude, routeTarget]);

  // Map camera centering:
  // When in transit / navigating: follow rider closely with zoomed driving perspective
  // Otherwise: fit route overview
  useEffect(() => {
    if (!mapRef.current) return;

    if (navigating && riderLocation) {
      mapRef.current.animateToRegion(
        {
          latitude: riderLocation.latitude,
          longitude: riderLocation.longitude,
          latitudeDelta: 0.006,
          longitudeDelta: 0.006,
        },
        800
      );
      return;
    }

    const points = [riderLocation, pickup, dropoff].filter(Boolean);
    if (points.length === 0) return;

    mapRef.current.fitToCoordinates(points, {
      edgePadding: { top: 96, right: 64, bottom: 120, left: 64 },
      animated: true,
    });
  }, [riderLocation, pickup, dropoff, navigating]);

  if (!order && !justDelivered) {
    return (
      <View style={[styles.container, styles.center]}>
        <EmptyState
          icon={icons.pickup}
          iconColor={colors.orange}
          title="No active job"
          body="Claim a delivery from the Jobs tab to see live routing here."
          actionLabel="Back to home"
          onAction={() => router.back()}
        />
      </View>
    );
  }

  const pickupAddress = order?.pickup_label || order?.pickup_address || 'Service Node Pickup';
  const dropoffAddress = order?.dropoff_label || order?.dropoff_address || 'Delivery Destination';
  const receiverPhone = order?.receiver_phone || order?.customer_phone;
  const pkgType = (order?.package_type || 'dry').toLowerCase();
  const isWet = pkgType === 'wet';
  const isFragile = pkgType === 'fragile';

  // Opens modern bottom sheet modal with In-App Call and Cellular options
  const handleCallCustomer = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setCallModalVisible(true);
  };

  const handleStartInAppCall = async () => {
    setCallModalVisible(false);
    if (!order?.id) return;
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      const { activeCallManager } = await import('../lib/activeCallManager');
      await activeCallManager.startOutboundCall({
        orderId: order.id,
        orderRef: order.reference || null,
        customerName: order.customer_name || 'Customer',
      });
    } catch (err) {
      Alert.alert(
        'Call initiation',
        err?.message || 'Could not place in-app call. You can call directly via phone dialer.'
      );
    }
  };

  const handleStartCellularCall = () => {
    setCallModalVisible(false);
    if (!receiverPhone) return;
    const cleanPhone = String(receiverPhone).replace(/\s+/g, '');
    Linking.openURL(`tel:${cleanPhone}`).catch(() => {
      Alert.alert('Phone dialer error', `Unable to open dialer with ${cleanPhone}`);
    });
  };

  // Navigate to live in-app Order Chat with customer
  const handleChatCustomer = () => {
    if (!order?.id) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    router.push({
      pathname: '/order-chat',
      params: {
        orderId: order.id,
        orderRef: order.reference || orderRef,
        customerName: order.customer_name || 'Customer',
      },
    });
  };

  // Re-center map perspective on rider location or route destination
  const handleRecenterMap = () => {
    if (!mapRef.current) return;
    const target = riderLocation || dropoff || pickup;
    if (target?.latitude && target?.longitude) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      mapRef.current.animateToRegion(
        {
          latitude: target.latitude,
          longitude: target.longitude,
          latitudeDelta: 0.008,
          longitudeDelta: 0.008,
        },
        500
      );
    }
  };

  // Reject order handler: clears assignment from DB and returns to Jobs
  const handleRejectOrder = () => {
    Alert.alert(
      'Decline this order?',
      'Are you sure you want to decline this delivery? It will be released back to the service node for other riders.',
      [
        { text: 'Keep order', style: 'cancel' },
        {
          text: 'Yes, decline',
          style: 'destructive',
          onPress: async () => {
            setRejecting(true);
            try {
              await rejectOrder(order.id);
              setActiveOrder(null);
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
              router.replace('/(main)/jobs');
            } catch (err) {
              Alert.alert('Could not decline order', err?.message || 'Please try again.');
            } finally {
              setRejecting(false);
            }
          },
        },
      ]
    );
  };

  const orderRef = order?.ref || order?.order_code || formatOrderRef(order?.id);

  const handleCopyOrderRef = () => {
    if (!orderRef) return;
    if (typeof navigator !== 'undefined' && navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(orderRef).catch(() => {});
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const isAccepted = Boolean(order?.accepted_by_rider_at);

  const handleAcceptOrder = async () => {
    if (accepting || !order?.id) return;
    setAccepting(true);
    try {
      const updated = await acceptOrder(order.id);
      setActiveOrder({
        ...order,
        status: 'assigned',
        accepted_by_rider_at: updated?.accepted_by_rider_at || new Date().toISOString(),
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (err) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      Alert.alert('Could not accept order', err?.message || 'Please try again.');
    } finally {
      setAccepting(false);
    }
  };

  // Status transitions:
  // When 'assigned': clicking action marks as Picked Up & enters In Transit, and starts in-app navigation
  // When 'in_transit': clicking action completes delivery
  const handleStatusUpdate = async (newStatus) => {
    if (updatingStatus || !order?.id) return;
    setUpdatingStatus(true);

    try {
      const updated = await updateOrderStatus(order.id, newStatus);

      if (newStatus === 'delivered') {
        const currentOrderCopy = updated || { ...order, status: 'delivered' };
        setCompletedOrder(currentOrderCopy);
        updateActiveStatus(newStatus);
        setNavigating(false);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        setJustDelivered(true);
        return;
      }

      // If transition to in_transit, turn on navigation mode
      if (newStatus === 'in_transit' || newStatus === 'picked_up') {
        setNavigating(true);
      }

      updateActiveStatus(newStatus);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (err) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      Alert.alert('Status update failed', err?.message || 'Please try again.');
    } finally {
      setUpdatingStatus(false);
    }
  };

  if (justDelivered) {
    const summaryOrder = completedOrder || order;
    const earningKobo =
      summaryOrder?.rider_earning_kobo ||
      (summaryOrder?.price_kobo ? Math.round(summaryOrder.price_kobo * 0.8) : 0);

    return (
      <View style={[styles.container, styles.celebrateContainer]}>
        <View style={styles.celebrateCard}>
          <View style={styles.successIcon}>
            <Ionicons name={icons.check} size={44} color={colors.white} />
          </View>
          <Text style={styles.successTitle}>Delivery Completed!</Text>
          <Text style={styles.successText}>
            Outstanding run. The package was marked delivered and recorded in the database.
          </Text>

          {earningKobo > 0 ? (
            <View style={styles.earningSummaryBox}>
              <Text style={styles.earningSummaryLabel}>YOUR EARNING</Text>
              <Text style={styles.earningSummaryAmount}>{formatKobo(earningKobo)}</Text>
              <Text style={styles.earningSummarySub}>Credited to your payout balance</Text>
            </View>
          ) : null}

          {summaryOrder?.ref ? (
            <View style={styles.orderSummaryMeta}>
              <Text style={styles.orderSummaryMetaLabel}>Order Reference</Text>
              <Text style={styles.orderSummaryMetaValue}>{summaryOrder.ref}</Text>
            </View>
          ) : null}

          <View style={styles.celebrateActions}>
            <Button
              onPress={() => router.replace('/(main)')}
              variant="primary"
              style={styles.celebrateBtn}
            >
              Return to Home
            </Button>
            <Button
              onPress={() => router.replace('/trips')}
              variant="secondary"
              style={styles.celebrateBtn}
            >
              View in Trip History
            </Button>
          </View>
        </View>
      </View>
    );
  }

  const rawEarning = order.rider_earning_kobo || (order.price_kobo ? Math.round(order.price_kobo * 0.8) : 0);

  return (
    <View style={styles.container}>
      {/* Map with plotted route from rider's node/position to dropoff */}
      <MapView
        key={`job-map-${mapTheme}`}
        ref={mapRef}
        style={styles.map}
        initialRegion={currentRegionRef.current || mapRegion}
        provider={GOOGLE_MAPS_API_KEY ? PROVIDER_GOOGLE : undefined}
        customMapStyle={mapTheme === 'dark' ? DARK_MAP_STYLE : []}
        userInterfaceStyle={mapTheme}
        onRegionChangeComplete={(region) => {
          currentRegionRef.current = region;
        }}
        onMapReady={() => {
          if (currentRegionRef.current) {
            mapRef.current?.animateToRegion(currentRegionRef.current, 0);
          }
        }}
        showsCompass={false}
        showsPointsOfInterest={false}
        rotateEnabled={false}
        pitchEnabled={false}
      >
        {/* Plotted Route Polyline to Dropoff */}
        {routeCoordinates.length > 0 ? (
          <>
            {/* Outer luminous path (Google Maps navigation glow) */}
            <Polyline
              coordinates={routeCoordinates}
              strokeColor="rgba(16, 185, 129, 0.28)"
              strokeWidth={8}
              lineCap="round"
              lineJoin="round"
            />
            {/* Crisp solid driving route line following streets */}
            <Polyline
              coordinates={routeCoordinates}
              strokeColor={colors.green}
              strokeWidth={4.5}
              lineCap="round"
              lineJoin="round"
            />
          </>
        ) : null}

        {riderLocation ? (
          <Marker
            coordinate={riderLocation}
            title="You"
            image={require('../assets/pins/rider.png')}
            anchor={{ x: 0.5, y: 0.5 }}
            zIndex={25}
          />
        ) : null}

        {pickup ? (
          <Marker
            coordinate={pickup}
            title="Pickup Node"
            description={pickupAddress}
            image={require('../assets/pins/pickup.png')}
            anchor={{ x: 0.5, y: 0.5 }}
            zIndex={10}
          />
        ) : null}

        {dropoff ? (
          <Marker
            coordinate={dropoff}
            title="Dropoff Location"
            description={dropoffAddress}
            image={require('../assets/pins/dropoff.png')}
            anchor={{ x: 0.5, y: 0.5 }}
            zIndex={20}
          />
        ) : null}
      </MapView>

      {/* Close button */}
      <Pressable
        onPress={() => router.back()}
        style={[styles.closeButton, { top: insets.top + spacing.sm }]}
        accessibilityRole="button"
        accessibilityLabel="Close active job"
      >
        <Ionicons name="close" size={20} color={colors.charcoal} />
      </Pressable>

      {/* Floating Re-center Map FAB */}
      <Pressable
        onPress={handleRecenterMap}
        style={[styles.recenterFab, { top: insets.top + spacing.sm + 46 }]}
        accessibilityRole="button"
        accessibilityLabel="Re-center map"
      >
        <Ionicons name="navigate" size={18} color={colors.green} />
      </Pressable>

      {/* Map Light / Dark Theme Switcher FAB */}
      <Pressable
        onPress={() => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
          setMapTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
        }}
        style={[styles.mapThemeFab, { top: insets.top + spacing.sm + 92 }]}
        accessibilityRole="button"
        accessibilityLabel={`Switch to ${mapTheme === 'dark' ? 'light' : 'dark'} map`}
      >
        <Ionicons
          name={mapTheme === 'dark' ? 'sunny' : 'moon'}
          size={18}
          color={mapTheme === 'dark' ? '#F59E0B' : '#475569'}
        />
      </Pressable>

      {/* Route & Navigation badge showing distance and ETA */}
      {routeCoordinates.length > 0 ? (
        <View style={[styles.navigatingBadge, { top: insets.top + spacing.sm }]}>
          <View
            style={[
              styles.navigatingDot,
              !(status === 'in_transit' || navigating) && { backgroundColor: colors.blue },
            ]}
          />
          <Text style={styles.navigatingText}>
            {status === 'in_transit' || navigating ? 'Navigating' : 'Dropoff Route'}
            {routeMeta.distanceKm ? ` • ${routeMeta.distanceKm} km` : ''}
            {routeMeta.durationMins ? ` (~${routeMeta.durationMins} mins)` : ''}
          </Text>
        </View>
      ) : null}

      <GlassPanel style={styles.sheet} contentStyle={styles.sheetInner} strong intensity={32}>
        <ScrollView showsVerticalScrollIndicator={false}>
          <View style={styles.handle} />

          {/* Header: Order Ref & Payout amount (clean, without 80% label) */}
          <View style={styles.header}>
            <View>
              <Text style={styles.screenLabel}>Active job</Text>
              <Pressable
                onPress={handleCopyOrderRef}
                style={styles.orderRefRow}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Copy order reference"
              >
                <Text style={styles.orderRef}>{orderRef}</Text>
                <Ionicons
                  name={copied ? 'checkmark-circle' : 'copy-outline'}
                  size={14}
                  color={copied ? colors.green : colors.muted}
                />
                {copied ? <Text style={styles.copiedText}>Copied</Text> : null}
              </Pressable>
            </View>
            <View style={styles.headerRight}>
              <StatusPill
                label={
                  status === 'assigned' && !isAccepted
                    ? 'Offer Received'
                    : ORDER_STATUS_LABELS[status] || status
                }
                variant={status === 'in_transit' || status === 'picked_up' ? 'green' : 'orange'}
                pulse
              />
              <View style={styles.headerEarningTag}>
                <Ionicons name="wallet-outline" size={13} color={colors.green} />
                <Text style={styles.headerEarningText}>{formatKobo(rawEarning)}</Text>
              </View>
            </View>
          </View>

          {status === 'assigned' && !isAccepted ? (
            <View style={styles.offerBanner}>
              <Ionicons name="flash" size={16} color={colors.orange} />
              <Text style={styles.offerBannerText}>
                New job offer! Tap "Accept Delivery" below to claim.
              </Text>
            </View>
          ) : null}

          <OrderStepper currentStatus={status} />

          {/* Package Specs Badge Row */}
          <View style={styles.packageRow}>
            <View
              style={[
                styles.packageTypeBadge,
                isFragile
                  ? styles.packageTypeFragile
                  : isWet
                  ? styles.packageTypeWet
                  : styles.packageTypeDry,
              ]}
            >
              <Ionicons
                name={isFragile ? 'shield-outline' : isWet ? 'water-outline' : 'cube-outline'}
                size={13}
                color={isFragile ? '#B45309' : isWet ? colors.blue : colors.charcoal}
              />
              <Text
                style={[
                  styles.packageTypeText,
                  isFragile
                    ? styles.packageTypeTextFragile
                    : isWet
                    ? styles.packageTypeTextWet
                    : styles.packageTypeTextDry,
                ]}
              >
                {isFragile
                  ? 'FRAGILE (HANDLE WITH CARE)'
                  : isWet
                  ? 'WET (LIQUIDS / FOOD)'
                  : 'DRY GOODS'}
              </Text>
            </View>

            {order.package_weight_kg ? (
              <View style={styles.packageWeightBadge}>
                <Ionicons name="scale-outline" size={13} color={colors.muted} />
                <Text style={styles.packageWeightText}>{order.package_weight_kg} kg</Text>
              </View>
            ) : null}
          </View>

          {order.package_description ? (
            <View style={styles.packageDescBox}>
              <Text style={styles.packageDescText}>"{order.package_description}"</Text>
            </View>
          ) : null}

          {/* Pickup Section (Service Node) */}
          <View style={styles.section}>
            <View style={styles.locationRow}>
              <View style={[styles.locationIcon, { backgroundColor: colors.softGreen }]}>
                <Ionicons name={icons.pickup} size={20} color={colors.green} />
              </View>
              <View style={styles.locationText}>
                <Text style={[styles.sectionLabel, { color: colors.green }]}>Pickup (Your Service Node)</Text>
                <Text style={styles.address}>{pickupAddress}</Text>
              </View>
            </View>
          </View>

          {/* Dropoff Section */}
          <View style={styles.section}>
            <View style={styles.locationRow}>
              <View style={[styles.locationIcon, { backgroundColor: colors.softOrange }]}>
                <Ionicons name={icons.dropoff} size={20} color={colors.orange} />
              </View>
              <View style={styles.locationText}>
                <Text style={[styles.sectionLabel, { color: colors.orange }]}>Dropoff Destination</Text>
                <Text style={styles.address}>{dropoffAddress}</Text>
              </View>
            </View>
          </View>

          {/* Receiver Section with In-App Chat and Call */}
          <View style={styles.section}>
            <View style={styles.locationRow}>
              <View style={[styles.locationIcon, { backgroundColor: colors.softBlue }]}>
                <Ionicons name={icons.person} size={20} color={colors.blue} />
              </View>
              <View style={styles.locationText}>
                <Text style={[styles.sectionLabel, { color: colors.blue }]}>Customer / Receiver</Text>
                <Text style={styles.receiverName}>{order.customer_name || receiverPhone || 'Customer'}</Text>
                {receiverPhone ? <Text style={styles.phone}>{receiverPhone}</Text> : null}
              </View>
              <View style={styles.receiverActionIcons}>
                <Pressable
                  onPress={handleChatCustomer}
                  style={[styles.receiverMiniBtn, unreadChatCount > 0 && { backgroundColor: '#EFF6FF', borderColor: colors.blue }]}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Chat with customer"
                >
                  <Ionicons name="chatbubble-ellipses" size={18} color={colors.blue} />
                  {unreadChatCount > 0 ? (
                    <View style={styles.miniBadge}>
                      <Text style={styles.miniBadgeText}>{unreadChatCount}</Text>
                    </View>
                  ) : null}
                </Pressable>
                <Pressable
                  onPress={handleCallCustomer}
                  style={[styles.receiverMiniBtn, { backgroundColor: colors.softGreen, borderColor: colors.softGreen }]}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Call customer"
                >
                  <Ionicons name="call" size={18} color={colors.green} />
                </Pressable>
              </View>
            </View>
          </View>

          {/* Action CTAs:
              - If assigned: "Pick Up & Begin Transit" (primary) + "Reject Order" (danger outline)
              - If in_transit: "Complete Delivery" (primary)
              - Chat with Customer & Voice Call
          */}
          {/* Action CTAs */}
          <View style={styles.actionsContainer}>
            {status === 'assigned' && !isAccepted ? (
              <View style={styles.offerButtonGroup}>
                <Pressable
                  onPress={handleAcceptOrder}
                  disabled={accepting || rejecting}
                  style={({ pressed }) => [
                    styles.acceptOfferBtn,
                    pressed && styles.btnPressed,
                    accepting && styles.btnDisabled,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Accept delivery offer"
                >
                  {accepting ? (
                    <ActivityIndicator size="small" color={colors.white} />
                  ) : (
                    <>
                      <View style={styles.acceptIconWrap}>
                        <Ionicons name="checkmark" size={18} color={colors.white} />
                      </View>
                      <Text style={styles.acceptOfferText}>Accept Delivery Offer</Text>
                    </>
                  )}
                </Pressable>

                <Pressable
                  onPress={handleRejectOrder}
                  disabled={accepting || rejecting}
                  style={({ pressed }) => [
                    styles.declineOfferBtn,
                    pressed && styles.btnPressed,
                    rejecting && styles.btnDisabled,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Decline offer"
                >
                  {rejecting ? (
                    <ActivityIndicator size="small" color={colors.danger} />
                  ) : (
                    <>
                      <Ionicons name="close-circle-outline" size={18} color={colors.danger} />
                      <Text style={styles.declineOfferText}>Decline Offer</Text>
                    </>
                  )}
                </Pressable>
              </View>
            ) : status === 'assigned' && isAccepted ? (
              <>
                <SlideToConfirm
                  label="Slide to Confirm Pick Up"
                  completedLabel="Picked Up! In Transit..."
                  onConfirm={() => handleStatusUpdate('picked_up')}
                  loading={updatingStatus}
                  variant="green"
                  style={styles.slideConfirm}
                />

                <Button
                  onPress={handleRejectOrder}
                  loading={rejecting}
                  disabled={updatingStatus || rejecting}
                  variant="danger"
                  style={styles.rejectButton}
                >
                  Decline delivery
                </Button>
              </>
            ) : status === 'in_transit' || status === 'picked_up' ? (
              <SlideToConfirm
                label="Slide to Complete Delivery"
                completedLabel="Delivered Successfully!"
                onConfirm={() => handleStatusUpdate('delivered')}
                loading={updatingStatus}
                variant="green"
                style={styles.slideConfirm}
              />
            ) : null}

            {/* Dual Communication CTAs: In-App Chat + Voice Call */}
            <View style={styles.contactRow}>
              <Pressable
                onPress={handleChatCustomer}
                style={({ pressed }) => [
                  styles.chatActionBtn,
                  unreadChatCount > 0 && styles.chatActionBtnHighlight,
                  pressed && styles.btnPressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Chat with customer"
              >
                <View style={styles.chatActionInner}>
                  <View style={[styles.contactIconWrap, unreadChatCount > 0 && styles.contactIconWrapHighlight]}>
                    <Ionicons
                      name="chatbubble-ellipses"
                      size={18}
                      color={unreadChatCount > 0 ? colors.white : colors.green}
                    />
                  </View>
                  <View style={styles.contactTextCol}>
                    <Text
                      style={[
                        styles.chatActionText,
                        unreadChatCount > 0 && styles.chatActionTextHighlight,
                      ]}
                      numberOfLines={1}
                    >
                      Chat with Customer
                    </Text>
                    <Text
                      style={[
                        styles.chatActionSub,
                        unreadChatCount > 0 && styles.chatActionSubHighlight,
                      ]}
                      numberOfLines={1}
                    >
                      {unreadChatCount > 0 ? `${unreadChatCount} new msg` : 'Instant chat'}
                    </Text>
                  </View>
                </View>
                {unreadChatCount > 0 ? (
                  <View style={styles.unreadCountPill}>
                    <Text style={styles.unreadCountPillText}>{unreadChatCount}</Text>
                  </View>
                ) : null}
              </Pressable>

              <Pressable
                onPress={handleCallCustomer}
                style={({ pressed }) => [styles.callActionBtn, pressed && styles.btnPressed]}
                accessibilityRole="button"
                accessibilityLabel="Call customer"
              >
                <View style={styles.contactIconWrap}>
                  <Ionicons name={icons.call} size={18} color={colors.green} />
                </View>
                <View style={styles.contactTextCol}>
                  <Text style={styles.callActionText} numberOfLines={1}>Voice Call</Text>
                  <Text style={styles.callActionSub} numberOfLines={1}>Free in-app</Text>
                </View>
              </Pressable>
            </View>

            {/* Report Issue / Support CTA */}
            <Pressable
              onPress={() => {
                router.push({
                  pathname: '/support',
                  params: {
                    orderId: order?.id,
                    initialCategory: 'delay',
                    openModal: 'true',
                  },
                });
              }}
              style={({ pressed }) => [styles.reportIssueBtn, pressed && styles.btnPressed]}
              accessibilityRole="button"
              accessibilityLabel="Report delivery issue"
            >
              <Ionicons name="alert-circle-outline" size={19} color="#D97706" />
              <Text style={styles.reportIssueText}>Report delivery issue / Support</Text>
              <Ionicons name="chevron-forward" size={16} color="#94A3B8" style={{ marginLeft: 'auto' }} />
            </Pressable>
          </View>
        </ScrollView>
      </GlassPanel>

      {/* Modern Call Options Bottom Sheet Modal */}
      <Modal
        visible={callModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setCallModalVisible(false)}
      >
        <Pressable
          style={styles.modalOverlay}
          onPress={() => setCallModalVisible(false)}
        >
          <Pressable style={styles.callSheet} onPress={(e) => e.stopPropagation()}>
            <View style={styles.sheetHandle} />

            <View style={styles.callModalHeader}>
              <Text style={styles.callModalTitle}>Contact Customer</Text>
              <Text style={styles.callModalSubtitle}>
                {order?.customer_name || 'Customer'} • Order {orderRef}
              </Text>
            </View>

            {/* Option 1: In-App Voice Call */}
            <Pressable
              style={({ pressed }) => [styles.callOptionCard, pressed && styles.callOptionCardPressed]}
              onPress={handleStartInAppCall}
            >
              <View style={[styles.callOptionIconWrap, styles.callOptionIconWrapGreen]}>
                <Ionicons name="call" size={22} color={colors.white} />
              </View>
              <View style={styles.callOptionContent}>
                <View style={styles.callOptionTitleRow}>
                  <Text style={styles.callOptionTitle}>In-App Voice Call</Text>
                  <View style={styles.freeBadge}>
                    <Text style={styles.freeBadgeText}>Recommended • Free</Text>
                  </View>
                </View>
                <Text style={styles.callOptionDesc}>
                  HD internet voice call powered by NodeLink Relay
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
            </Pressable>

            {/* Option 2: Cellular Phone Call */}
            {receiverPhone ? (
              <Pressable
                style={({ pressed }) => [styles.callOptionCard, pressed && styles.callOptionCardPressed]}
                onPress={handleStartCellularCall}
              >
                <View style={[styles.callOptionIconWrap, styles.callOptionIconWrapSlate]}>
                  <Ionicons name="phone-portrait-outline" size={22} color="#334155" />
                </View>
                <View style={styles.callOptionContent}>
                  <View style={styles.callOptionTitleRow}>
                    <Text style={styles.callOptionTitle}>Cellular Phone Call</Text>
                    <View style={styles.cellularBadge}>
                      <Text style={styles.cellularBadgeText}>Cellular</Text>
                    </View>
                  </View>
                  <Text style={styles.callOptionDesc}>
                    {receiverPhone} (opens device phone dialer)
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
              </Pressable>
            ) : null}

            {/* Cancel Button */}
            <Pressable
              style={styles.callModalCancelBtn}
              onPress={() => setCallModalVisible(false)}
            >
              <Text style={styles.callModalCancelText}>Cancel</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  center: { alignItems: 'center', justifyContent: 'center' },
  map: { height: '42%' },
  closeButton: {
    position: 'absolute',
    right: spacing.md,
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.glassStrong,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.glassBorder,
    alignItems: 'center',
    justifyContent: 'center',
    ...elevation.sm,
    zIndex: 30,
  },
  recenterFab: {
    position: 'absolute',
    right: spacing.md,
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.glassStrong,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.glassBorder,
    alignItems: 'center',
    justifyContent: 'center',
    ...elevation.sm,
    zIndex: 30,
  },
  mapThemeFab: {
    position: 'absolute',
    right: spacing.md,
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.glassStrong,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.glassBorder,
    alignItems: 'center',
    justifyContent: 'center',
    ...elevation.sm,
    zIndex: 30,
  },
  navigatingBadge: {
    position: 'absolute',
    left: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: radius.full,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    ...elevation.sm,
    zIndex: 30,
  },
  navigatingDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.green,
  },
  navigatingText: {
    ...typography.caption,
    color: colors.charcoal,
    fontWeight: '700',
  },
  sheet: {
    flex: 1,
    marginTop: -28,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
    ...elevation.lg,
  },
  sheetInner: {
    flex: 1,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xl,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    marginBottom: spacing.md,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  headerRight: {
    alignItems: 'flex-end',
    gap: 4,
  },
  headerEarningTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.softGreen,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  headerEarningText: {
    ...typography.caption,
    color: colors.green,
    fontWeight: '700',
    fontSize: 13,
  },
  orderRefRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  orderRef: { ...typography.titleSm, color: colors.charcoal },
  copiedText: {
    ...typography.caption,
    color: colors.green,
    fontWeight: '700',
    fontSize: 11,
  },
  screenLabel: { ...typography.label, color: colors.muted, marginBottom: spacing.xs },
  packageRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  packageTypeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.sm,
  },
  packageTypeWet: {
    backgroundColor: colors.softBlue,
  },
  packageTypeFragile: {
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#F59E0B',
  },
  packageTypeDry: {
    backgroundColor: colors.surface,
  },
  packageTypeText: {
    ...typography.micro,
    fontWeight: '700',
    fontSize: 10,
  },
  packageTypeTextWet: {
    color: colors.blue,
  },
  packageTypeTextFragile: {
    color: '#B45309',
  },
  packageTypeTextDry: {
    color: colors.charcoal,
  },
  packageWeightBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.surface,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.sm,
  },
  packageWeightText: {
    ...typography.micro,
    color: colors.muted,
    fontWeight: '600',
  },
  packageDescBox: {
    backgroundColor: colors.surface,
    borderLeftWidth: 2,
    borderLeftColor: colors.green,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.xs,
    marginBottom: spacing.md,
  },
  packageDescText: {
    ...typography.caption,
    color: colors.muted,
    fontStyle: 'italic',
  },
  section: { marginBottom: spacing.lg },
  locationRow: { flexDirection: 'row', alignItems: 'flex-start' },
  locationIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: spacing.md,
  },
  locationText: { flex: 1 },
  sectionLabel: { ...typography.label, marginBottom: spacing.xs },
  address: { ...typography.body, color: colors.charcoal, lineHeight: 22 },
  receiverName: { ...typography.bodyStrong, color: colors.charcoal, marginBottom: spacing.xs },
  phone: { ...typography.caption, color: colors.muted },
  actionsContainer: {
    marginTop: spacing.md,
    gap: spacing.sm,
    paddingBottom: spacing.xl,
  },
  actionButton: { width: '100%' },
  rejectButton: { width: '100%' },
  callButton: { width: '100%' },
  helpButton: { width: '100%' },
  slideConfirm: {
    width: '100%',
    marginBottom: spacing.xs,
  },
  receiverCommRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    width: '100%',
  },
  commButton: {
    flex: 1,
  },
  receiverActionIcons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginLeft: spacing.sm,
  },
  receiverMiniBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  miniBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    backgroundColor: colors.red,
    borderRadius: 9,
    minWidth: 16,
    height: 16,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  miniBadgeText: {
    color: colors.white,
    fontSize: 10,
    fontWeight: '700',
  },
  offerButtonGroup: {
    width: '100%',
    gap: 10,
    marginBottom: spacing.xs,
  },
  acceptOfferBtn: {
    width: '100%',
    height: 52,
    borderRadius: 14,
    backgroundColor: '#00A884',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    ...elevation.sm,
  },
  acceptIconWrap: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  acceptOfferText: {
    ...typography.bodyStrong,
    fontSize: 16,
    color: colors.white,
    fontWeight: '700',
  },
  declineOfferBtn: {
    width: '100%',
    height: 46,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: 'rgba(239, 68, 68, 0.35)',
    backgroundColor: 'rgba(239, 68, 68, 0.05)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  declineOfferText: {
    ...typography.bodyStrong,
    fontSize: 14,
    color: colors.danger,
    fontWeight: '700',
  },
  btnPressed: {
    opacity: 0.82,
    transform: [{ scale: 0.98 }],
  },
  btnDisabled: {
    opacity: 0.6,
  },
  contactRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    width: '100%',
    marginTop: spacing.xs,
  },
  chatActionBtn: {
    flex: 1.25,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.white,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 10,
    ...elevation.xs,
  },
  chatActionBtnHighlight: {
    backgroundColor: '#0B5B4F',
    borderColor: '#0B5B4F',
  },
  chatActionInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  contactIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(0, 168, 132, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  contactIconWrapHighlight: {
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
  },
  contactTextCol: {
    flex: 1,
  },
  chatActionText: {
    ...typography.bodyStrong,
    fontSize: 13,
    color: colors.charcoal,
    fontWeight: '700',
  },
  chatActionTextHighlight: {
    color: colors.white,
  },
  chatActionSub: {
    fontSize: 10.5,
    color: colors.muted,
    marginTop: 1,
  },
  chatActionSubHighlight: {
    color: 'rgba(255, 255, 255, 0.8)',
  },
  callActionBtn: {
    flex: 0.95,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.white,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 10,
    ...elevation.xs,
  },
  callActionText: {
    ...typography.bodyStrong,
    fontSize: 13,
    color: colors.green,
    fontWeight: '700',
  },
  callActionSub: {
    fontSize: 10.5,
    color: colors.muted,
    marginTop: 1,
  },
  unreadCountPill: {
    backgroundColor: colors.red,
    borderRadius: 10,
    minWidth: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    marginLeft: 4,
  },
  unreadCountPillText: {
    color: colors.white,
    fontSize: 10,
    fontWeight: '700',
  },
  reportIssueBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 13,
    paddingHorizontal: 14,
    backgroundColor: '#FFFBEB',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#FDE68A',
    marginTop: spacing.xs,
  },
  reportIssueText: {
    ...typography.bodyStrong,
    fontSize: 13,
    color: '#B45309',
    fontWeight: '600',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'flex-end',
  },
  callSheet: {
    backgroundColor: colors.white,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: spacing.lg,
    paddingTop: 12,
    paddingBottom: 36,
    ...elevation.lg,
  },
  sheetHandle: {
    width: 44,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: '#CBD5E1',
    alignSelf: 'center',
    marginBottom: 16,
  },
  callModalHeader: {
    alignItems: 'center',
    marginBottom: spacing.lg,
  },
  callModalTitle: {
    ...typography.titleSm,
    fontSize: 19,
    fontWeight: '800',
    color: colors.charcoal,
  },
  callModalSubtitle: {
    ...typography.caption,
    color: colors.muted,
    marginTop: 3,
    fontSize: 13,
  },
  callOptionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    backgroundColor: '#F8FAFC',
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    marginBottom: 12,
  },
  callOptionCardPressed: {
    backgroundColor: '#F1F5F9',
    borderColor: '#CBD5E1',
  },
  callOptionIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  callOptionIconWrapGreen: {
    backgroundColor: '#00A884',
  },
  callOptionIconWrapSlate: {
    backgroundColor: '#E2E8F0',
  },
  callOptionContent: {
    flex: 1,
  },
  callOptionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  callOptionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.charcoal,
  },
  freeBadge: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  freeBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#15803D',
  },
  cellularBadge: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  cellularBadgeText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#64748B',
  },
  callOptionDesc: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 3,
  },
  callModalCancelBtn: {
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F1F5F9',
    borderRadius: 14,
    marginTop: 4,
  },
  callModalCancelText: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.charcoal,
  },
  recenterFab: {
    position: 'absolute',
    right: spacing.lg,
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 30,
    ...elevation.md,
    borderWidth: 1,
    borderColor: 'rgba(0, 0, 0, 0.08)',
  },
  celebrateContainer: {
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
  },
  celebrateCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: spacing.xl,
    alignItems: 'center',
    ...elevation.md,
  },
  successIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.lg,
  },
  successTitle: { ...typography.title, color: colors.charcoal, marginBottom: spacing.sm },
  successText: {
    ...typography.body,
    color: colors.muted,
    textAlign: 'center',
    marginBottom: spacing.md,
  },
  earningSummaryBox: {
    width: '100%',
    backgroundColor: colors.softGreen,
    borderRadius: radius.md,
    padding: spacing.md,
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  earningSummaryLabel: {
    ...typography.label,
    color: colors.green,
    letterSpacing: 0.8,
    marginBottom: 2,
  },
  earningSummaryAmount: {
    ...typography.hero,
    fontSize: 28,
    lineHeight: 34,
    color: colors.green,
    marginBottom: 2,
  },
  earningSummarySub: {
    ...typography.caption,
    color: colors.muted,
  },
  orderSummaryMeta: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    width: '100%',
    paddingHorizontal: spacing.sm,
    marginBottom: spacing.lg,
  },
  orderSummaryMetaLabel: {
    ...typography.caption,
    color: colors.muted,
  },
  orderSummaryMetaValue: {
    ...typography.bodyStrong,
    color: colors.charcoal,
  },
  celebrateActions: {
    width: '100%',
    gap: spacing.sm,
  },
  celebrateBtn: {
    width: '100%',
  },
  offerBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.softOrange,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    marginTop: spacing.sm,
    marginBottom: spacing.xs,
  },
  offerBannerText: {
    ...typography.caption,
    color: colors.orange,
    fontWeight: '700',
    flex: 1,
  },
});
