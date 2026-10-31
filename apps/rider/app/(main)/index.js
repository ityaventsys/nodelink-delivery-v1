import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
  Dimensions,
  Pressable,
  Image,
  Alert,
  Linking,
  Modal,
  ScrollView,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import MapView, { Circle, Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, radius, typography, elevation, icons } from '../../lib/theme';
import * as Haptics from 'expo-haptics';
import { getDirectionsRoute } from '../../lib/directions';
import { resolveVehicleHeading, getVehiclePin } from '../../lib/bearing';
import { Button } from '../../components/Button';
import { StatusPill } from '../../components/StatusPill';
import { Avatar } from '../../components/Avatar';
import { GlassPanel } from '../../components/GlassPanel';
import { OrderStepper } from '../../components/OrderStepper';
import { ActiveZoneModal } from '../../components/ActiveZoneModal';
import { ContactCallModal } from '../../components/ContactCallModal';
import { PickupPhotoModal } from '../../components/PickupPhotoModal';
import DriverServiceSelectorModal from '../../components/ride/DriverServiceSelectorModal';
import RideOfferModal from '../../components/ride/RideOfferModal';
import { DRIVER_SERVICES } from '@nodelink/shared';
import { uploadPickupPhoto } from '../../lib/pickupPhoto';
import { useTabBarClearance } from '../../components/FloatingTabBar';
import { AccountSkeleton } from '../../components/Skeleton';
import { EmptyState } from '../../components/EmptyState';
import {
  getState,
  subscribe,
  checkInToNode,
  checkOut as clearLocalCheckOut,
  setActiveOrder,
  setActiveJobs,
  removeJob,
  selectJob,
  getJobsAwaitingPickup,
} from '../../lib/riderState';
import { JobSwitcher } from '../../components/JobSwitcher';
import { ArrivedButton } from '../../components/ArrivedButton';
import { DisciplineBlockCard, DisciplineBanner } from '../../components/DisciplineCard';
import { useDiscipline, refreshDiscipline, isRiderBlockedError } from '../../lib/discipline';
import { getJobTarget, targetPoint } from '../../lib/jobTarget';
import { isReturning } from '../../lib/returns';
import { checkArrival } from '../../lib/arrivalWatch';
import { OtherJobMarkers } from '../../components/OtherJobMarkers';
import { presenceStore } from '../../lib/presenceStore';
import { fetchActiveNodes } from '../../lib/nodes';
import {
  requestForegroundLocation,
  watchForegroundLocation,
  getCachedLocation,
} from '../../lib/location';
import { checkIn as checkInPresence, checkOut as checkOutPresence } from '../../lib/presence';
import {
  notePresencePosition,
  pingPresenceNow,
  markCheckedInNow,
  onAutoCheckOut,
  requestBackgroundPresencePermission,
} from '../../lib/presenceHeartbeat';
import {
  fetchActiveOrdersForRider,
  updateOrderStatus,
  startTrip,
  markPickedUp,
  cancelAcceptedOrder,
  formatOrderRef,
  normalizeOrder,
  isActiveJobStatus,
  broadcastOrderLocation,
  pingOrderDeliveryLocation,
} from '../../lib/orders';
import { session } from '../../lib/session';
import { fetchRiderLiveProfile } from '../../lib/riderProfile';
import { supabase } from '../../lib/supabaseClient';
import { getRiderDebtStatus, formatKobo, calculateOrderSplit } from '../../lib/payments';
import { onNetworkRestored } from '../../lib/network';
import { ensureLocationPermission, openAppSettings } from '../../lib/permissions';

const DEFAULT_REGION = { latitude: 9.082, longitude: 8.6753, latitudeDelta: 8, longitudeDelta: 8 };
// The app-review demo node's geofence covers the whole globe (portal 0100);
// a circle that size doesn't render. Drawing only — check-in uses radius_m.
const MAX_DRAWN_RADIUS_M = 50000;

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

function distanceBetween(from, to) {
  const earthRadius = 6371000;
  const latitudeDelta = ((to.latitude - from.latitude) * Math.PI) / 180;
  const longitudeDelta = ((to.longitude - from.longitude) * Math.PI) / 180;
  const latitudeOne = (from.latitude * Math.PI) / 180;
  const latitudeTwo = (to.latitude * Math.PI) / 180;
  const value =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(latitudeOne) * Math.cos(latitudeTwo) * Math.sin(longitudeDelta / 2) ** 2;
  return earthRadius * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

function formatDistance(distance) {
  return distance < 1000 ? `${Math.round(distance)} m` : `${(distance / 1000).toFixed(1)} km`;
}

function formatNaira(kobo) {
  const amount = Math.round(Number(kobo || 0) / 100);
  return '₦' + amount.toLocaleString('en-NG');
}

const CANCEL_REASONS = [
  'Customer unreachable / delayed pickup',
  'Package oversized or damaged',
  'Vehicle mechanical breakdown',
  'Extreme weather or route obstruction',
  'Other dispatch issue',
];

export default function Home() {
  const tabBarClearance = useTabBarClearance();
  const insets = useSafeAreaInsets();
  const [state, setState] = useState(getState());
  const [riderSession, setRiderSession] = useState(null);
  const [nodes, setNodes] = useState([]);
  const [location, setLocation] = useState(getCachedLocation());
  const [locationGranted, setLocationGranted] = useState(false);
  const [locationLoading, setLocationLoading] = useState(true);
  const [nodesLoading, setNodesLoading] = useState(true);
  const [nodesError, setNodesError] = useState('');
  const [locationAttempt, setLocationAttempt] = useState(0);
  const [presenceLoading, setPresenceLoading] = useState(false);
  const [presenceError, setPresenceError] = useState('');
  const [mapTheme, setMapTheme] = useState('light');
  const [refreshing, setRefreshing] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0); // bumps on manual refresh to redraw routes
  const [nodeRoute, setNodeRoute] = useState(null);
  const [deliveryRoute, setDeliveryRoute] = useState(null);
  const [updatingJob, setUpdatingJob] = useState(false);
  const [activeZone, setActiveZone] = useState(null);
  const [zoneModalVisible, setZoneModalVisible] = useState(false);
  const [cancelModalVisible, setCancelModalVisible] = useState(false);
  const [callModalVisible, setCallModalVisible] = useState(false);
  const [selectedCancelReason, setSelectedCancelReason] = useState(CANCEL_REASONS[0]);
  const [pickupPhotoUri, setPickupPhotoUri] = useState(null);
  const [pickupPhotoModalVisible, setPickupPhotoModalVisible] = useState(false);
  const [pickupPhotoError, setPickupPhotoError] = useState('');
  const [vehicleType, setVehicleType] = useState('motorcycle');
  const [callTarget, setCallTarget] = useState('sender');
  const [driverService, setDriverService] = useState(DRIVER_SERVICES.BOTH);
  const [serviceModalVisible, setServiceModalVisible] = useState(false);
  const [rideOfferModalVisible, setRideOfferModalVisible] = useState(false);
  const [pendingRideOffer, setPendingRideOffer] = useState(null);
  const [isJobCardMinimized, setIsJobCardMinimized] = useState(false);

  const discipline = useDiscipline();
  const isBlocked = Boolean(discipline.data?.block);

  const mapRef = useRef(null);
  const hasCenteredOnMount = useRef(false);
  const prevLocationRef = useRef(null);
  const headingRef = useRef(0);

  // 1. Initial bootstrap: fetch session & presence
  useEffect(() => {
    session.get().then((sess) => {
      setRiderSession(sess);
      if (sess?.riderId || sess?.phone) {
        fetchRiderLiveProfile(sess?.riderId, sess?.phone)
          .then((prof) => {
            if (prof && (prof.first_name || prof.full_name)) {
              const bestName = prof.first_name || prof.full_name;
              setRiderSession((prev) => ({ ...prev, name: bestName, first_name: prof.first_name }));
            }
          })
          .catch(() => {});
      }
      if (sess?.riderId) {
        fetchActiveOrdersForRider(sess.riderId)
          .then((jobs) => {
            if (jobs.length > 0) setActiveJobs(jobs);
          })
          .catch(() => {});

        supabase
          .from('rider_vehicle_details')
          .select('vehicle_type')
          .eq('riders_account_id', sess.riderId)
          .maybeSingle()
          .then(({ data }) => {
            if (data?.vehicle_type) setVehicleType(data.vehicle_type);
          })
          .catch(() => {});
      }
    });

    presenceStore.get().then((storedNode) => {
      if (storedNode && !getState().currentNode) {
        checkInToNode(storedNode);
      }
    });
    return subscribe(setState);
  }, []);

  // The presence heartbeat found the rider outside the node's geofence and
  // the server checked them out.
  useEffect(
    () =>
      onAutoCheckOut(({ nodeName }) => {
        setPresenceError(
          nodeName
            ? `You left ${nodeName}, so you've been checked out. Check in again to receive orders.`
            : "You left the service node, so you've been checked out. Check in again to receive orders."
        );
      }),
    []
  );

  // Discipline state (portal 0088): read it when Home opens. A sanction closes
  // the rider's check-in server-side, so mirror that here once no job is held.
  useEffect(() => {
    refreshDiscipline().catch(() => {});
  }, []);

  useEffect(() => {
    if (!isBlocked || !state.currentNode || state.activeJobs.length > 0) return;
    clearLocalCheckOut();
    presenceStore.clear().catch(() => {});
  }, [isBlocked, state.currentNode, state.activeJobs.length]);

  // 2. Continuous sync of active order for the rider
  useEffect(() => {
    if (!riderSession?.riderId) return;
    let isMounted = true;

    const syncActiveJob = async () => {
      try {
        const jobs = await fetchActiveOrdersForRider(riderSession.riderId);
        if (isMounted) setActiveJobs(jobs);
      } catch (_) {}
    };

    const timer = setInterval(syncActiveJob, 5000);
    return () => {
      isMounted = false;
      clearInterval(timer);
    };
  }, [riderSession?.riderId, state.activeOrder?.status, state.activeJobs.length]);

  // 3. UNIFIED FULL PAGE REFRESH (Refreshes GPS, Nodes, Active Orders, Presence)
  const reloadFullPage = useCallback(async (isManual = false) => {
    if (isManual) {
      setRefreshing(true);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }

    // Refresh active service nodes
    try {
      setNodesLoading(true);
      const activeNodes = await fetchActiveNodes();
      setNodes(activeNodes || []);
      setNodesError('');
    } catch (err) {
      setNodesError(err?.message || 'Could not load service nodes.');
    } finally {
      setNodesLoading(false);
    }

    // Refresh active rider order
    try {
      const sess = riderSession || (await session.get());
      if (sess?.riderId) {
        const jobs = await fetchActiveOrdersForRider(sess.riderId);
        if (jobs.length > 0) setActiveJobs(jobs);
      }
    } catch (_) {}

    // Refresh GPS location and ping presence
    try {
      let { granted, position } = await requestForegroundLocation();
      if (!granted && isManual) {
        // Rider asked for a position update: explain how to fix it.
        const perm = await ensureLocationPermission({ showDialog: true });
        if (perm.granted) ({ granted, position } = await requestForegroundLocation());
      }
      setLocationGranted(granted);
      if (position?.coords) {
        setLocation((prev) => {
          if (prev) prevLocationRef.current = prev;
          return position.coords;
        });
        if (isManual) {
          // Show the rider where they are now, and get the server's
          // inside/outside verdict for their node right away.
          mapRef.current?.animateToRegion(
            {
              latitude: position.coords.latitude,
              longitude: position.coords.longitude,
              latitudeDelta: 0.009,
              longitudeDelta: 0.009,
            },
            600
          );
          pingPresenceNow(position.coords).catch(() => {});
        } else {
          notePresencePosition(position.coords);
        }
        const heldIds = getState().activeJobs.map((j) => j.id);
        if (heldIds.length > 0) {
          // One ping keeps every held order's dot live (server fans it out);
          // broadcast goes to each order's own tracking channel.
          pingOrderDeliveryLocation(heldIds[0], position.coords.latitude, position.coords.longitude).catch(() => {});
          broadcastOrderLocation(heldIds, position.coords).catch(() => {});
        }
      }
    } catch (_) {
    } finally {
      setLocationLoading(false);
      if (isManual) {
        setRefreshTick((t) => t + 1);
        setLocationAttempt((n) => n + 1); // restarts the GPS watcher if it died
        setRefreshing(false);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
    }
  }, [riderSession, state.activeJobs.length]);

  // Initial load on mount
  useEffect(() => {
    reloadFullPage(false);
  }, [reloadFullPage]);

  // AUTO-REFRESH ON INTERNET RESTORED: As soon as network reconnects, reload everything automatically!
  useEffect(() => {
    const unsubscribe = onNetworkRestored(() => {
      reloadFullPage(false);
    });
    return unsubscribe;
  }, [reloadFullPage]);

  // GPS Foreground Watcher
  useFocusEffect(
    React.useCallback(() => {
      let mounted = true;
      let watcher;
      setLocationLoading(true);
      requestForegroundLocation()
        .then(({ granted, position }) => {
          if (!mounted) return;
          setLocationGranted(granted);
          if (position?.coords) {
            setLocation(position.coords);
            const heldIds = getState().activeJobs.map((j) => j.id);
            if (heldIds.length > 0) {
              pingOrderDeliveryLocation(heldIds[0], position.coords.latitude, position.coords.longitude).catch(() => {});
              broadcastOrderLocation(heldIds, position.coords).catch(() => {});
            }
          }
          setLocationLoading(false);
          if (granted) {
            watchForegroundLocation((nextPosition) => {
              if (mounted && nextPosition?.coords) {
                setLocation((prev) => {
                  if (prev) prevLocationRef.current = prev;
                  return nextPosition.coords;
                });
                notePresencePosition(nextPosition.coords);
                checkArrival(nextPosition.coords).catch(() => {});
                const heldIds = getState().activeJobs.map((j) => j.id);
                if (heldIds.length > 0) {
                  pingOrderDeliveryLocation(heldIds[0], nextPosition.coords.latitude, nextPosition.coords.longitude).catch(() => {});
                  broadcastOrderLocation(heldIds, nextPosition.coords).catch(() => {});
                }
              }
            }).then((sub) => {
              if (mounted) watcher = sub;
              else sub.remove();
            });
          }
        })
        .catch(() => mounted && setLocationLoading(false));
      return () => {
        mounted = false;
        watcher?.remove();
      };
    }, [locationAttempt, state.activeJobs.length])
  );

  const activeOrder = state.activeOrder;
  const isOnActiveJob = isActiveJobStatus(activeOrder);

  // Extract delivery points
  const dropoffPoint = useMemo(() => {
    if (!activeOrder) return null;
    const lat = activeOrder.dropoff_lat || activeOrder.dropoff_latitude;
    const lng = activeOrder.dropoff_lng || activeOrder.dropoff_longitude;
    return lat && lng ? { latitude: Number(lat), longitude: Number(lng) } : null;
  }, [activeOrder]);

  // Destination for active delivery routing:
  // If 'assigned': target is pickup location
  // If 'picked_up' or 'in_transit': target is dropoff destination
  // Never the other end as a fallback — a missing pickup pin routes to the
  // pickup node instead (lib/jobTarget.js).
  const activeJobTarget = useMemo(
    () => (isOnActiveJob ? getJobTarget(activeOrder, nodes) : null),
    [isOnActiveJob, activeOrder, nodes]
  );
  const activeTargetLat = targetPoint(activeJobTarget)?.latitude;
  const activeTargetLng = targetPoint(activeJobTarget)?.longitude;
  const activeDeliveryTarget = useMemo(
    () => (activeTargetLat != null ? { latitude: activeTargetLat, longitude: activeTargetLng } : null),
    [activeTargetLat, activeTargetLng]
  );

  // 1. DELIVERY ROUTE CALCULATION (when on active delivery)
  useEffect(() => {
    if (!isOnActiveJob || !activeDeliveryTarget || !location) {
      setDeliveryRoute(null);
      return;
    }
    let mounted = true;
    const origin = { latitude: location.latitude, longitude: location.longitude };
    const dest = { latitude: activeDeliveryTarget.latitude, longitude: activeDeliveryTarget.longitude };

    getDirectionsRoute(origin, dest)
      .then((res) => {
        if (!mounted) return;
        if (Array.isArray(res)) {
          setDeliveryRoute({ coordinates: res, distanceKm: null, durationMins: null });
        } else if (res && res.coordinates) {
          setDeliveryRoute(res);
        }
        if (mapRef.current) {
          mapRef.current.fitToCoordinates([origin, dest], {
            edgePadding: { top: 90, right: 40, bottom: 270, left: 40 },
            animated: true,
          });
        }
      })
      .catch(() => {});

    return () => {
      mounted = false;
    };
  }, [isOnActiveJob, activeDeliveryTarget?.latitude, activeDeliveryTarget?.longitude, Math.round((location?.latitude || 0) * 1000), Math.round((location?.longitude || 0) * 1000), refreshTick]);

  // 2. NODE ROUTE CALCULATION (when NOT on active delivery)
  const nearest = useMemo(() => {
    if (isOnActiveJob || !location || nodes.length === 0) return null;
    return nodes
      .map((node) => {
        const distance = distanceBetween(location, { latitude: node.lat, longitude: node.lng });
        return { node, distance, inside: distance <= node.radius_m };
      })
      .sort((a, b) => a.distance - b.distance)[0];
  }, [isOnActiveJob, location, nodes]);

  const checkedIn = Boolean(state.currentNode);

  useEffect(() => {
    if (isOnActiveJob || checkedIn || !nearest?.node || !location) {
      setNodeRoute(null);
      return;
    }
    let mounted = true;
    const origin = { latitude: location.latitude, longitude: location.longitude };
    const dest = { latitude: nearest.node.lat, longitude: nearest.node.lng };

    getDirectionsRoute(origin, dest)
      .then((res) => {
        if (!mounted) return;
        if (Array.isArray(res)) {
          setNodeRoute({ coordinates: res, distanceKm: null, durationMins: null });
        } else if (res && res.coordinates) {
          setNodeRoute(res);
        }
      })
      .catch(() => {});

    return () => {
      mounted = false;
    };
  }, [isOnActiveJob, checkedIn, nearest?.node?.id, Math.round((location?.latitude || 0) * 1000), Math.round((location?.longitude || 0) * 1000), refreshTick]);

  const activeRouteCoordinates = useMemo(() => {
    if (isOnActiveJob && deliveryRoute?.coordinates?.length > 0) {
      return deliveryRoute.coordinates;
    }
    if (nodeRoute?.coordinates?.length > 0) {
      return nodeRoute.coordinates;
    }
    return null;
  }, [isOnActiveJob, deliveryRoute?.coordinates, nodeRoute?.coordinates]);

  const vehicleHeading = useMemo(() => {
    const resolved = resolveVehicleHeading({
      location,
      prevLocation: prevLocationRef.current,
      routeCoordinates: activeRouteCoordinates,
      lastHeading: headingRef.current,
    });
    headingRef.current = resolved;
    return resolved;
  }, [location?.latitude, location?.longitude, location?.heading, activeRouteCoordinates]);

  const centerOnUser = (animated = true, delta = 0.012) => {
    if (!mapRef.current) return;
    const target =
      location ||
      activeDeliveryTarget ||
      (nearest?.node ? { latitude: nearest.node.lat, longitude: nearest.node.lng } : null);
    if (target) {
      mapRef.current.animateToRegion(
        {
          latitude: target.latitude,
          longitude: target.longitude,
          latitudeDelta: delta,
          longitudeDelta: delta,
        },
        animated ? 600 : 0
      );
    }
  };

  // Auto-center map on rider location as soon as first GPS coordinate arrives
  useEffect(() => {
    if (location?.latitude && location?.longitude && !hasCenteredOnMount.current) {
      hasCenteredOnMount.current = true;
      centerOnUser(true, 0.009);
    }
  }, [location?.latitude, location?.longitude]);

  // Dynamic Status Header Information
  const status = isOnActiveJob
    ? { label: activeOrder.status === 'in_transit' ? 'In transit' : 'On job', variant: 'orange', pulse: true }
    : checkedIn
      ? { label: 'Available', variant: 'green', pulse: true }
      : nodesError
        ? { label: 'Offline', variant: 'danger', pulse: false }
        : { label: 'Offline', variant: 'muted', pulse: false };

  const headerNode = isOnActiveJob
    ? isReturning(activeOrder)
      ? 'Returning to Sender'
      : activeOrder.status === 'assigned'
      ? 'Heading to Pickup'
      : activeOrder.status === 'picked_up'
      ? 'Package Picked Up'
      : 'In Transit to Dropoff'
    : checkedIn
      ? `At ${state.currentNode.name}`
      : nodesError
        ? 'Connection Offline'
        : 'Not checked in';

  const mapRegion = location
    ? {
        latitude: location.latitude,
        longitude: location.longitude,
        latitudeDelta: 0.025,
        longitudeDelta: 0.025,
      }
    : activeDeliveryTarget
      ? {
          latitude: activeDeliveryTarget.latitude,
          longitude: activeDeliveryTarget.longitude,
          latitudeDelta: 0.025,
          longitudeDelta: 0.025,
        }
      : nodes[0]
        ? { latitude: nodes[0].lat, longitude: nodes[0].lng, latitudeDelta: 0.025, longitudeDelta: 0.025 }
        : DEFAULT_REGION;

  const zoneLabel = checkedIn
    ? 'Checked in'
    : locationLoading
      ? 'Locating…'
      : !locationGranted
        ? 'Location needed'
        : nodesError
          ? 'Network Offline'
          : nearest?.inside
            ? 'Inside service node'
            : nearest
              ? 'Outside service node'
              : 'No service nodes nearby';
  const zoneColor = checkedIn
    ? colors.green
    : nodesError
      ? '#EF4444'
      : nearest?.inside
        ? colors.green
        : colors.orange;

  if (!riderSession) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <View style={styles.sessionLoading}>
          <AccountSkeleton />
        </View>
      </SafeAreaView>
    );
  }

  // ----------------------------------------------------------------
  // ----------------------------------------------------------------
  // ACTIVE ORDER ACTION HANDLERS (Direct execution from Home Screen)
  // ----------------------------------------------------------------
  const handleMarkPickedUpAction = async () => {
    if (!activeOrder?.id || updatingJob) return;

    // Constraint: Rider must snap first state of item before proceeding to pickup
    // Instruction: "just use validation message, don't disable any button"
    if (!pickupPhotoUri) {
      setPickupPhotoError('Snap a photo of the item before confirming pickup.');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      Alert.alert(
        'Pickup Photo Required',
        'Please snap a photo of the parcel showing the first state of the item before proceeding to pickup.',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Snap Photo',
            onPress: () => {
              setPickupPhotoError('');
              setPickupPhotoModalVisible(true);
            },
          },
        ]
      );
      return;
    }

    setUpdatingJob(true);
    setPickupPhotoError('');
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      // 1. Upload the photo to private 'pickup-photos' bucket
      const photoPath = await uploadPickupPhoto(activeOrder.id, pickupPhotoUri);

      // 2. Mark order picked up with photo path argument
      const updated = await markPickedUp(activeOrder.id, photoPath);
      setActiveOrder(updated || { ...activeOrder, status: 'picked_up', package_pickup_photo_path: photoPath });
      setPickupPhotoUri(null);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});

      // Batch: stay at the node until every accepted job is loaded (the
      // server only checks the rider out after the LAST accepted pickup).
      // Jump to the next parcel still waiting to be picked up.
      const nextToLoad = getJobsAwaitingPickup().find((j) => j.id !== activeOrder.id);
      if (nextToLoad) {
        selectJob(nextToLoad.id);
        Alert.alert(
          'Parcel loaded',
          'Stay at the node — you have another parcel to pick up before you leave.'
        );
      }
    } catch (err) {
      console.error('[HomeScreen] Pickup error:', err);
      Alert.alert('Pickup Error', err?.message || 'Could not mark order as picked up.');
    } finally {
      setUpdatingJob(false);
    }
  };

  const handleStartTripAction = async () => {
    if (!activeOrder?.id || updatingJob) return;

    // Validation message rather than a disabled button (house style): don't
    // leave the node with accepted parcels still unloaded.
    const stillToLoad = getJobsAwaitingPickup().filter((j) => j.id !== activeOrder.id);
    if (stillToLoad.length > 0) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      Alert.alert(
        'Load your other parcels first',
        `You still have ${stillToLoad.length} accepted parcel${stillToLoad.length === 1 ? '' : 's'} to pick up at the node.`,
        [
          { text: 'Not now', style: 'cancel' },
          { text: 'Go to next parcel', onPress: () => selectJob(stillToLoad[0].id) },
        ]
      );
      return;
    }

    setUpdatingJob(true);
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      const updated = await startTrip(activeOrder.id);
      setActiveOrder(updated || { ...activeOrder, status: 'in_transit' });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (err) {
      Alert.alert('Trip Start Error', err?.message || 'Could not start trip.');
    } finally {
      setUpdatingJob(false);
    }
  };

  const handlePromptCancelOrder = () => {
    if (!activeOrder?.id || updatingJob) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setCancelModalVisible(true);
  };

  const handleConfirmCancelOrder = async () => {
    if (!activeOrder?.id || updatingJob) return;
    setUpdatingJob(true);
    setCancelModalVisible(false);
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      await cancelAcceptedOrder(activeOrder.id, selectedCancelReason);
      removeJob(activeOrder.id);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      Alert.alert('Order Cancelled', 'The delivery order has been released back to the node queue.');
    } catch (err) {
      Alert.alert('Cancel Error', err?.message || 'Could not cancel order.');
    } finally {
      setUpdatingJob(false);
    }
  };

  const handleOpenActiveJob = () => {
    if (!activeOrder?.id) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    router.push({ pathname: '/active-job', params: { orderId: activeOrder.id } });
  };

  const isPickupStage = activeOrder?.status === 'assigned' || activeOrder?.status === 'picked_up';

  const handleCallSender = async () => {
    setCallTarget('sender');
    const { activeCallManager } = await import('../../lib/activeCallManager');
    if (activeCallManager.isCallActive()) {
      Alert.alert(
        'Call Already in Progress',
        activeCallManager.hasIncomingCall()
          ? 'You have an incoming call ringing. Please answer or decline the call first.'
          : 'You are already on an active call. Please end the current call before placing a new one.'
      );
      return;
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setCallModalVisible(true);
  };

  const handleStartInAppCall = async () => {
    setCallModalVisible(false);
    if (!activeOrder?.id) return;
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      const { activeCallManager } = await import('../../lib/activeCallManager');
      await activeCallManager.startOutboundCall({
        orderId: activeOrder.id,
        orderRef,
        customerName: activeOrder.customer_name || activeOrder.sender_name || 'Sender',
      });
    } catch (err) {
      Alert.alert(
        'Call Initiation',
        err?.message || 'Could not place in-app call. You can call directly via phone dialer.'
      );
    }
  };

  const handleStartCellularCallSender = () => {
    setCallModalVisible(false);
    const phone = activeOrder?.customer_phone || activeOrder?.sender_phone || activeOrder?.pickup_phone;
    if (!phone) {
      Alert.alert('Sender Phone', 'Phone number not available for sender.');
      return;
    }
    const cleanPhone = String(phone).replace(/\s+/g, '');
    Linking.openURL(`tel:${cleanPhone}`).catch(() => {
      Alert.alert('Dialer Error', `Unable to open phone dialer with ${cleanPhone}`);
    });
  };

  const handleStartCellularCallRecipient = () => {
    setCallModalVisible(false);
    const phone = activeOrder?.receiver_phone || activeOrder?.recipient_phone || activeOrder?.dropoff_contact_phone;
    if (!phone) {
      Alert.alert('Recipient Phone', 'Phone number not available for recipient.');
      return;
    }
    const cleanPhone = String(phone).replace(/\s+/g, '');
    Linking.openURL(`tel:${cleanPhone}`).catch(() => {
      Alert.alert('Dialer Error', `Unable to open phone dialer with ${cleanPhone}`);
    });
  };

  const handleChatContact = () => {
    if (!activeOrder?.id) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    router.push({
      pathname: '/order-chat',
      params: {
        orderId: activeOrder.id,
        orderRef: activeOrder.reference || formatOrderRef(activeOrder.id),
        customerName: isPickupStage
          ? (activeOrder.customer_name || 'Merchant')
          : (activeOrder.receiver_name || 'Recipient'),
      },
    });
  };

  // ----------------------------------------------------------------
  // SERVICE NODE PRESENCE ACTIONS (When NOT on active delivery)
  // ----------------------------------------------------------------
  const handleCheckIn = async () => {
    const locPerm = await ensureLocationPermission({ showDialog: true });
    if (!locPerm.granted) {
      setLocationGranted(false);
      return;
    }
    setLocationGranted(true);

    if (!nearest?.inside || presenceLoading) return;
    setPresenceLoading(true);
    setPresenceError('');
    try {
      const debtCap = await getRiderDebtStatus();
      if (debtCap.isBlocked) {
        setPresenceError(`Debt limit reached (≥ ${formatNaira(debtCap.maxDebtKobo)}). Remit commission in Earnings & Remittance to continue dispatch.`);
        return;
      }
      await checkInPresence(riderSession, nearest.node.id, location?.latitude, location?.longitude);
      // Check-in already stored this position server-side; next ping in 30s.
      markCheckedInNow();
      checkInToNode(nearest.node);
      presenceStore.set(nearest.node).catch(() => {});
      requestBackgroundPresencePermission().catch(() => {});
    } catch (error) {
      if (isRiderBlockedError(error)) {
        // Suspended / on hold / deactivated: the discipline card that replaces
        // this button explains it, so don't show a generic error.
        await refreshDiscipline({ force: true });
      } else {
        setPresenceError(error?.message || 'Could not check in at this service node.');
      }
    } finally {
      setPresenceLoading(false);
    }
  };

  const handleCheckOut = async () => {
    if (presenceLoading || isOnActiveJob) return;
    setPresenceLoading(true);
    setPresenceError('');
    try {
      await checkOutPresence(riderSession);
      clearLocalCheckOut();
      await presenceStore.clear().catch(() => {});
    } catch (error) {
      const msg = (error?.message || '').toLowerCase();
      if (msg.includes('no active') || msg.includes('not active')) {
        clearLocalCheckOut();
        await presenceStore.clear().catch(() => {});
      } else {
        setPresenceError(error?.message || 'Could not check out from this service node.');
      }
    } finally {
      setPresenceLoading(false);
    }
  };

  const orderRef = isOnActiveJob ? formatOrderRef(activeOrder) : '';
  const orderSplit = calculateOrderSplit(activeOrder?.price_kobo || 0);
  const orderEarning = isOnActiveJob
    ? activeOrder.rider_earning_kobo != null
      ? activeOrder.rider_earning_kobo
      : orderSplit.riderEarningKobo
    : 0;
  const isFragile = activeOrder?.package_type?.toLowerCase() === 'fragile';
  const isWet = activeOrder?.package_type?.toLowerCase() === 'wet';
  const isCash =
    activeOrder?.payment_method === 'cash' ||
    activeOrder?.payment_mode === 'cash' ||
    activeOrder?.payment_mode === 'cod' ||
    activeOrder?.payment_mode === 'pod';
  const customerRating =
    activeOrder?.customer_rating != null
      ? Number(activeOrder.customer_rating).toFixed(1)
      : '5.0';
  const pickupNode = nodes.find((n) => n.id === activeOrder?.pickup_node_id) || null;
  const pickupNodeName = activeOrder?.pickup_node_name || activeOrder?.node_name || pickupNode?.name || 'Service Node';
  const pickupLabel = pickupNodeName;
  const senderName = activeOrder?.customer_name || activeOrder?.sender_name || 'Sender / Merchant';
  const senderPhone = activeOrder?.customer_phone || activeOrder?.sender_phone || activeOrder?.pickup_phone || '';
  const senderInstructions = activeOrder?.pickup_instructions || activeOrder?.pickup_notes || '';
  const recipientName =
    activeOrder?.receiver_name ||
    activeOrder?.recipient_name ||
    activeOrder?.receiver?.name ||
    activeOrder?.recipient?.name ||
    activeOrder?.dropoff_contact_name ||
    'Recipient';
  const recipientPhone =
    activeOrder?.receiver_phone ||
    activeOrder?.recipient_phone ||
    activeOrder?.dropoff_contact_phone ||
    '';
  const dropoffAddress =
    activeOrder?.dropoff_address ||
    activeOrder?.dropoff_label ||
    activeOrder?.delivery_address ||
    activeOrder?.destination_address ||
    'Delivery Destination';
  const dropoffLabel = dropoffAddress;
  const targetAddress = isOnActiveJob
    ? activeOrder.status === 'assigned' || isReturning(activeOrder)
      ? pickupLabel
      : dropoffAddress
    : '';

  return (
    <View style={styles.container}>
      {/* ================================================================ */}
      {/* FULL-SCREEN MAP DISPLAY                                         */}
      {/* ================================================================ */}
      <MapView
        ref={mapRef}
        style={StyleSheet.absoluteFillObject}
        provider={PROVIDER_GOOGLE}
        initialRegion={mapRegion}
        customMapStyle={mapTheme === 'dark' ? DARK_MAP_STYLE : []}
        toolbarEnabled={false}
        showsMyLocationButton={false}
        mapPadding={{
          top: 80,
          right: 16,
          bottom: isOnActiveJob
            ? 160 + tabBarClearance
            : 230 + tabBarClearance,
          left: 16,
        }}
        showsUserLocation={false}
        showsCompass
        showsBuildings
        scrollEnabled
        zoomEnabled
        rotateEnabled={false}
        pitchEnabled={false}
      >
        {/* -------------------------------------------------------- */}
        {/* SCENARIO A: ON ACTIVE ORDER -> SHOW ORDER ROUTE & PINS   */}
        {/* -------------------------------------------------------- */}
        {isOnActiveJob ? (
          <>
            {/* Delivery Route Polyline */}
            {deliveryRoute?.coordinates?.length > 0 ? (
              <>
                <Polyline
                  coordinates={deliveryRoute.coordinates}
                  strokeColor="rgba(16, 185, 129, 0.4)"
                  strokeWidth={8}
                  lineCap="round"
                  lineJoin="round"
                />
                <Polyline
                  coordinates={deliveryRoute.coordinates}
                  strokeColor="#10B981"
                  strokeWidth={5}
                  lineCap="round"
                  lineJoin="round"
                />
              </>
            ) : null}

            {/* Rider Location Pin with Pulsing Halo */}
            {location ? (
              <>
                <Circle
                  center={{ latitude: location.latitude, longitude: location.longitude }}
                  radius={28}
                  fillColor="rgba(16, 185, 129, 0.18)"
                  strokeColor="rgba(16, 185, 129, 0.45)"
                  strokeWidth={1.5}
                  zIndex={12}
                />
                <Marker
                  coordinate={{ latitude: location.latitude, longitude: location.longitude }}
                  title="You (Rider)"
                  anchor={{ x: 0.5, y: 0.5 }}
                  flat={true}
                  rotation={vehicleHeading}
                  image={getVehiclePin(vehicleType)}
                  zIndex={25}
                />
              </>
            ) : null}

            {/* Active Destination Pin */}
            {activeOrder.status === 'assigned' ? (
              activeDeliveryTarget ? (
                <Marker
                  coordinate={activeDeliveryTarget}
                  title="Pickup Point"
                  description={activeOrder.pickup_label || 'Collect package here'}
                  anchor={{ x: 0.5, y: 0.9 }}
                  image={require('../../assets/pins/pickup.png')}
                  zIndex={15}
                  accessibilityLabel="Pickup location marker"
                  accessibilityHint="Tap to view pickup details"
                />
              ) : null
            ) : dropoffPoint ? (
              <Marker
                coordinate={dropoffPoint}
                title="Dropoff Destination"
                description={activeOrder.dropoff_label || 'Deliver package here'}
                anchor={{ x: 0.5, y: 0.9 }}
                image={require('../../assets/pins/dropoff.png')}
                zIndex={15}
                accessibilityLabel="Dropoff destination marker"
                accessibilityHint="Tap to view dropoff details"
              />
            ) : null}

            {/* Other jobs in the batch (up to 3 held at once) */}
            <OtherJobMarkers jobs={state.activeJobs} selectedId={activeOrder.id} />
          </>
        ) : (
          /* -------------------------------------------------------- */
          /* SCENARIO B: NO ACTIVE ORDER -> SHOW NODE MAP & ROUTE     */
          /* -------------------------------------------------------- */
          <>
            {!checkedIn && nodeRoute?.coordinates?.length > 0 ? (
              <>
                <Polyline
                  coordinates={nodeRoute.coordinates}
                  strokeColor="rgba(16, 185, 129, 0.35)"
                  strokeWidth={7}
                  lineCap="round"
                  lineJoin="round"
                />
                <Polyline
                  coordinates={nodeRoute.coordinates}
                  strokeColor="#10B981"
                  strokeWidth={4}
                  lineCap="round"
                  lineJoin="round"
                />
              </>
            ) : null}

            {location ? (
              <>
                <Circle
                  center={{ latitude: location.latitude, longitude: location.longitude }}
                  radius={28}
                  fillColor="rgba(16, 185, 129, 0.18)"
                  strokeColor="rgba(16, 185, 129, 0.45)"
                  strokeWidth={1.5}
                  zIndex={8}
                />
                <Marker
                  coordinate={{ latitude: location.latitude, longitude: location.longitude }}
                  title="You"
                  anchor={{ x: 0.5, y: 0.5 }}
                  image={getVehiclePin(vehicleType)}
                  flat={true}
                  rotation={vehicleHeading}
                  zIndex={20}
                  accessibilityLabel="Your current location"
                  accessibilityHint="Shows your position on the map"
                />
              </>
            ) : null}

            {nodes.map((node) => {
              const isCheckedIn = state.currentNode?.id === node.id;
              const isTargetNearest = !checkedIn && nearest?.node?.id === node.id;
              return (
                <React.Fragment key={node.id}>
                  <Marker
                    coordinate={{ latitude: node.lat, longitude: node.lng }}
                    title={node.name}
                    description={node.address || 'NodeLink Service Node'}
                    image={require('../../assets/pins/node.png')}
                    zIndex={isCheckedIn ? 9 : 5}
                    accessibilityLabel={`Service node: ${node.name}`}
                    accessibilityHint={isCheckedIn ? "Currently checked in at this node" : isTargetNearest ? "Nearest service node - tap to check in" : "Service node location"}
                  />
                  <Circle
                    center={{ latitude: node.lat, longitude: node.lng }}
                    radius={Math.min(node.radius_m, MAX_DRAWN_RADIUS_M)}
                    fillColor={
                      isCheckedIn
                        ? 'rgba(16, 185, 129, 0.22)'
                        : isTargetNearest
                        ? 'rgba(59, 130, 246, 0.16)'
                        : 'rgba(59, 130, 246, 0.07)'
                    }
                    strokeColor={
                      isCheckedIn
                        ? '#10B981'
                        : isTargetNearest
                        ? '#3B82F6'
                        : 'rgba(59, 130, 246, 0.32)'
                    }
                    strokeWidth={isCheckedIn ? 3 : 2}
                  />
                </React.Fragment>
              );
            })}
          </>
        )}
      </MapView>

      {/* TOP FLOATING RIDER PROFILE HEADER (DYNAMIC ISLAND PILL) */}
      <SafeAreaView edges={['top']} style={styles.mapHeaderSafe} pointerEvents="box-none">
        <Pressable
          onPress={() => router.push('/(main)/account')}
          style={({ pressed }) => [styles.headerPress, pressed && styles.btnPressed]}
          accessibilityRole="button"
          accessibilityLabel="Open rider profile"
          accessibilityHint="View your account details and settings"
        >
          <GlassPanel style={styles.headerGlass} contentStyle={styles.headerInner} strong intensity={35}>
            <Avatar name={riderSession.name} size="xs" tone={isOnActiveJob ? 'orange' : 'green'} />
            <View style={styles.headerCopy}>
              <View style={styles.headerNameRow}>
                <Text style={styles.name} numberOfLines={1}>
                  {riderSession.first_name || riderSession.name || 'Rider Partner'}
                </Text>
                <Ionicons name="shield-checkmark" size={13} color="#10B981" />
              </View>
              <View style={styles.headerNodeRow}>
                <Ionicons
                  name={isOnActiveJob ? 'navigate' : checkedIn ? 'business' : 'location-outline'}
                  size={11}
                  color={isOnActiveJob ? colors.orange : checkedIn ? colors.green : '#94A3B8'}
                />
                <Text style={[styles.headerNode, !checkedIn && !isOnActiveJob && styles.headerNodeOffline]} numberOfLines={1}>
                  {headerNode}
                </Text>
              </View>
            </View>
            <StatusPill label={status.label} variant={status.variant} pulse={status.pulse} size="sm" />
            <Ionicons name="chevron-forward" size={13} color="#94A3B8" />
          </GlassPanel>
        </Pressable>

        {/* DRIVER SERVICE MODE SELECTOR PILL */}
        <Pressable
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
            setServiceModalVisible(true);
          }}
          style={styles.serviceSelectorPill}
          accessibilityRole="button"
          accessibilityLabel="Change driver service mode"
        >
          <Ionicons
            name={
              driverService === DRIVER_SERVICES.RIDES
                ? 'car-sport'
                : driverService === DRIVER_SERVICES.DELIVERIES
                ? 'cube'
                : 'flash'
            }
            size={13}
            color={
              driverService === DRIVER_SERVICES.RIDES
                ? '#16A34A'
                : driverService === DRIVER_SERVICES.DELIVERIES
                ? colors.blue
                : '#D97706'
            }
          />
          <Text style={styles.serviceSelectorPillText}>
            {driverService === DRIVER_SERVICES.RIDES
              ? 'Rides (Roaming)'
              : driverService === DRIVER_SERVICES.DELIVERIES
              ? 'Deliveries (Node)'
              : 'All Services (Both)'}
          </Text>
          <Ionicons name="chevron-down" size={12} color="#64748B" />
        </Pressable>

        {/* Dynamic Route Info Pill (Distance & Duration if navigating) */}
        {isOnActiveJob && deliveryRoute?.distanceKm != null ? (
          <View style={styles.routeInfoPill}>
            <Ionicons name="compass-outline" size={14} color="#0284C7" />
            <Text style={styles.routeInfoPillText}>
              {isReturning(activeOrder) ? 'Sender in ' : activeOrder.status === 'assigned' ? 'Pickup in ' : 'Dropoff in '}
              {deliveryRoute.distanceKm} km
              {deliveryRoute.durationMins ? ` (${Math.round(deliveryRoute.durationMins)} mins)` : ''}
            </Text>
          </View>
        ) : null}

        {/* Warning notice, or the block reminder while finishing accepted jobs */}
        <DisciplineBanner showBlock={isOnActiveJob} style={styles.disciplineBanner} />
      </SafeAreaView>

      {/* FLOATING MAP FABS */}
      <View style={styles.mapActionsStack} pointerEvents="box-none">
        {/* Unified Full-Page Refresh Button: Refreshes GPS, Nodes, Orders, Presence */}
        <Pressable
          onPress={() => reloadFullPage(true)}
          disabled={refreshing}
          accessibilityRole="button"
          accessibilityLabel="Refresh all app data and GPS location"
          style={styles.mapFab}
        >
          {refreshing ? (
            <ActivityIndicator size="small" color={colors.green} />
          ) : (
            <Ionicons name="refresh" size={20} color={colors.green} />
          )}
        </Pressable>

        {/* TEST RIDE OFFER SIMULATOR */}
        <Pressable
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
            setRideOfferModalVisible(true);
          }}
          style={[styles.mapFab, { backgroundColor: '#F0FDF4', borderColor: '#86EFAC' }]}
          accessibilityRole="button"
          accessibilityLabel="Simulate Ride Offer Alert"
        >
          <Ionicons name="car-sport" size={18} color={colors.green} />
        </Pressable>

        <Pressable
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
            setMapTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
          }}
          accessibilityRole="button"
          accessibilityLabel="Toggle map theme"
          style={styles.mapFab}
        >
          <Ionicons
            name={mapTheme === 'dark' ? 'sunny' : 'moon'}
            size={19}
            color={mapTheme === 'dark' ? '#F59E0B' : '#475569'}
          />
        </Pressable>

        <Pressable
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            centerOnUser(true, 0.0055);
          }}
          accessibilityRole="button"
          accessibilityLabel="Center on my location"
          style={styles.mapFab}
        >
          <Ionicons name="navigate" size={20} color="#10B981" />
        </Pressable>
      </View>

      {/* ================================================================ */}
      {/* SLEEK BOTTOM CARD (ABOVE TAB BAR)                               */}
      {/* ================================================================ */}
      <View style={[styles.bottomCardContainer, { bottom: tabBarClearance + 10 }]} pointerEvents="box-none">
        {isOnActiveJob ? (
          isJobCardMinimized ? (
            /* ------------------------------------------------------------ */
            /* SCENARIO 1A: MINIMIZED ACTIVE ORDER PILL (FULL SCREEN MAP)   */
            /* ------------------------------------------------------------ */
            <Pressable
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                setIsJobCardMinimized(false);
              }}
              style={[styles.bottomStatusCard, styles.minimizedJobCard]}
              accessibilityRole="button"
              accessibilityLabel="Expand active delivery card"
            >
              <View style={styles.minimizedLeft}>
                <View
                  style={[
                    styles.jobStagePill,
                    styles.minimizedStagePill,
                    activeOrder.status === 'in_transit'
                      ? styles.jobStageGreen
                      : activeOrder.status === 'picked_up'
                      ? styles.jobStageBlue
                      : styles.jobStageOrange,
                  ]}
                >
                  <View style={styles.pulseDotInner} />
                  <Text style={styles.jobStagePillText}>
                    {isReturning(activeOrder)
                      ? 'RETURNING'
                      : activeOrder.status === 'in_transit'
                      ? 'IN TRANSIT'
                      : activeOrder.status === 'picked_up'
                      ? 'PICKED UP'
                      : 'HEADING TO PICKUP'}
                  </Text>
                </View>
                <Text style={styles.minimizedDestText} numberOfLines={1}>
                  {state.activeJobs.length > 1
                    ? `Job ${state.activeJobs.findIndex((j) => j.id === activeOrder.id) + 1}/${state.activeJobs.length} · `
                    : ''}
                  {activeOrder.status === 'assigned' || isReturning(activeOrder)
                    ? `To: ${pickupNodeName}`
                    : `To: ${recipientName || dropoffAddress}`}
                </Text>
              </View>

              <View style={styles.minimizedRight}>
                <View style={styles.minimizedEarnBadge}>
                  <Text style={styles.minimizedEarnSub}>Earning</Text>
                  <Text style={styles.minimizedEarnAmount}>{formatNaira(orderEarning)}</Text>
                </View>
                <View style={styles.expandChevronCircle}>
                  <Ionicons name="chevron-up" size={18} color="#10B981" />
                </View>
              </View>
            </Pressable>
          ) : (
            /* ------------------------------------------------------------ */
            /* SCENARIO 1B: EXPANDED ACTIVE ORDER CONTROL CARD              */
            /* ------------------------------------------------------------ */
            <View style={[styles.bottomStatusCard, styles.activeJobCard]}>
              <Pressable
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  setIsJobCardMinimized(true);
                }}
                style={styles.cardDragHandleArea}
                accessibilityRole="button"
                accessibilityLabel="Minimize active delivery card"
              >
                <View style={styles.cardDragHandle} />
              </Pressable>

              <JobSwitcher
                jobs={state.activeJobs}
                selectedId={activeOrder.id}
                onSelect={selectJob}
              />

              {/* Header: Stage Pill, Ref, Earning & Minimize button */}
              <View style={styles.activeJobHeaderRow}>
                <View style={styles.activeJobBadgeCol}>
                  <View
                    style={[
                      styles.jobStagePill,
                      activeOrder.status === 'in_transit'
                        ? styles.jobStageGreen
                        : activeOrder.status === 'picked_up'
                        ? styles.jobStageBlue
                        : styles.jobStageOrange,
                    ]}
                  >
                    <View style={styles.pulseDotInner} />
                    <Text style={styles.jobStagePillText}>
                      {isReturning(activeOrder)
                        ? 'RETURNING TO SENDER'
                        : activeOrder.status === 'in_transit'
                        ? 'IN TRANSIT'
                        : activeOrder.status === 'picked_up'
                        ? 'PACKAGE PICKED UP'
                        : 'HEADING TO PICKUP'}
                    </Text>
                  </View>
                  <Text style={styles.activeJobRefText}>{orderRef}</Text>
                </View>

                <View style={styles.activeJobHeaderRight}>
                  <View style={styles.activeJobEarnBadge}>
                    <Text style={styles.activeJobEarnSub}>Rider Earning</Text>
                    <Text style={styles.activeJobEarnAmount}>{formatNaira(orderEarning)}</Text>
                  </View>
                  <Pressable
                    onPress={() => {
                      Haptics.selectionAsync().catch(() => {});
                      setIsJobCardMinimized(true);
                    }}
                    style={({ pressed }) => [styles.minimizeCardBtn, pressed && styles.btnPressed]}
                    accessibilityRole="button"
                    accessibilityLabel="Minimize card to see full map"
                    hitSlop={8}
                  >
                    <Ionicons name="chevron-down" size={18} color="#64748B" />
                  </Pressable>
                </View>
              </View>

              {/* Stepper Milestone Visualizer */}
              <OrderStepper currentStatus={activeOrder.status} style={{ marginVertical: 4 }} />

              {/* Route Summary: Pickup Node & Deliver To Address */}
              <View style={styles.compactRouteStack}>
                <View style={styles.compactRouteLine}>
                  <Ionicons name="business" size={14} color="#059669" />
                  <Text style={styles.compactRouteLabel}>Pickup Node:</Text>
                  <Text style={styles.compactRouteValue} numberOfLines={1}>
                    {pickupNodeName}
                  </Text>
                </View>
                <View style={styles.compactDeliverToBlock}>
                  <View style={styles.compactDeliverToHeaderRow}>
                    <Ionicons name="flag" size={14} color="#EA580C" />
                    <Text style={styles.compactRouteLabel}>Deliver To:</Text>
                    {recipientName ? (
                      <Text style={styles.compactRecipientName} numberOfLines={1}>
                        {recipientName}
                      </Text>
                    ) : null}
                  </View>
                  <Text style={styles.compactDeliverToFullAddress}>
                    {dropoffAddress}
                  </Text>
                </View>
              </View>

              {activeOrder.status === 'assigned' ? (
                <ArrivedButton orderId={activeOrder.id} compact />
              ) : null}

              {/* Quick Actions Row: Call Button, Chat Button, View Details Button */}
              <View style={styles.compactControlsRow}>
                <Pressable
                  onPress={() => setCallModalVisible(true)}
                  style={({ pressed }) => [styles.compactCallBtn, pressed && styles.btnPressed]}
                  accessibilityRole="button"
                  accessibilityLabel="Call contacts"
                >
                  <Ionicons name="call" size={15} color="#065F46" />
                  <Text style={styles.compactCallBtnText}>Call</Text>
                </Pressable>

                <Pressable
                  onPress={handleChatContact}
                  style={({ pressed }) => [styles.compactChatBtn, pressed && styles.btnPressed]}
                  accessibilityRole="button"
                  accessibilityLabel="Chat with sender"
                >
                  <Ionicons name="chatbubble-ellipses" size={15} color="#0369A1" />
                  <Text style={styles.compactChatBtnText}>Chat</Text>
                </Pressable>

                <Pressable
                  onPress={handleOpenActiveJob}
                  style={({ pressed }) => [styles.compactDetailsBtn, pressed && styles.btnPressed]}
                  accessibilityRole="button"
                  accessibilityLabel="View active job details in Jobs console"
                >
                  <Ionicons name="arrow-forward-circle" size={16} color="#FFFFFF" />
                  <Text
                    style={styles.compactDetailsBtnText}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.8}
                  >
                    View Details →
                  </Text>
                </Pressable>
              </View>
            </View>
          )
        ) : isBlocked ? (
          /* Suspended / on hold / under review / deactivated: explains the
             block in place of the check-in button (the server refuses
             check-in and accept regardless). */
          <DisciplineBlockCard />
        ) : (
          /* ------------------------------------------------------------ */
          /* SCENARIO 2: NO ACTIVE ORDER -> SERVICE NODE STATUS CARD      */
          /* ------------------------------------------------------------ */
          <View style={styles.bottomStatusCard}>
            {/* Top Zone Status Row */}
            <View style={styles.bottomStatusTop}>
              <View style={[styles.statusIndicatorDot, { backgroundColor: zoneColor }]} />
              <Text style={[styles.statusIndicatorText, { color: zoneColor }]}>{zoneLabel.toUpperCase()}</Text>
              {nearest && !checkedIn ? (
                <View style={styles.distanceBadge}>
                  <Text style={styles.distanceBadgeText}>{formatDistance(nearest.distance)}</Text>
                </View>
              ) : null}
            </View>

            {/* Active Dropoff Zone Preference Control */}
            <View style={styles.activeZoneBar}>
              <View style={styles.activeZoneLeft}>
                <Ionicons name="compass-outline" size={14} color="#059669" />
                <Text style={styles.activeZoneLabel}>Preferred Dropoff Zone</Text>
              </View>
              <Pressable
                onPress={() => setZoneModalVisible(true)}
                style={({ pressed }) => [
                  styles.zoneDropdownPill,
                  activeZone ? styles.zoneDropdownPillActive : styles.zoneDropdownPillInactive,
                  pressed && styles.btnPressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Set preferred dropoff zone"
              >
                <Text
                  style={[
                    styles.zoneDropdownPillText,
                    activeZone ? styles.zoneDropdownPillTextActive : styles.zoneDropdownPillTextInactive,
                  ]}
                  numberOfLines={1}
                >
                  {activeZone || 'All Zones'}
                </Text>
                <Ionicons
                  name="chevron-down"
                  size={12}
                  color={activeZone ? '#059669' : '#64748B'}
                />
              </Pressable>
            </View>

            {/* Node Name Title or Offline notice */}
            <Text style={styles.bottomCardNodeName} numberOfLines={1}>
              {!locationGranted
                ? 'Location Access Required'
                : checkedIn
                ? state.currentNode.name
                : nearest?.node?.name || (nodesError ? 'Service Nodes Offline' : 'No service nodes nearby')}
            </Text>

            {/* Proximity / Boundary text / Offline explanation */}
            {!locationGranted ? (
              <View style={styles.guidanceBox}>
                <Ionicons name="location-outline" size={14} color="#EF4444" />
                <Text style={[styles.boundaryText, { color: '#EF4444', flex: 1 }]}>
                  GPS permission is needed to locate your node and dispatch orders.
                </Text>
              </View>
            ) : !checkedIn && nearest ? (
              <Text style={[styles.boundaryText, { color: nearest.inside ? colors.green : colors.orange }]}>
                {nearest.inside
                  ? `✓ Inside service node boundary (${Math.round(nearest.distance)}m to center)`
                  : `→ ${formatDistance(Math.max(0, nearest.distance - nearest.node.radius_m))} to enter boundary`}
              </Text>
            ) : nodesError ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle" size={14} color={colors.danger} />
                <Text style={styles.errorText}>Network timeout. Reconnecting to sync service nodes…</Text>
              </View>
            ) : !nearest && nodes.length === 0 && !nodesLoading ? (
              <View style={styles.emptyStateBox}>
                <Ionicons name="business-outline" size={16} color={colors.muted} />
                <Text style={styles.emptyStateText}>No service nodes available nearby</Text>
              </View>
            ) : null}

            {presenceError ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle" size={14} color={colors.danger} />
                <Text style={styles.errorText}>{presenceError}</Text>
              </View>
            ) : null}

            {/* Action CTAs */}
            <View style={styles.bottomCardActions}>
              {!locationGranted ? (
                <Button
                  onPress={async () => {
                    const res = await ensureLocationPermission({ showDialog: true });
                    if (res.granted) {
                      setLocationGranted(true);
                      setLocationAttempt((c) => c + 1);
                    }
                  }}
                  variant="primary"
                  size="md"
                  block
                  icon={<Ionicons name="shield-checkmark" size={18} color="#FFF" />}
                >
                  Grant Location Access
                </Button>
              ) : checkedIn ? (
                <Button
                  onPress={handleCheckOut}
                  loading={presenceLoading}
                  disabled={presenceLoading}
                  variant="danger"
                  size="md"
                  block
                  icon={<Ionicons name="exit-outline" size={18} color="#FFF" />}
                >
                  Check out of node
                </Button>
              ) : (
                <Button
                  onPress={handleCheckIn}
                  loading={presenceLoading}
                  disabled={presenceLoading || !nearest?.inside}
                  variant="primary"
                  size="md"
                  block
                  icon={<Ionicons name="location" size={18} color="#FFF" />}
                >
                  {nearest?.inside ? 'Check in to receive orders' : 'Move inside node to check in'}
                </Button>
              )}
            </View>
          </View>
        )}
      </View>

      {/* Active Dropoff Zone Preference Modal */}
      <ActiveZoneModal
        visible={zoneModalVisible}
        onClose={() => setZoneModalVisible(false)}
      />

      {/* Uniform Contact Call Modal: In-App Voice vs Cellular Phone Call */}
      {isOnActiveJob ? (
        <ContactCallModal
          visible={callModalVisible}
          onClose={() => setCallModalVisible(false)}
          orderRef={orderRef}
          recipientName={recipientName}
          recipientPhone={recipientPhone}
          onRecipientCellularCall={handleStartCellularCallRecipient}
          senderName={senderName}
          senderPhone={senderPhone}
          onSenderInAppCall={handleStartInAppCall}
          onSenderCellularCall={handleStartCellularCallSender}
        />
      ) : null}

      {/* UNIFORM CANCEL ORDER MODAL (Matching Active Job screen) */}
      <Modal
        visible={cancelModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setCancelModalVisible(false)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => setCancelModalVisible(false)}>
          <Pressable style={[styles.cancelSheet, { paddingBottom: 36 + insets.bottom }]} onPress={(e) => e.stopPropagation()}>
            <View style={styles.cancelHeader}>
              <View style={styles.cancelIconWrap}>
                <Ionicons name="warning" size={20} color="#EF4444" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.cancelTitle}>Cancel Delivery Order?</Text>
                <Text style={styles.cancelSub}>
                  The order will be released back to the node queue for other riders.
                </Text>
                <Text style={styles.cancelRecordWarning}>
                  Cancelling after accepting counts against your record. Continue?
                </Text>
              </View>
            </View>

            <Text style={styles.cancelReasonHeader}>SELECT REASON FOR CANCELLATION:</Text>
            {CANCEL_REASONS.map((reason) => {
              const isSelected = selectedCancelReason === reason;
              return (
                <Pressable
                  key={reason}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setSelectedCancelReason(reason);
                  }}
                  style={[styles.reasonItem, isSelected && styles.reasonItemSelected]}
                >
                  <View style={[styles.reasonRadio, isSelected && styles.reasonRadioSelected]}>
                    {isSelected ? <View style={styles.reasonRadioDot} /> : null}
                  </View>
                  <Text style={[styles.reasonText, isSelected && styles.reasonTextSelected]}>
                    {reason}
                  </Text>
                </Pressable>
              );
            })}

            <View style={styles.cancelActions}>
              <Button
                onPress={() => setCancelModalVisible(false)}
                variant="secondary"
                size="md"
                style={{ flex: 1 }}
              >
                Keep Order
              </Button>
              <Button
                onPress={handleConfirmCancelOrder}
                loading={updatingJob}
                disabled={updatingJob}
                variant="danger"
                size="md"
                style={{ flex: 1 }}
              >
                Confirm Cancel
              </Button>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Driver Service Selector Modal */}
      <DriverServiceSelectorModal
        visible={serviceModalVisible}
        currentService={driverService}
        onSelectService={(svc) => {
          setDriverService(svc);
          setServiceModalVisible(false);
        }}
        onClose={() => setServiceModalVisible(false)}
      />

      {/* Ride Offer Alert Modal */}
      <RideOfferModal
        visible={rideOfferModalVisible}
        offer={pendingRideOffer}
        onAccept={(acceptedOffer) => {
          setRideOfferModalVisible(false);
          router.push({
            pathname: '/active-ride',
            params: {
              offerId: acceptedOffer.id,
              passengerName: acceptedOffer.passengerName,
              passengerRating: String(acceptedOffer.passengerRating),
              pickupAddress: acceptedOffer.pickupAddress,
              dropoffAddress: acceptedOffer.dropoffAddress,
              fareNaira: acceptedOffer.fareNaira,
              earningsNaira: acceptedOffer.earningsNaira,
            },
          });
        }}
        onDecline={() => {
          setRideOfferModalVisible(false);
        }}
      />

      {/* Pickup Photo Verification Modal */}
      <PickupPhotoModal
        visible={pickupPhotoModalVisible}
        onClose={() => setPickupPhotoModalVisible(false)}
        order={activeOrder}
        currentPhotoUri={pickupPhotoUri}
        onPhotoCaptured={(uri) => {
          setPickupPhotoUri(uri);
          setPickupPhotoError('');
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8FAFC' },
  safe: { flex: 1, backgroundColor: '#F8FAFC' },
  sessionLoading: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 12 },
  sessionLoadingText: { fontSize: 14, color: colors.charcoal, fontWeight: '500' },

  // Profile Header (Dynamic Island Capsule)
  mapHeaderSafe: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 16,
    paddingTop: 8,
    alignItems: 'center',
    zIndex: 30,
  },
  serviceSelectorPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'center',
    marginTop: 8,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 3,
  },
  serviceSelectorPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0F172A',
  },
  headerPress: {
    alignSelf: 'center',
    maxWidth: 390,
  },
  disciplineBanner: { marginTop: 8, maxWidth: 500 },
  headerGlass: {
    borderRadius: 30,
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    borderWidth: 1.5,
    borderColor: 'rgba(226, 232, 240, 0.95)',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 10,
    elevation: 6,
  },
  headerInner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 12,
    gap: 10,
  },
  headerCopy: {
    flexShrink: 1,
    marginRight: 2,
  },
  headerNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  name: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.charcoal,
  },
  headerNodeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 1,
  },
  headerNode: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.green,
    maxWidth: 130,
  },
  headerNodeOffline: {
    color: '#94A3B8',
  },

  // Dynamic Route Info Pill
  routeInfoPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#BAE6FD',
    marginTop: 8,
    ...elevation.sm,
  },
  routeInfoPillText: { fontSize: 12, fontWeight: '700', color: '#0369A1' },

  // Map FABs
  mapActionsStack: {
    position: 'absolute',
    right: 16,
    top: 130,
    gap: 10,
    zIndex: 25,
  },
  mapFab: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...elevation.md,
  },

  // Bottom Card Container
  activeZoneBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 5,
    marginBottom: 8,
  },
  activeZoneLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
    marginRight: 8,
  },
  activeZoneLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#334155',
  },
  zoneDropdownPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
    paddingHorizontal: 9,
    borderRadius: 16,
    borderWidth: 1,
  },
  zoneDropdownPillInactive: {
    backgroundColor: '#FFFFFF',
    borderColor: '#CBD5E1',
  },
  zoneDropdownPillActive: {
    backgroundColor: '#ECFDF5',
    borderColor: '#6EE7B7',
  },
  zoneDropdownPillText: {
    fontSize: 11,
    fontWeight: '700',
    maxWidth: 100,
  },
  zoneDropdownPillTextInactive: {
    color: '#475569',
  },
  zoneDropdownPillTextActive: {
    color: '#059669',
  },
  bottomCardContainer: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 35,
    alignItems: 'center',
  },
  bottomStatusCard: {
    width: '100%',
    maxWidth: 500,
    backgroundColor: 'rgba(255, 255, 255, 0.98)',
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(226, 232, 240, 0.9)',
    ...elevation.lg,
  },

  // Node Status Card specifics
  bottomStatusTop: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 },
  statusIndicatorDot: { width: 8, height: 8, borderRadius: 4 },
  statusIndicatorText: { fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  distanceBadge: { backgroundColor: '#F1F5F9', paddingVertical: 2, paddingHorizontal: 6, borderRadius: 6 },
  distanceBadgeText: { fontSize: 10, fontWeight: '700', color: '#475569' },
  bottomCardNodeName: { fontSize: 17, fontWeight: '800', color: colors.charcoal, marginBottom: 2 },
  boundaryText: { fontSize: 12, fontWeight: '600', marginBottom: 12 },
  guidanceBox: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 12 },
  errorBox: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 8 },
  errorText: { fontSize: 12, color: '#EF4444', fontWeight: '600' },
  emptyStateBox: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8, paddingHorizontal: 10, backgroundColor: '#F8FAFC', borderRadius: 8, marginBottom: 8 },
  emptyStateText: { fontSize: 12, color: '#64748B', fontWeight: '500' },
  bottomCardActions: { marginTop: 4 },

  // Active Job Card specifics
  activeJobCard: {
    backgroundColor: '#FFFFFF',
    borderColor: '#E2E8F0',
    borderTopWidth: 3,
    borderTopColor: '#10B981',
  },
  activeJobHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  activeJobBadgeCol: { gap: 4 },
  jobStagePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    alignSelf: 'flex-start',
  },
  jobStageOrange: { backgroundColor: '#FEF3C7' },
  jobStageBlue: { backgroundColor: '#E0F2FE' },
  jobStageGreen: { backgroundColor: '#DCFCE7' },
  pulseDotInner: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#10B981' },
  jobStagePillText: { fontSize: 10, fontWeight: '800', color: '#0F172A', letterSpacing: 0.5 },
  activeJobRefText: { fontSize: 13, fontWeight: '700', color: '#64748B' },
  activeJobEarnBadge: { alignItems: 'flex-end' },
  activeJobEarnSub: { fontSize: 10, fontWeight: '700', color: '#94A3B8', textTransform: 'uppercase' },
  activeJobEarnAmount: { fontSize: 18, fontWeight: '900', color: '#10B981' },

  // Minimized Active Job Card styles (Full Screen Map View)
  minimizedJobCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingHorizontal: 14,
    backgroundColor: '#FFFFFF',
    borderLeftWidth: 4,
    borderLeftColor: '#10B981',
    borderRadius: 16,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  minimizedLeft: {
    flex: 1,
    marginRight: 10,
  },
  minimizedStagePill: {
    marginBottom: 2,
    alignSelf: 'flex-start',
  },
  minimizedDestText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1E293B',
    marginTop: 2,
  },
  minimizedRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  minimizedEarnBadge: {
    alignItems: 'flex-end',
  },
  minimizedEarnSub: {
    fontSize: 9,
    fontWeight: '700',
    color: '#94A3B8',
    textTransform: 'uppercase',
  },
  minimizedEarnAmount: {
    fontSize: 15,
    fontWeight: '900',
    color: '#10B981',
  },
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
  cardDragHandleArea: {
    width: '100%',
    alignItems: 'center',
    paddingVertical: 4,
    marginTop: -8,
    marginBottom: 4,
  },
  activeJobHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  minimizeCardBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 4,
  },

  activeJobPaymentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    marginBottom: 8,
  },
  activeJobPayCod: {
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  activeJobPayOnline: {
    backgroundColor: '#F0F9FF',
    borderWidth: 1,
    borderColor: '#BAE6FD',
  },
  activeJobPayText: {
    fontSize: 11,
    fontWeight: '800',
  },

  // Target address row
  activeJobTargetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#F8FAFC',
    padding: 10,
    borderRadius: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#F1F5F9',
  },
  targetIconWrap: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  targetIconGreen: { backgroundColor: '#10B981' },
  targetIconOrange: { backgroundColor: '#F97316' },
  targetLabelText: { fontSize: 10, fontWeight: '800', color: '#64748B', letterSpacing: 0.5 },
  targetAddressText: { fontSize: 12, fontWeight: '700', color: colors.charcoal, lineHeight: 16 },
  customerSubLine: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  ratingBadgeSmall: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 4,
  },
  ratingBadgeSmallText: { fontSize: 9.5, fontWeight: '800', color: '#B45309' },
  targetSubNote: { fontSize: 11, fontWeight: '500', color: '#64748B', flex: 1 },

  // Meta & Quick Actions
  activeJobMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  packageMiniBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  pkgFragile: { backgroundColor: '#FEF3C7' },
  packageMiniText: { fontSize: 11, fontWeight: '700', color: colors.charcoal },
  quickContactGroup: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  quickContactBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
  },
  quickCallBtn: { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' },
  quickCallText: { fontSize: 11, fontWeight: '700', color: '#065F46' },
  quickChatBtn: { backgroundColor: '#F0F9FF', borderColor: '#BAE6FD' },
  quickChatText: { fontSize: 11, fontWeight: '700', color: '#0369A1' },
  btnPressed: { opacity: 0.78, transform: [{ scale: 0.98 }] },

  // Actions Area
  activeJobActionArea: { gap: 6 },
  actionJobBtn: { borderRadius: 12 },
  pickupActionButtonsCol: { gap: 6, alignItems: 'center', width: '100%' },
  cancelAcceptedPress: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  cancelAcceptedLinkText: { fontSize: 12, fontWeight: '700', color: '#EF4444' },
  issueAcceptedPress: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 5,
    paddingHorizontal: 12,
  },
  issueAcceptedLinkText: { fontSize: 12, fontWeight: '700', color: '#D97706' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  cancelSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: spacing.lg,
    paddingBottom: 36,
  },
  cancelHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  cancelIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelTitle: { fontSize: 17, fontWeight: '800', color: colors.charcoal },
  cancelSub: { fontSize: 12, color: colors.muted, marginTop: 1 },
  cancelRecordWarning: { fontSize: 12, color: '#EF4444', fontWeight: '700', marginTop: 4 },
  cancelReasonHeader: { fontSize: 10, fontWeight: '800', color: colors.muted, letterSpacing: 0.4, marginBottom: 8 },
  reasonItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 6,
  },
  reasonItemSelected: { borderColor: '#EF4444', backgroundColor: '#FEF2F2' },
  reasonRadio: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  reasonRadioSelected: { borderColor: '#EF4444' },
  reasonRadioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#EF4444' },
  reasonText: { fontSize: 13, fontWeight: '600', color: colors.charcoal, flex: 1 },
  reasonTextSelected: { color: '#991B1B', fontWeight: '700' },
  cancelActions: { flexDirection: 'row', gap: 10, marginTop: 14 },

  /* Home Active Job Card Photo Prompt */
  homePhotoPromptRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginBottom: 6,
  },
  homePhotoPromptRowReady: {
    backgroundColor: '#F0FDF4',
    borderColor: '#BBF7D0',
  },
  homePhotoPromptRowError: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FCA5A5',
  },
  homePhotoPromptLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  homePhotoPromptText: {
    fontSize: 12,
    color: '#475569',
    fontWeight: '600',
  },
  homePhotoPromptAction: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#0284C7',
    marginLeft: 8,
  },

  btnPressed: {
    opacity: 0.78,
    transform: [{ scale: 0.98 }],
  },
  cardDragHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#CBD5E1',
    alignSelf: 'center',
    marginBottom: 8,
  },
  compactRouteStack: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 5,
    marginVertical: 6,
  },
  compactRouteLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  compactRouteLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#64748B',
  },
  compactRouteValue: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: '#1E293B',
  },
  compactActionArea: {
    marginVertical: 4,
    width: '100%',
  },
  compactControlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginTop: 6,
  },
  compactCallBtn: {
    flex: 0.85,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 10,
    paddingVertical: 9,
    paddingHorizontal: 4,
  },
  compactCallBtnText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#065F46',
  },
  compactChatBtn: {
    flex: 0.85,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: '#F0F9FF',
    borderWidth: 1,
    borderColor: '#BAE6FD',
    borderRadius: 10,
    paddingVertical: 9,
    paddingHorizontal: 4,
  },
  compactChatBtnText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#0369A1',
  },
  compactDetailsBtn: {
    flex: 1.45,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: '#059669',
    borderRadius: 10,
    paddingVertical: 9,
    paddingHorizontal: 6,
  },
  compactDetailsBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  compactDeliverToBlock: {
    marginTop: 3,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  compactDeliverToHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  compactRecipientName: {
    fontSize: 12,
    fontWeight: '800',
    color: '#0F172A',
  },
  compactDeliverToFullAddress: {
    fontSize: 12,
    fontWeight: '500',
    color: '#334155',
    lineHeight: 17,
    marginTop: 2,
    paddingLeft: 20,
  },
  openJobNavBtn: {
    padding: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  expandedScrollArea: {
    maxHeight: 420,
  },
  contactDetailCardSender: {
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#BBF7D0',
    borderRadius: 14,
    padding: 12,
    marginBottom: 8,
    gap: 4,
  },
  pickupNodeDetailBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    padding: 8,
    marginVertical: 4,
    gap: 3,
    borderWidth: 1,
    borderColor: '#DCFCE7',
  },
  pickupNodeNameLabel: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#065F46',
  },
  contactDetailCardRecipient: {
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    borderRadius: 14,
    padding: 12,
    marginBottom: 8,
    gap: 4,
  },
  contactDetailCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  contactDetailHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  contactDetailHeaderTitleSender: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#065F46',
    letterSpacing: 0.5,
  },
  contactDetailHeaderTitleRecipient: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#C2410C',
    letterSpacing: 0.5,
  },
  contactPersonName: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0F172A',
  },
  contactPersonPhone: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#334155',
  },
  contactLocationAddress: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
  },
  contactInstructionNote: {
    fontSize: 11.5,
    fontStyle: 'italic',
    color: '#64748B',
    marginTop: 2,
  },
  contactDropoffPayNote: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#9A3412',
    marginTop: 2,
  },
  contactCardButtonsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
  },
  cardActionBtnCall: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: '#DCFCE7',
    borderWidth: 1,
    borderColor: '#86EFAC',
    borderRadius: 8,
    paddingVertical: 7,
  },
  cardActionBtnCallText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#065F46',
  },
  cardActionBtnCellular: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 8,
    paddingVertical: 7,
  },
  cardActionBtnCellularText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0284C7',
  },
  cardActionBtnCallOrange: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: '#FFEDD5',
    borderWidth: 1,
    borderColor: '#FDBA74',
    borderRadius: 8,
    paddingVertical: 7,
  },
  cardActionBtnCallTextOrange: {
    fontSize: 12,
    fontWeight: '700',
    color: '#C2410C',
  },
  cardActionBtnChat: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: '#E0F2FE',
    borderWidth: 1,
    borderColor: '#7DD3FC',
    borderRadius: 8,
    paddingVertical: 7,
  },
  cardActionBtnChatText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0284C7',
  },
  viewFullJobLink: {
    paddingVertical: 4,
  },
  viewFullJobLinkText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#0284C7',
  },
  disabledJobBtn: {
    backgroundColor: '#E2E8F0',
    borderColor: '#CBD5E1',
  },
});