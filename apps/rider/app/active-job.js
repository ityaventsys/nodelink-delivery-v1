import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Linking,
  Pressable,
  Alert,
  Modal,
  Image,
  ActivityIndicator,
  TextInput,
  AppState,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ORDER_STATUS_LABELS } from '@nodelink/shared';
import { router, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import MapView, { Marker, Polyline, Circle, PROVIDER_GOOGLE } from 'react-native-maps';
import { colors, spacing, radius, typography, elevation, icons } from '../lib/theme';
import { Button } from '../components/Button';
import { OrderStepper } from '../components/OrderStepper';
import { StatusPill } from '../components/StatusPill';
import { EmptyState } from '../components/EmptyState';
import { ContactCallModal } from '../components/ContactCallModal';
import { ReportCustomerSheet } from '../components/ReportCustomerSheet';
import { JobSwitcher } from '../components/JobSwitcher';
import { OtherJobMarkers } from '../components/OtherJobMarkers';
import { DeliveryOtpModal } from '../components/DeliveryOtpModal';
import { PickupPhotoModal } from '../components/PickupPhotoModal';
import { uploadPickupPhoto } from '../lib/pickupPhoto';
import { createSupportTicket, findActiveTicketForOrder, resolveTicketsForOrder } from '../lib/tickets';
import {
  getState,
  subscribe,
  updateActiveStatus,
  setActiveOrder,
  removeJob,
  selectJob,
  setActiveJobs,
  getJobsAwaitingPickup,
} from '../lib/riderState';
import {
  pickupPlaceText,
  startTrip,
  markPickedUp,
  cancelAcceptedOrder,
  updateOrderStatus,
  rejectOrder,
  acceptOrder,
  formatOrderRef,
  broadcastOrderLocation,
  stopOrderTracking,
  normalizeOrder,
  fetchActiveOrdersForRider,
  fetchHeldJobState,
  isActiveJobStatus,
} from '../lib/orders';
import { requestForegroundLocation, watchForegroundLocation } from '../lib/location';
import { cashToCollectKobo, formatKobo, getOrderMoney } from '../lib/payments';
import { CashBreakdown } from '../components/CashBreakdown';
import { CashReceivedCheck } from '../components/CashReceivedCheck';
import { JobActionsSheet, SheetAction, SheetDivider } from '../components/JobActionsSheet';
import { resolveVehicleHeading, getVehiclePin } from '../lib/bearing';
import { session } from '../lib/session';
import { getDirectionsRoute } from '../lib/directions';
import { supabase } from '../lib/supabaseClient';
import { ensureLocationPermission } from '../lib/permissions';
import { InAppNavigationHUD } from '../components/InAppNavigationHUD';
import { fetchNavRoute, getNavigationProgress, openExternalNavigation } from '../lib/navigation';
import { checkArrival, hasArrived, subscribeArrival } from '../lib/arrivalWatch';
import { ArrivedButton } from '../components/ArrivedButton';
import { getJobTarget, targetPoint } from '../lib/jobTarget';
import { showBlockedIfDisciplined } from '../lib/disciplineNav';
import {
  RETURN_REASONS,
  returnReasonsFor,
  isReturning,
  isTripCancelled,
  initiateReturn,
  withdrawReturn,
  fetchReturnOutcome,
} from '../lib/returns';
import { useCashReceived } from '../lib/cashReceived';
import { ReturnClaimCard } from '../components/ReturnClaimCard';
import { CancelTripSheet } from '../components/CancelTripSheet';

import { fetchActiveNodes } from '../lib/nodes';
import KeyboardAvoider from '../components/KeyboardAvoider';
import { StandardRecheckCard } from '../components/StandardRecheckCard';
import { BookingPhotoPill } from '../components/BookingPhotoThumb';
import { isInStateStandard, recheckBlockReason } from '../lib/standardRecheck';
import {
  DECLINE_GROUPS,
  ALL_DECLINE_REASONS,
  DEFAULT_DECLINE_CODE,
  isSafetyDeclineCode,
  getDeclineReasonByCode,
} from '../constants/declineReasons';

const GOOGLE_MAPS_API_KEY = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY;
const FALLBACK_REGION = { latitude: 9.0765, longitude: 7.3986, latitudeDelta: 0.05, longitudeDelta: 0.05 };

export const CANCEL_REASONS = ALL_DECLINE_REASONS.map((r) => r.code);

function formatNaira(kobo) {
  if (kobo == null || !Number.isFinite(Number(kobo))) return '₦0';
  const val = Math.round(Number(kobo) / 100);
  return `₦${val.toLocaleString('en-NG')}`;
}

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

// Every reroute is a billed Routes call, so rerouting is deliberately slow to
// trigger and bounded:
// - only after this many consecutive off-route fixes (one stray fix is GPS jitter)
const OFF_ROUTE_FIXES_TO_REROUTE = 5;
// - fixes worse than this accuracy neither count toward, nor reset, that streak
const REROUTE_MAX_ACCURACY_METERS = 50;
// - with a cooldown that doubles per reroute on this leg (45s, 90s, 180s...)
const REROUTE_COOLDOWN_MS = 45000;
const REROUTE_COOLDOWN_MAX_MS = 180000;
// - and a hard cap per leg; after it the HUD points the rider at Google Maps
//   instead. The counter resets once the last fetch is this old.
const MAX_REROUTES_PER_LEG = 4;
// Height of the back button / route metric row shown when the navigation HUD is off.
const TOP_CONTROLS_HEIGHT = 42;
const REROUTE_RESET_AFTER_MS = 10 * 60 * 1000;
// How long to wait for the first GPS fix before routing from the pickup instead.
const NO_FIX_ROUTE_FALLBACK_MS = 10000;

export default function ActiveJobScreen() {
  const params = useLocalSearchParams();
  const [state, setState] = useState(getState());
  const [localOrder, setLocalOrder] = useState(state.activeOrder);
  const [riderLocation, setRiderLocation] = useState(null);
  const [locationPermissionGranted, setLocationPermissionGranted] = useState(true);
  const [locationAttempt, setLocationAttempt] = useState(0);
  const [justDelivered, setJustDelivered] = useState(false);
  const [completedOrder, setCompletedOrder] = useState(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const [routeCoordinates, setRouteCoordinates] = useState([]);
  const [routeMeta, setRouteMeta] = useState({ distanceKm: null, durationMins: null });
  const [navigating, setNavigating] = useState(true);
  const [navSteps, setNavSteps] = useState([]);
  const [navProgress, setNavProgress] = useState(null);
  const [routeLost, setRouteLost] = useState(false);
  const [isCameraFollowing, setIsCameraFollowing] = useState(true);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [showFullAddresses, setShowFullAddresses] = useState(false);
  const [isJobCardMinimized, setIsJobCardMinimized] = useState(false);
  // The actions sheet (verify delivery, return, cancel, pickup photo …).
  const [actionsSheetVisible, setActionsSheetVisible] = useState(false);
  // Set when the pickup photo was opened from the sheet, so the sheet comes
  // back afterwards for "Confirm pickup".
  const reopenSheetAfterPhoto = useRef(false);

  // Modals
  const [callModalVisible, setCallModalVisible] = useState(false);
  const [declineModalVisible, setDeclineModalVisible] = useState(false);
  const [selectedDeclineReason, setSelectedDeclineReason] = useState(DEFAULT_DECLINE_CODE);
  const [declineCustomNote, setDeclineCustomNote] = useState('');
  const [cancelModalVisible, setCancelModalVisible] = useState(false);
  const [selectedCancelReason, setSelectedCancelReason] = useState(DEFAULT_DECLINE_CODE);
  const [cancelCustomNote, setCancelCustomNote] = useState('');
  const [photoViewerVisible, setPhotoViewerVisible] = useState(false);
  const [deliveryOtpModalVisible, setDeliveryOtpModalVisible] = useState(false);
  const [pickupPhotoUri, setPickupPhotoUri] = useState(null);
  const [pickupPhotoModalVisible, setPickupPhotoModalVisible] = useState(false);
  const [pickupPhotoError, setPickupPhotoError] = useState('');
  useEffect(() => {
    if (pickupPhotoModalVisible || !reopenSheetAfterPhoto.current) return undefined;
    reopenSheetAfterPhoto.current = false;
    const t = setTimeout(() => setActionsSheetVisible(true), 350);
    return () => clearTimeout(t);
  }, [pickupPhotoModalVisible]);
  // In-state Standard re-weigh row (portal 0177), from StandardRecheckCard.
  const [recheckRow, setRecheckRow] = useState(null);
  const [receiverIssueModalVisible, setReceiverIssueModalVisible] = useState(false);
  const [returnModalVisible, setReturnModalVisible] = useState(false);
  const [selectedReturnReason, setSelectedReturnReason] = useState(RETURN_REASONS[0].code);
  const [returnNote, setReturnNote] = useState('');
  const [returnBusy, setReturnBusy] = useState(false);
  const [cancelTripVisible, setCancelTripVisible] = useState(false);
  const [reportVisible, setReportVisible] = useState(false);
  const [submittingIssueTicket, setSubmittingIssueTicket] = useState(false);
  const [activeOrderTicket, setActiveOrderTicket] = useState(null);
  const [vehicleType, setVehicleType] = useState('motorcycle');

  const mapRef = useRef(null);
  const currentRegionRef = useRef(null);
  const prevLocationRef = useRef(null);
  const headingRef = useRef(0);
  const navRouteRef = useRef(null);
  const navProgressRef = useRef(null);
  const offRouteFixesRef = useRef(0);
  const rerouteCountRef = useRef(0);
  const lastRouteFetchRef = useRef(0);
  const routeRequestRef = useRef(0);
  const rerouteRef = useRef(null);
  const isCameraFollowingRef = useRef(true);
  const insets = useSafeAreaInsets();
  const [hudHeight, setHudHeight] = useState(0);

  const [nodes, setNodes] = useState([]);

  useEffect(() => {
    fetchActiveNodes()
      .then((res) => {
        if (Array.isArray(res)) setNodes(res);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    session.get().then((sess) => {
      if (sess?.riderId) {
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
  }, []);

  const vehicleHeading = useMemo(() => {
    const resolved = resolveVehicleHeading({
      location: riderLocation,
      prevLocation: prevLocationRef.current,
      routeCoordinates,
      lastHeading: headingRef.current,
    });
    headingRef.current = resolved;
    return resolved;
  }, [riderLocation?.latitude, riderLocation?.longitude, riderLocation?.heading, routeCoordinates]);

  useEffect(() => {
    // Once a delivery is completed the summary screen owns localOrder —
    // delivering one job of a batch moves the store's selection to the next
    // job, which must not replace the summary underneath the rider.
    if (state.activeOrder && !justDelivered) {
      setLocalOrder(state.activeOrder);
    }
  }, [state.activeOrder, justDelivered]);

  // Check if an open support ticket already exists for this order
  useEffect(() => {
    const orderId = localOrder?.id || state.activeOrder?.id;
    if (orderId) {
      let isMounted = true;
      findActiveTicketForOrder(orderId).then((ticket) => {
        if (isMounted) setActiveOrderTicket(ticket);
      }).catch(() => {});
      return () => { isMounted = false; };
    }
  }, [localOrder?.id, state.activeOrder?.id]);

  // Fallback: if localOrder is missing but params.orderId is passed, fetch order directly
  useEffect(() => {
    const targetOrderId = params?.orderId;
    if (!localOrder && targetOrderId) {
      let isMounted = true;
      import('../lib/session').then(({ session }) => {
        session.get().then((sess) => {
          if (!isMounted) return;
          if (sess?.riderId) {
            fetchActiveOrdersForRider(sess.riderId).then((jobs) => {
              const active = jobs.find((j) => j.id === targetOrderId);
              if (active && isMounted) {
                setLocalOrder(active);
                setActiveOrder(active);
              }
            }).catch(() => {});
          }
        });
      });
      return () => {
        isMounted = false;
      };
    }
  }, [localOrder, params?.orderId]);

  useEffect(() => subscribe(setState), []);

  // A return ends when the sender (or staff) acknowledges it: the order
  // becomes `returned` and drops out of the held jobs. Tell the rider how it
  // closed, then leave the screen.
  const returningIdRef = useRef(null);
  useEffect(() => {
    const current = localOrder || state.activeOrder;
    if (current?.id && isReturning(current)) {
      returningIdRef.current = current.id;
    } else if (current?.id && current.id === returningIdRef.current) {
      returningIdRef.current = null; // withdrawn
    }
  }, [localOrder, state.activeOrder]);

  useEffect(() => {
    const returnedId = returningIdRef.current;
    if (!returnedId || state.activeJobs.some((j) => j.id === returnedId)) return;
    let isMounted = true;
    fetchReturnOutcome(returnedId).then((row) => {
      if (!isMounted || row?.status !== 'returned' || returningIdRef.current !== returnedId) return;
      returningIdRef.current = null;
      // The rider's own trip cancel (portal 0113): nothing to collect or claim.
      if (isTripCancelled(row)) {
        Alert.alert(
          'Trip closed',
          'The package is back with the sender. You are not paid for this trip, and the commission was added to what you owe NodeLink.',
          [{ text: 'OK', onPress: () => router.replace('/(main)') }]
        );
        return;
      }
      const cashTrip = row.return_settlement === 'cash_trip';
      // 'prepaid' (portal 0096): already paid to NodeLink — nothing to collect.
      const prepaid = row.return_settlement === 'prepaid';
      Alert.alert(
        'Return complete',
        cashTrip
          ? `The sender has the package back. Collect ${formatNaira(cashToCollectKobo(row))} in cash from the sender.`
          : prepaid
          ? 'The sender has the package back. The order was already paid, so collect nothing. NodeLink pays you your share.'
          : 'The node agent has the package. You can file a claim for payment from Trips.',
        [{ text: 'OK', onPress: () => router.replace(cashTrip || prepaid ? '/(main)' : { pathname: '/trips', params: { tab: 'declined' } }) }]
      );
    });
    return () => {
      isMounted = false;
    };
  }, [state.activeJobs]);

  // A held job can leave the list without this screen doing it: a node agent
  // handed it to another rider (portal 0124) or it was cancelled. Every
  // action on it would fail with "not assigned to you", so say what happened
  // and move to the next held job, or back Home. Jobs this screen delivers,
  // cancels or declines itself set leavingRef / justDelivered first; returns
  // are told by the effect above.
  const shownHeldRef = useRef(null);
  const leavingRef = useRef(false);
  useEffect(() => {
    const ids = state.activeJobs.map((j) => j.id);
    const gone = shownHeldRef.current;
    const current = localOrder || state.activeOrder;
    shownHeldRef.current = current?.id && ids.includes(current.id) ? current : null;
    if (!gone || ids.includes(gone.id) || justDelivered || leavingRef.current) return;
    if (returningIdRef.current === gone.id) return;
    let isMounted = true;
    fetchHeldJobState(gone.id).then((row) => {
      if (!isMounted) return;
      // Still ours and active: a sync hiccup, the next poll brings it back.
      if (
        row &&
        isActiveJobStatus(row) &&
        (!gone.assigned_rider_id || row.assigned_rider_id === gone.assigned_rider_id)
      )
        return;
      if (row?.status === 'delivered' || row?.status === 'returned') return;
      const ref = gone.reference || formatOrderRef(gone.id);
      const cancelled = row?.status === 'cancelled';
      const remaining = getState().activeJobs;
      Alert.alert(
        cancelled ? 'Order cancelled' : 'Job handed to another rider',
        cancelled
          ? `${ref} was cancelled. You don't need to deliver it.`
          : `The node agent handed ${ref} to another rider. You don't need to deliver it.`,
        [
          {
            text: 'OK',
            onPress: () => {
              if (remaining.length === 0) router.replace('/(main)');
            },
          },
        ]
      );
      if (remaining.length > 0) setLocalOrder(getState().activeOrder);
    });
    return () => {
      isMounted = false;
    };
  }, [state.activeJobs, localOrder?.id]);

  // Opened for a specific job (e.g. from the Jobs list while holding several):
  // make it the selected one so this screen, chat and calls all target it.
  // A job just handed over may not be in the list until the next sync.
  useEffect(() => {
    const targetId = params?.orderId;
    if (!targetId || getState().activeOrder?.id === targetId) return;
    if (getState().activeJobs.some((j) => j.id === targetId)) {
      selectJob(targetId);
      return;
    }
    let isMounted = true;
    session.get().then(async (sess) => {
      if (!sess?.riderId) return;
      const jobs = await fetchActiveOrdersForRider(sess.riderId).catch(() => null);
      if (!isMounted || !jobs?.some((j) => j.id === targetId)) return;
      setActiveJobs(jobs);
      selectJob(targetId);
    });
    return () => {
      isMounted = false;
    };
  }, [params?.orderId]);

  // Poll / check unread customer messages for active order
  useEffect(() => {
    const currentOrderId = (localOrder || state.activeOrder)?.id;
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
  }, [localOrder?.id, state.activeOrder?.id]);

  const order = localOrder || state.activeOrder;
  const { paidBy: cashPaidBy } = useCashReceived(order);
  const recheckForOrder = recheckRow && recheckRow.id === order?.id ? recheckRow : null;
  // The card's fresh row also carries the new price / cash to collect once
  // the sender accepts the extra, so the cash shown here stays right.
  const handleRecheckChange = (row) => {
    setRecheckRow(row);
    if (!row?.id) return;
    setLocalOrder((prev) => {
      const base = prev?.id === row.id ? prev : order?.id === row.id ? order : null;
      if (!base) return prev;
      return {
        ...base,
        size_extra_status: row.size_extra_status,
        size_extra_kobo: row.size_extra_kobo,
        verified_weight_kg: row.verified_weight_kg,
        price_kobo: row.price_kobo != null ? Number(row.price_kobo) : base.price_kobo,
        amount_to_collect_kobo:
          row.amount_to_collect_kobo != null ? Number(row.amount_to_collect_kobo) : base.amount_to_collect_kobo,
      };
    });
  };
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

  // Pickup pin while assigned, dropoff after — never the other end as a
  // fallback (see lib/jobTarget.js). jobTarget.missing / .approximate drive
  // the warning banner below.
  const jobTarget = useMemo(() => getJobTarget(order, nodes), [order, nodes]);
  const routeTargetLat = targetPoint(jobTarget)?.latitude;
  const routeTargetLng = targetPoint(jobTarget)?.longitude;
  const routeTarget = useMemo(
    () => (routeTargetLat != null ? { latitude: routeTargetLat, longitude: routeTargetLng } : null),
    [routeTargetLat, routeTargetLng]
  );

  const routeTargetRef = useRef(routeTarget);
  routeTargetRef.current = routeTarget;


  // "You have arrived" follows the same accuracy-checked arrival state as
  // the alarm (lib/arrivalWatch.js), not the raw 80m distance.
  const [arrived, setArrived] = useState(false);
  useEffect(() => {
    const orderId = order?.id;
    const stage = jobTarget?.stage;
    setArrived(Boolean(orderId && stage && hasArrived(orderId, stage)));
    return subscribeArrival((t) => {
      if (t.orderId === orderId && t.stage === stage) setArrived(t.arrived);
    });
  }, [order?.id, jobTarget?.stage]);

  // Track and broadcast location continuously to portal and customer
  useEffect(() => {
    let mounted = true;
    let subscription;

    const currentOrderId = (localOrder || state.activeOrder)?.id;
    // Broadcast to every held job's tracking channel (batch) — falling back to
    // this screen's order if the store hasn't hydrated the list yet.
    const trackedIds = () => {
      const held = getState().activeJobs.map((j) => j.id);
      return held.length > 0 ? held : currentOrderId ? [currentOrderId] : [];
    };

    requestForegroundLocation().then(({ granted, position }) => {
      if (!mounted) return;
      setLocationPermissionGranted(granted);
      if (position?.coords) {
        setRiderLocation(position.coords);
        if (currentOrderId) {
          // broadcastOrderLocation persists to orders.rider_last_lat/lng (throttled
          // 3s internally) via rider_delivery_location_ping AND broadcasts over
          // Realtime — a single call covers both the portal/customer DB read and
          // the live map marker, so there's no separate ping call needed here.
          broadcastOrderLocation(trackedIds(), position.coords).catch(() => {});
        }
      }
      if (granted) {
        watchForegroundLocation((next) => {
          if (mounted && next?.coords) {
            const currentCoords = next.coords;
            setRiderLocation((prev) => {
              if (prev) prevLocationRef.current = prev;
              return currentCoords;
            });
            if (currentOrderId) {
              broadcastOrderLocation(trackedIds(), currentCoords).catch(() => {});
            }

            // Real-time turn-by-turn navigation progression & arrival detection
            if (routeTargetRef.current) {
              const progress = getNavigationProgress(
                currentCoords,
                navRouteRef.current,
                navProgressRef.current,
                routeTargetRef.current
              );
              navProgressRef.current = progress;
              setNavProgress(progress);

              // Off the line for several good fixes in a row → rebuild the
              // route from where the rider is now (see the reroute limits above).
              if (!progress.isOffRoute) {
                offRouteFixesRef.current = 0;
                setRouteLost(false);
              } else if (
                !(currentCoords.accuracy > REROUTE_MAX_ACCURACY_METERS) &&
                !progress.isArrived &&
                AppState.currentState === 'active'
              ) {
                offRouteFixesRef.current += 1;
                if (offRouteFixesRef.current >= OFF_ROUTE_FIXES_TO_REROUTE) {
                  rerouteRef.current?.(currentCoords);
                }
              }

            }
            checkArrival(currentCoords).catch(() => {});

            // Smooth camera follow in navigation mode
            if (isCameraFollowingRef.current && mapRef.current) {
              mapRef.current.animateCamera(
                {
                  center: {
                    latitude: currentCoords.latitude,
                    longitude: currentCoords.longitude,
                  },
                  pitch: 25,
                  heading: headingRef.current || 0,
                  zoom: 17,
                },
                { duration: 800 }
              );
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
  }, [localOrder?.id, state.activeOrder?.id, locationAttempt]);

  // Fetch turn-by-turn route polyline and navigation steps. Also called by the
  // off-route handler with the rider's current position, hence the request
  // counter: a slow response for an old origin must not overwrite a newer one.
  const loadRoute = useCallback((origin, { force = false } = {}) => {
    const target = routeTargetRef.current;
    if (!origin || !target) return;

    const requestId = ++routeRequestRef.current;
    lastRouteFetchRef.current = Date.now();
    offRouteFixesRef.current = 0;

    fetchNavRoute(origin, target, { force }).then((res) => {
      if (requestId !== routeRequestRef.current) return;
      if (res?.coordinates?.length > 0) {
        setRouteCoordinates(res.coordinates);
        setRouteMeta({ distanceKm: res.distanceKm, durationMins: res.durationMins });
      }
      if (res?.route) {
        setNavSteps(res.steps);
        navRouteRef.current = res.route;
        navProgressRef.current = null;
        const initialProgress = getNavigationProgress(origin, res.route, null, target);
        navProgressRef.current = initialProgress;
        setNavProgress(initialProgress);
      }
    }).catch(() => {});
  }, []);

  rerouteRef.current = (currentCoords) => {
    const now = Date.now();
    if (now - lastRouteFetchRef.current > REROUTE_RESET_AFTER_MS) rerouteCountRef.current = 0;

    if (rerouteCountRef.current >= MAX_REROUTES_PER_LEG) {
      setRouteLost(true);
      return;
    }
    const cooldown = Math.min(REROUTE_COOLDOWN_MS * 2 ** rerouteCountRef.current, REROUTE_COOLDOWN_MAX_MS);
    if (now - lastRouteFetchRef.current < cooldown) return;

    rerouteCountRef.current += 1;
    loadRoute(currentCoords, { force: true });
  };

  // Initial route for this leg. Waits for the rider's first GPS fix so the
  // route starts where they actually are (routing from the pickup instead
  // just triggers an immediate, wasted reroute). Only if there's no fix —
  // permission denied, or none within a few seconds — does it fall back to
  // the pickup. fetchNavRoute serves a cached route if the rider is still on
  // it, so reopening the screen mid-leg doesn't cost a call.
  const hasRiderLocation = riderLocation != null;
  useEffect(() => {
    rerouteCountRef.current = 0;
    setRouteLost(false);
    if (!routeTarget) return;

    if (riderLocation) {
      loadRoute(riderLocation);
      return () => {
        routeRequestRef.current++;
      };
    }
    const timer = setTimeout(
      () => loadRoute(pickup),
      locationPermissionGranted ? NO_FIX_ROUTE_FALLBACK_MS : 0
    );
    return () => {
      clearTimeout(timer);
      routeRequestRef.current++;
    };
  }, [status, routeTarget?.latitude, routeTarget?.longitude, hasRiderLocation]);

  // Map camera centering
  useEffect(() => {
    if (!mapRef.current) return;

    if (navigating && riderLocation) {
      if (isCameraFollowing) {
        mapRef.current.animateCamera(
          {
            center: {
              latitude: riderLocation.latitude,
              longitude: riderLocation.longitude,
            },
            pitch: 25,
            heading: vehicleHeading,
            zoom: 17,
          },
          { duration: 800 }
        );
      }
      return;
    }

    const points = [riderLocation, pickup, dropoff].filter(Boolean);
    if (points.length === 0) return;

    mapRef.current.fitToCoordinates(points, {
      edgePadding: { top: 96, right: 48, bottom: 280, left: 48 },
      animated: true,
    });
  }, [riderLocation?.latitude, riderLocation?.longitude, pickup, dropoff, navigating, isCameraFollowing]);

  if (!order && !justDelivered) {
    return (
      <View style={[styles.container, styles.center]}>
        <EmptyState
          icon={icons.pickup}
          iconColor={colors.orange}
          title="No active delivery"
          body="Claim a delivery order from the Jobs tab to see live routing here."
          actionLabel="Back to Home"
          onAction={() => router.back()}
        />
      </View>
    );
  }

  // Consistent order reference across all screens
  const orderRef = formatOrderRef(order);
  const { isCash, earningKobo: rawEarning } = getOrderMoney(order);

  const matchedNode =
    nodes.find((n) => n.id === order?.pickup_node_id) ||
    (state.currentNode?.id === order?.pickup_node_id ? state.currentNode : null);
  const pickupNodeName =
    order?.pickup_node_name ||
    order?.node_name ||
    matchedNode?.name ||
    state.currentNode?.name ||
    'Service Node';
  // The sender's pickup point; the node name only when there's none.
  const pickupAddress = pickupPlaceText(order) || pickupNodeName;
  const dropoffAddress =
    order?.dropoff_address ||
    order?.dropoff_label ||
    order?.delivery_address ||
    order?.destination_address ||
    'Delivery Destination';
  const recipientName =
    order?.receiver_name ||
    order?.recipient_name ||
    order?.receiver?.name ||
    order?.recipient?.name ||
    order?.dropoff_contact_name ||
    'Recipient';
  const receiverPhone = order?.receiver_phone || order?.recipient_phone || order?.dropoff_contact_phone || '';
  const senderName = order?.customer_name || order?.sender_name || 'Merchant';
  const senderPhone = order?.customer_phone || order?.sender_phone || '';
  const pkgType = (order?.package_type || 'dry').toLowerCase();
  const isWet = pkgType === 'wet';
  const isFragile = pkgType === 'fragile';
  const customerRating =
    order?.customer_rating != null
      ? Number(order.customer_rating).toFixed(1)
      : '5.0';

  const isAssigned = status === 'assigned';
  const isPickupStage = isAssigned;
  // A return keeps the order `in_transit`; `return_status` says which way
  // the package is going (portal 0094).
  const returnStatus = order?.return_status || null;
  const returning = isReturning(order);
  // The rider's own trip cancel (portal 0113): no resuming, no claim.
  const tripCancelled = returning && isTripCancelled(order);
  // Cancelling after arriving at the pickup is a release with no strike;
  // before arriving it counts as one.
  const atPickup = isAssigned && (arrived || Boolean(order?.rider_arrived_at));
  // A card trip the customer hasn't paid for yet — pickup is refused until
  // they pay or switch to cash (portal 0096).
  const cardUnpaid = isAssigned && order?.payment_method === 'online' && !order?.customer_paid_at;

  // Close the actions sheet, then run what was tapped once it has slid away
  // (a second modal can't open while the sheet is still on screen).
  const fromSheet = (fn) => {
    setActionsSheetVisible(false);
    setTimeout(() => fn?.(), 320);
  };
  const openPhotoFromSheet = () => {
    reopenSheetAfterPhoto.current = true;
    fromSheet(() => setPickupPhotoModalVisible(true));
  };
  // The card's one button: names the next step and opens the sheet with it.
  // Its colour follows the stop: green pickup, blue on the way, orange drop-off
  // (the card's pin colours), slate for a return.
  const stageButton = returning
    ? { label: 'Return', icon: 'return-up-back', sheetTitle: 'Returning to sender', variant: 'slate' }
    : status === 'in_transit'
    ? { label: 'End trip', icon: 'flag', sheetTitle: 'End trip', variant: 'orange' }
    : status === 'picked_up'
    ? // One tap: starts the trip straight away, no sheet.
      { label: 'Start trip', icon: 'navigate', sheetTitle: 'Before the trip', variant: 'blue', onPress: () => handleStartTripAction() }
    : { label: 'Pick up', icon: 'cube', sheetTitle: 'Pick up the parcel', variant: 'primary' };
  // Already paid to NodeLink (card or POS): a return collects no cash. Nor
  // does one where the rider recorded that the sender paid them up front.
  const senderPaidCash = !order?.customer_paid_at && cashPaidBy === 'sender';
  const returnCashNote = order?.customer_paid_at
    ? 'This order is already paid, so you collect nothing. NodeLink pays you your share.'
    : senderPaidCash
    ? 'the sender has already paid you, so you collect nothing more.'
    : `collect ${formatNaira(cashToCollectKobo(order))} in cash from them.`;

  // Actions
  const handleMarkPickedUpAction = async () => {
    if (updatingStatus || !order?.id) return;

    // In-state Standard: weighed, and any extra settled, before pickup
    // (portal 0177). Checked before the pickup photo is uploaded.
    const recheckBlock = recheckBlockReason(order, recheckForOrder);
    if (recheckBlock) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      Alert.alert('Not ready for pickup', recheckBlock);
      return;
    }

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

    setUpdatingStatus(true);
    setPickupPhotoError('');
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      // 1. Upload the photo to private 'pickup-photos' bucket
      const photoPath = await uploadPickupPhoto(order.id, pickupPhotoUri);

      // 2. Mark order picked up with the photo path argument
      const updated = await markPickedUp(order.id, photoPath);
      const nextOrder = updated || { ...order, status: 'picked_up', package_pickup_photo_path: photoPath };
      setLocalOrder(nextOrder);
      setActiveOrder(nextOrder);
      updateActiveStatus('picked_up');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});

      // Batch: stay at the node until every accepted job is loaded.
      const nextToLoad = getJobsAwaitingPickup().find((j) => j.id !== order.id);
      if (nextToLoad) {
        selectJob(nextToLoad.id);
        setLocalOrder(nextToLoad);
        Alert.alert(
          'Parcel loaded',
          'Stay at the node — you have another parcel to pick up before you leave.'
        );
      }
    } catch (err) {
      console.error('[ActiveJob] Pickup confirmation failed:', err);
      Alert.alert('Pickup Error', err?.message || 'Could not mark order as picked up.');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleStartTripAction = async () => {
    if (updatingStatus || !order?.id) return;

    // Validation message, not a disabled button: don't leave the node with
    // accepted parcels still unloaded.
    const stillToLoad = getJobsAwaitingPickup().filter((j) => j.id !== order.id);
    if (stillToLoad.length > 0) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      Alert.alert(
        'Load your other parcels first',
        `You still have ${stillToLoad.length} accepted parcel${stillToLoad.length === 1 ? '' : 's'} to pick up at the node.`,
        [
          { text: 'Not now', style: 'cancel' },
          {
            text: 'Go to next parcel',
            onPress: () => {
              selectJob(stillToLoad[0].id);
              setLocalOrder(stillToLoad[0]);
            },
          },
        ]
      );
      return;
    }

    setUpdatingStatus(true);
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      const updated = await startTrip(order.id);
      const nextOrder = updated || { ...order, status: 'in_transit' };
      setLocalOrder(nextOrder);
      setActiveOrder(nextOrder);
      updateActiveStatus('in_transit');
      setNavigating(true);
      // Trip started: get the card out of the way so the route map shows.
      setIsJobCardMinimized(true);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (err) {
      Alert.alert('Trip Start Error', err?.message || 'Could not start trip.');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleCompleteDeliveryAction = async () => {
    // This is called after successful PIN verification in DeliveryOtpModal
    // The delivery status is already updated by rider_complete_delivery RPC
    // Just handle the UI state transition
    const nextOrder = { ...order, status: 'delivered' };
    setCompletedOrder(nextOrder);
    setLocalOrder(nextOrder);
    setNavigating(false);
    setJustDelivered(true);
    leavingRef.current = true;
    removeJob(order.id);
    if (order?.id) {
      resolveTicketsForOrder(
        order.id,
        ['delay', 'other', 'missing_package'],
        'Delivery completed and verified by receiver.'
      ).catch(() => {});
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  };

  const handleCreateReceiverTicket = async () => {
    if (submittingIssueTicket || !order?.id) return;
    setSubmittingIssueTicket(true);
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});

      // 1. Check if an active ticket already exists to prevent duplicates
      const existingTicket = await findActiveTicketForOrder(order.id);
      if (existingTicket) {
        setActiveOrderTicket(existingTicket);
        setReceiverIssueModalVisible(false);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
        Alert.alert(
          'Ticket Already Active',
          `Support ticket #${existingTicket.id.slice(0, 8)} is already open for this delivery. The Node Agent and Dispatch team are reviewing it.`,
          [
            { text: 'Wait at Drop-off Point', style: 'default' },
            {
              text: 'View Ticket Thread',
              style: 'default',
              onPress: () => {
                router.push({ pathname: '/ticket-detail', params: { ticketId: existingTicket.id } });
              },
            },
          ]
        );
        return;
      }

      const { session } = await import('../lib/session');
      const sess = await session.get();
      const currentNode = getState().currentNode;

      const recipientName = order.receiver_name || order.customer_name || 'Customer';
      const recipientPhone = order.receiver_phone || order.customer_phone || 'Not provided';
      const senderName = order.customer_name || 'Merchant';
      const senderPhone = order.customer_phone || 'Not provided';
      const dropoffAddr = order.dropoff_address || 'Designated drop-off point pin';
      const packageDesc = `${order.package_type || 'Package'} (${order.package_size || 'Standard'}${order.package_weight_kg ? `, ${order.package_weight_kg}kg` : ''})`;
      const isCodCash =
        order.payment_method === 'cash' ||
        order.payment_mode === 'cash' ||
        order.payment_mode === 'cod' ||
        order.payment_mode === 'pod';
      const paymentInfo = isCodCash
        ? `Cash on Delivery (COD): ${formatNaira(cashToCollectKobo(order))}`
        : `Prepaid Online: ${formatNaira(order.price_kobo)}`;

      const locStr = riderLocation?.latitude && riderLocation?.longitude
        ? `GPS: ${riderLocation.latitude.toFixed(5)}, ${riderLocation.longitude.toFixed(5)}`
        : 'At drop-off pin';

      const richDescription = [
        `🚨 ISSUE: RECIPIENT UNREACHABLE AT DROP-OFF POINT`,
        `--------------------------------------------------`,
        `• Order Ref: ${orderRef}`,
        `• Recipient: ${recipientName} (${recipientPhone})`,
        `• Sender / Merchant: ${senderName} (${senderPhone})`,
        `• Drop-off Address: ${dropoffAddr}`,
        `• Package: ${packageDesc}`,
        `• Payment Mode: ${paymentInfo}`,
        `• Rider Position: ${locStr}`,
        `• Rider Node: ${currentNode?.name || 'Assigned node'}`,
        `• Rider Wait Status: Waited 5+ minutes at designated drop-off point; multiple calls & chats placed with no response.`,
        `--------------------------------------------------`,
        `ACTION REQUESTED: Please reach out to customer/sender from dispatch desk, or authorize trip cancellation / return to sender.`
      ].join('\n');

      const ticket = await createSupportTicket({
        riderId: sess?.riderId,
        riderName: sess?.name || 'Rider',
        riderPhone: sess?.phone,
        nodeId: currentNode?.id || null,
        orderId: order.id,
        category: 'delay',
        subject: `[Receiver Unreachable] ${orderRef}`,
        description: richDescription,
        priority: 'urgent',
      });

      setActiveOrderTicket(ticket);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setReceiverIssueModalVisible(false);

      Alert.alert(
        'Node Agent Alerted',
        `Support ticket #${ticket.id.slice(0, 8)} has been opened with complete order and drop-off point details. The Node Agent and Dispatch team have been notified to contact the receiver or authorize order cancellation.`,
        [
          { text: 'Wait at Drop-off Point', style: 'default' },
          {
            text: 'View Ticket Thread',
            style: 'default',
            onPress: () => {
              router.push({ pathname: '/ticket-detail', params: { ticketId: ticket.id } });
            },
          },
        ]
      );
    } catch (err) {
      Alert.alert('Ticket Error', err?.message || 'Could not log support ticket.');
    } finally {
      setSubmittingIssueTicket(false);
    }
  };

  const handleConfirmReturn = async () => {
    if (returnBusy || !order?.id) return;
    if (selectedReturnReason === 'other' && !returnNote.trim()) {
      Alert.alert('Reason needed', 'Explain why the order is being returned.');
      return;
    }
    setReturnBusy(true);
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      const row = await initiateReturn(order.id, {
        reasonCode: selectedReturnReason,
        note: returnNote,
        coords: riderLocation,
      });
      const nextOrder = {
        ...order,
        status: row?.status || 'in_transit',
        return_status: row?.return_status || 'in_progress',
        status_reason: row?.status_reason ?? order.status_reason,
      };
      setLocalOrder(nextOrder);
      setActiveOrder(nextOrder);
      setReturnModalVisible(false);
      setReturnNote('');
      setNavigating(true);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      Alert.alert(
        'Return started',
        'Take the package back to the sender. The sender and NodeLink support have been notified.'
      );
    } catch (err) {
      Alert.alert('Could not start the return', err?.message || 'Please try again.');
    } finally {
      setReturnBusy(false);
    }
  };

  const handleTripCancelled = (row) => {
    const nextOrder = {
      ...order,
      status: row?.status || 'in_transit',
      return_status: row?.return_status || 'in_progress',
      status_reason: row?.status_reason || 'Trip cancelled by the rider',
    };
    setLocalOrder(nextOrder);
    setActiveOrder(nextOrder);
    setCancelTripVisible(false);
    setNavigating(true);
    Alert.alert(
      'Trip cancelled',
      'Take the package back to the sender. The sender and NodeLink support have been notified.'
    );
  };

  const handleWithdrawReturn = () => {
    if (returnBusy || !order?.id) return;
    Alert.alert(
      'Resume delivery?',
      'Only do this if the receiver is now available. The order goes back to a normal delivery, completed with the delivery code.',
      [
        { text: 'Keep returning', style: 'cancel' },
        {
          text: 'Resume delivery',
          onPress: async () => {
            setReturnBusy(true);
            try {
              const row = await withdrawReturn(order.id);
              const nextOrder = { ...order, status: row?.status || 'in_transit', return_status: null };
              setLocalOrder(nextOrder);
              setActiveOrder(nextOrder);
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
            } catch (err) {
              Alert.alert('Could not resume the delivery', err?.message || 'Please try again.');
            } finally {
              setReturnBusy(false);
            }
          },
        },
      ]
    );
  };

  const handleConfirmCancelOrder = async () => {
    if (rejecting || !order?.id) return;
    setRejecting(true);
    setCancelModalVisible(false);

    const reasonObj = getDeclineReasonByCode(selectedCancelReason);
    const isPolicyRefusal = isSafetyDeclineCode(selectedCancelReason);
    const codeString = reasonObj.code;
    const fullReason = cancelCustomNote.trim()
      ? `${codeString} | ${reasonObj.label} — ${cancelCustomNote.trim()}`
      : `${codeString} | ${reasonObj.label}`;

    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      await cancelAcceptedOrder(order.id, fullReason);

      // If rider cancelled/declined due to safety or policy violation at pickup, log support ticket for dispatch review
      if (isPolicyRefusal) {
        try {
          const { session } = await import('../lib/session');
          const sess = await session.get();
          const currentNode = getState().currentNode;
          const orderRef = formatOrderRef(order);

          await createSupportTicket({
            riderId: sess?.riderId,
            riderName: sess?.name || 'Rider',
            riderPhone: sess?.phone,
            nodeId: currentNode?.id || null,
            orderId: order.id,
            category: 'other',
            subject: `[POLICY REFUSAL REPORT] ${orderRef} (${codeString})`,
            description: [
              `🚨 RIDER POLICY REFUSAL REPORT`,
              `--------------------------------------------------`,
              `• Order Ref: ${orderRef}`,
              `• Violation Code: ${codeString}`,
              `• Description: ${reasonObj.label}`,
              `• Rider Additional Notes: ${cancelCustomNote.trim() || 'No additional note provided'}`,
              `• Sender / Customer: ${order.customer_name || 'Customer'} (${order.customer_phone || 'No phone'})`,
              `• Pickup Address: ${order.customer_address || order.pickup_label || 'Pickup location'}`,
              `• Service Node: ${currentNode?.name || 'Assigned node'}`,
              `--------------------------------------------------`,
              `RIDER ACTION: Rider inspected load at pickup and properly declined in accordance with NodeLink Rider Risk & Conduct Policy. Order cancelled and flagged for compliance review.`,
            ].join('\n'),
            priority: 'urgent',
          });
        } catch (ticketErr) {
          console.warn('[ActiveJob] Auto policy ticket note:', ticketErr?.message);
        }
      }

      leavingRef.current = true;
      removeJob(order.id);
      setCancelCustomNote('');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});

      if (isPolicyRefusal) {
        Alert.alert(
          'Policy Refusal Logged',
          'You have declined this parcel under NodeLink Safety Policy. An incident report has been filed with dispatch and the order has been cancelled.'
        );
      } else {
        Alert.alert(
          atPickup ? 'Job Released' : 'Order Cancelled',
          atPickup
            ? 'The job has been released with your reason. It does not count as a strike.'
            : 'The delivery order has been released back to the node queue.'
        );
      }
      router.replace('/(main)');
    } catch (err) {
      Alert.alert('Cancel Error', err?.message || 'Could not cancel order.');
    } finally {
      setRejecting(false);
    }
  };

  const handleConfirmDeclineOffer = async () => {
    if (rejecting || !order?.id) return;
    setRejecting(true);
    setDeclineModalVisible(false);

    const reasonObj = getDeclineReasonByCode(selectedDeclineReason);
    const codeString = reasonObj.code;
    const fullReason = declineCustomNote.trim()
      ? `${codeString} | ${reasonObj.label} — ${declineCustomNote.trim()}`
      : `${codeString} | ${reasonObj.label}`;

    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      await rejectOrder(order.id, fullReason);
      leavingRef.current = true;
      removeJob(order.id);
      setDeclineCustomNote('');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      router.replace('/(main)/jobs');
    } catch (err) {
      Alert.alert('Could not decline offer', err?.message || 'Please try again.');
    } finally {
      setRejecting(false);
    }
  };

  const handleAcceptOrder = async () => {
    if (accepting || !order?.id) return;
    setAccepting(true);
    try {
      const updated = await acceptOrder(order.id);
      const nextOrder = {
        ...order,
        ...(updated || {}),
        status: 'assigned',
        accepted_by_rider_at: updated?.accepted_by_rider_at || new Date().toISOString(),
      };
      setLocalOrder(nextOrder);
      setActiveOrder(nextOrder);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (err) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      if (!showBlockedIfDisciplined(err)) {
        Alert.alert('Could not accept order', err?.message || 'Please try again.');
      }
    } finally {
      setAccepting(false);
    }
  };

  // Communication Handlers
  const handleCallCustomer = async () => {
    const { activeCallManager } = await import('../lib/activeCallManager');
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
    if (!order?.id) return;
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      const { activeCallManager } = await import('../lib/activeCallManager');
      await activeCallManager.startOutboundCall({
        orderId: order.id,
        orderRef,
        customerName: isPickupStage
          ? (order.customer_name || 'Sender')
          : (order.receiver_name || order.customer_name || 'Recipient'),
      });
    } catch (err) {
      Alert.alert(
        'Call initiation',
        err?.message || 'Could not place in-app call. You can call directly via phone dialer.'
      );
    }
  };

  const handleStartCellularCallSender = () => {
    setCallModalVisible(false);
    const phone = senderPhone || order?.pickup_phone;
    if (!phone) {
      Alert.alert('Sender Phone', 'Phone number not available for sender.');
      return;
    }
    const cleanPhone = String(phone).replace(/\s+/g, '');
    Linking.openURL(`tel:${cleanPhone}`).catch(() => {
      Alert.alert('Dialer Error', `Unable to open dialer with ${cleanPhone}`);
    });
  };

  const handleStartCellularCallRecipient = () => {
    setCallModalVisible(false);
    const phone = receiverPhone;
    if (!phone) {
      Alert.alert('Recipient Phone', 'Phone number not available for recipient.');
      return;
    }
    const cleanPhone = String(phone).replace(/\s+/g, '');
    Linking.openURL(`tel:${cleanPhone}`).catch(() => {
      Alert.alert('Dialer Error', `Unable to open dialer with ${cleanPhone}`);
    });
  };

  const handleChatCustomer = () => {
    if (!order?.id) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    router.push({
      pathname: '/order-chat',
      params: {
        orderId: order.id,
        orderRef,
        customerName: isPickupStage
          ? (order.customer_name || 'Sender')
          : (order.receiver_name || order.customer_name || 'Recipient'),
      },
    });
  };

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

  // Celebration View upon delivery completion
  if (justDelivered) {
    const summaryOrder = completedOrder || order;
    const summaryMoney = getOrderMoney(summaryOrder);

    return (
      <View style={[styles.container, styles.celebrateContainer]}>
        <View style={styles.celebrateCard}>
          <View style={styles.successIcon}>
            <Ionicons name={icons.check} size={44} color={colors.white} />
          </View>
          <Text style={styles.successTitle}>Delivery Completed!</Text>
          <Text style={styles.successText}>
            Outstanding job. The package has been recorded delivered in the database.
          </Text>

          <View style={styles.earningSummaryBox}>
            <Text style={styles.earningSummaryLabel}>YOUR NET EARNING</Text>
            <Text style={styles.earningSummaryAmount}>{formatNaira(summaryMoney.earningKobo)}</Text>
            <Text style={styles.earningSummarySub}>
              {summaryMoney.isCash
                ? 'Your share of the cash the receiver pays'
                : 'Customer prepaid online · Awaiting node settlement'}
            </Text>
          </View>

          {summaryMoney.isCash ? (
            <>
              <CashBreakdown order={summaryOrder} collected style={{ marginBottom: 8 }} />
              <View style={styles.debtRemitNoticeBox}>
                <Text style={styles.debtRemitNoticeTitle}>
                  {summaryMoney.discountKobo > 0
                    ? `The receiver pays you ${formatNaira(summaryMoney.collectKobo)}`
                    : `The receiver pays you the full ${formatNaira(summaryMoney.totalKobo)}`}
                </Text>
                <Text style={styles.debtRemitNoticeSub}>
                  {summaryMoney.discountKobo > 0
                    ? `NodeLink credits you the ${formatNaira(summaryMoney.discountKobo)} customer discount. `
                    : ''}
                  {formatNaira(summaryMoney.commissionKobo)} of the price is NodeLink's commission, logged to your Cash
                  Debt ledger. Remit on your Earnings & Remittance screen before reaching ₦10,000.
                </Text>
              </View>
            </>
          ) : null}

          <View style={styles.celebrateActions}>
            {state.activeJobs.length > 0 ? (
              <Button
                onPress={() => router.replace('/(main)')}
                variant="primary"
                style={styles.celebrateBtn}
                icon={<Ionicons name="navigate" size={18} color="#FFF" />}
              >
                {`Continue to next delivery (${state.activeJobs.length} left)`}
              </Button>
            ) : null}
            <Button
              onPress={() => router.replace('/(main)/jobs')}
              variant={state.activeJobs.length > 0 ? 'secondary' : 'primary'}
              style={styles.celebrateBtn}
              icon={<Ionicons name="briefcase-outline" size={18} color={state.activeJobs.length > 0 ? '#0F172A' : '#FFF'} />}
            >
              Return to Jobs
            </Button>
            <Button
              onPress={() => router.replace('/trips')}
              variant="secondary"
              style={styles.celebrateBtn}
            >
              View Earnings & Remittance
            </Button>
          </View>
        </View>
      </View>
    );
  }

  // Active Target for unified card display
  const targetLabel = returning
    ? returnStatus === 'rejected'
      ? 'HAND TO NODE AGENT'
      : 'RETURN TO SENDER'
    : isAssigned
    ? 'PICKUP FROM SENDER'
    : 'DELIVERY DESTINATION';
  const targetAddress = returning
    ? (returnStatus === 'rejected' && (jobTarget?.nodeName || order?.pickup_node_name)) || pickupAddress
    : isAssigned
    ? pickupAddress
    : dropoffAddress;

  return (
    <View style={styles.container}>
      {/* Full-screen Google Map with Route Polyline and Markers */}
      <MapView
        ref={mapRef}
        style={styles.map}
        initialRegion={currentRegionRef.current || mapRegion}
        provider={GOOGLE_MAPS_API_KEY ? PROVIDER_GOOGLE : undefined}
        userInterfaceStyle="light"
        onRegionChangeComplete={(region) => {
          currentRegionRef.current = region;
        }}
        showsCompass={false}
        showsPointsOfInterest={false}
        rotateEnabled={false}
        pitchEnabled={false}
        onPanDrag={() => {
          setIsCameraFollowing(false);
          isCameraFollowingRef.current = false;
        }}
      >
        {routeCoordinates.length > 0 ? (
          <>
            <Polyline
              coordinates={routeCoordinates}
              strokeColor="rgba(16, 185, 129, 0.35)"
              strokeWidth={8}
              lineCap="round"
              lineJoin="round"
            />
            <Polyline
              coordinates={routeCoordinates}
              strokeColor="#10B981"
              strokeWidth={4.5}
              lineCap="round"
              lineJoin="round"
            />
          </>
        ) : null}

        {riderLocation ? (
          <>
            <Circle
              center={riderLocation}
              radius={28}
              fillColor="rgba(16, 185, 129, 0.18)"
              strokeColor="rgba(16, 185, 129, 0.45)"
              strokeWidth={1.5}
              zIndex={8}
            />
            <Marker
              coordinate={riderLocation}
              title="You (Rider)"
              image={getVehiclePin(vehicleType || order?.vehicle_type)}
              anchor={{ x: 0.5, y: 0.5 }}
              flat={true}
              rotation={vehicleHeading}
              zIndex={25}
            />
          </>
        ) : null}

        {pickup ? (
          <Marker
            coordinate={pickup}
            title="Pickup Point"
            description={pickupAddress}
            image={require('../assets/pins/pickup.png')}
            anchor={{ x: 0.5, y: 0.5 }}
            zIndex={10}
          />
        ) : null}

        {dropoff ? (
          <Marker
            coordinate={dropoff}
            title="Delivery Destination"
            description={dropoffAddress}
            image={require('../assets/pins/dropoff.png')}
            anchor={{ x: 0.5, y: 0.5 }}
            zIndex={20}
          />
        ) : null}

        {/* Other jobs in the batch (up to 3 held at once) */}
        <OtherJobMarkers jobs={state.activeJobs} selectedId={order?.id} />
      </MapView>

      {/* Turn-by-Turn In-App Navigation HUD */}
      {navigating && (navProgress || navSteps.length > 0) ? (
        <InAppNavigationHUD
          activeStep={navProgress?.activeStep || navSteps[0]}
          nextStep={navProgress?.nextStep || navSteps[1]}
          distanceToNextMeters={navProgress?.distanceToNextMeters}
          remainingDistanceKm={routeMeta.distanceKm}
          remainingDurationMins={routeMeta.durationMins}
          isArrived={arrived}
          routeLost={routeLost}
          destinationLabel={targetAddress || targetLabel}
          isCameraFollowing={isCameraFollowing}
          onBack={() => router.back()}
          onToggleCameraFollow={() => {
            setIsCameraFollowing(true);
            isCameraFollowingRef.current = true;
            if (riderLocation && mapRef.current) {
              mapRef.current.animateCamera(
                {
                  center: {
                    latitude: riderLocation.latitude,
                    longitude: riderLocation.longitude,
                  },
                  pitch: 25,
                  heading: vehicleHeading,
                  zoom: 17,
                },
                { duration: 600 }
              );
            }
          }}
          onOpenExternalMaps={() => {
            if (routeTarget) {
              openExternalNavigation(routeTarget.latitude, routeTarget.longitude, targetAddress || targetLabel);
            }
          }}
          topInset={insets.top + spacing.sm}
          onLayout={(e) => setHudHeight(e.nativeEvent.layout.height)}
        />
      ) : (
        /* Standard Top Floating Controls when navigation HUD is minimized */
        <View style={[styles.topControlsRow, { top: insets.top + spacing.sm }]} pointerEvents="box-none">
          <Pressable
            onPress={() => router.back()}
            style={styles.floatingRoundBtn}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Ionicons name="arrow-back" size={20} color={colors.charcoal} />
          </Pressable>

          {routeMeta.distanceKm ? (
            <View style={styles.navMetricBadge}>
              <View style={styles.navMetricDot} />
              <Text style={styles.navMetricText}>
                {routeMeta.distanceKm} km {routeMeta.durationMins ? `• ~${routeMeta.durationMins}m` : ''}
              </Text>
            </View>
          ) : null}

          <Pressable
            onPress={() => {
              setIsCameraFollowing(true);
              isCameraFollowingRef.current = true;
              handleRecenterMap();
            }}
            style={styles.floatingRoundBtn}
            accessibilityRole="button"
            accessibilityLabel="Center map"
          >
            <Ionicons name="navigate" size={19} color="#10B981" />
          </Pressable>
        </View>
      )}

      {/* Location Permission Warning Banner */}
      {!locationPermissionGranted && (
        <Pressable
          onPress={async () => {
            const res = await ensureLocationPermission({ showDialog: true });
            if (res.granted) {
              setLocationPermissionGranted(true);
              setLocationAttempt((c) => c + 1);
            }
          }}
          style={[styles.locationWarningBanner, { top: insets.top + spacing.sm + 52 }]}
          accessibilityRole="button"
          accessibilityLabel="Enable location permission"
        >
          <Ionicons name="warning" size={17} color="#B45309" />
          <Text style={styles.locationWarningText} numberOfLines={2}>
            GPS access disabled. Live routing & tracking paused. Tap to enable.
          </Text>
          <Ionicons name="chevron-forward" size={15} color="#B45309" />
        </Pressable>
      )}

      {/* Pickup/dropoff point missing or only approximate */}
      {jobTarget?.missing || jobTarget?.approximate ? (
        <View
          style={[
            styles.locationWarningBanner,
            { top: insets.top + spacing.sm + (locationPermissionGranted ? 52 : 104) },
          ]}
        >
          <Ionicons name="warning" size={17} color="#B45309" />
          <Text style={styles.locationWarningText} numberOfLines={3}>
            {jobTarget.missing
              ? `This order has no ${jobTarget.stage === 'dropoff' ? 'drop-off' : 'pickup'} location. Call the ${jobTarget.stage === 'dropoff' ? 'receiver' : 'sender'} for directions.`
              : `Exact pickup pin missing — routing to ${jobTarget.nodeName || 'the pickup node'}. Call the sender for the exact spot.`}
          </Text>
        </View>
      ) : null}

      {/* UNIFORM BOLT-GRADE ACTIVE ORDER CARD (Matching Home screen) */}
      {/* The container spans from under the top HUD/controls to the bottom inset, so a
          tall card shrinks and scrolls its details instead of sliding under the HUD. */}
      <KeyboardAvoider
        style={[
          styles.bottomCardContainer,
          {
            top:
              insets.top +
              spacing.sm * 2 +
              (navigating && (navProgress || navSteps.length > 0) && hudHeight ? hudHeight : TOP_CONTROLS_HEIGHT),
            bottom: insets.bottom + spacing.lg,
          },
        ]}
        pointerEvents="box-none"
      >
        {isJobCardMinimized ? (
          /* ------------------------------------------------------------ */
          /* MINIMIZED ACTIVE ORDER PILL (FULL SCREEN MAP)                */
          /* ------------------------------------------------------------ */
          <Pressable
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              setIsJobCardMinimized(false);
            }}
            style={styles.minimizedJobCard}
            accessibilityRole="button"
            accessibilityLabel="Expand active delivery card"
          >
            <View style={styles.minimizedLeft}>
              <View
                style={[
                  styles.stagePill,
                  styles.minimizedStagePill,
                  status === 'in_transit'
                    ? styles.stagePillGreen
                    : status === 'picked_up'
                    ? styles.stagePillBlue
                    : styles.stagePillOrange,
                ]}
              >
                <View style={styles.pulseDot} />
                <Text style={styles.stagePillText}>
                  {status === 'in_transit'
                    ? 'IN TRANSIT'
                    : status === 'picked_up'
                    ? 'PICKED UP'
                    : 'HEADING TO PICKUP'}
                </Text>
              </View>
              <Text style={styles.minimizedDestText} numberOfLines={1}>
                {status === 'assigned'
                  ? `To: ${pickupAddress}`
                  : `To: ${recipientName || dropoffAddress}`}
              </Text>
            </View>

            <View style={styles.minimizedRight}>
              <View style={styles.minimizedEarnBadge}>
                <Text style={styles.earningSub}>Earning</Text>
                <Text style={styles.minimizedEarnAmount}>{formatNaira(rawEarning)}</Text>
              </View>
              <View style={styles.expandChevronCircle}>
                <Ionicons name="chevron-up" size={18} color="#10B981" />
              </View>
            </View>
          </Pressable>
        ) : (
        <View style={styles.activeDeliveryCard}>
          {/* Header Row: Stage Pill + Order Ref + Rider Net Earning + Minimize */}
          <View style={styles.activeCardHeaderRow}>
            <View style={styles.activeBadgeGroup}>
              <View
                style={[
                  styles.stagePill,
                  status === 'in_transit'
                    ? styles.stagePillGreen
                    : status === 'picked_up'
                    ? styles.stagePillBlue
                    : styles.stagePillOrange,
                ]}
              >
                <View style={styles.pulseDot} />
                <Text style={styles.stagePillText}>
                  {returning
                    ? 'RETURNING'
                    : status === 'in_transit'
                    ? 'IN TRANSIT'
                    : status === 'picked_up'
                    ? 'PICKED UP'
                    : 'HEADING TO PICKUP'}
                </Text>
              </View>
              <Text style={styles.orderRefText}>{orderRef}</Text>
            </View>

            <View style={styles.activeCardHeaderRight}>
              <View style={styles.earningBadge}>
                <Text style={styles.earningSub}>Earning</Text>
                <Text style={styles.earningAmount}>{formatNaira(rawEarning)}</Text>
              </View>
              <Pressable
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  setIsJobCardMinimized(true);
                }}
                style={({ pressed }) => [styles.headerMinimizeBtn, pressed && styles.btnPressed]}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Minimize card to see full map"
              >
                <Ionicons name="chevron-down" size={18} color="#475569" />
              </Pressable>
            </View>
          </View>

          <JobSwitcher
            jobs={state.activeJobs}
            selectedId={order?.id}
            onSelect={(id) => {
              selectJob(id);
              const next = getState().activeJobs.find((j) => j.id === id);
              if (next) setLocalOrder(next);
            }}
          />

          {order?.handed_over ? (
            <View style={styles.handoverBanner}>
              <Ionicons name="swap-horizontal" size={16} color="#1D4ED8" />
              <Text style={styles.handoverText}>Handed to you by the node agent</Text>
            </View>
          ) : null}

          {/* Only what the rider needs at a glance; actions live in the sheet.
              Scrolls only on very small screens. */}
          <ScrollView
            style={styles.cardDetailsScroll}
            showsVerticalScrollIndicator={false}
            nestedScrollEnabled
          >
            <OrderStepper currentStatus={status} style={{ marginVertical: 6 }} />

            {/* Cash to collect and how it splits; who paid is confirmed at delivery */}
            {isCash ? (
              <>
                <CashBreakdown order={order} />
                {/* On a return, record who paid: if the sender paid up front,
                    the rider gives that cash back (see the return notice). */}
                {returning ? <CashReceivedCheck order={order} /> : null}
              </>
            ) : (
              // Card trip (portal 0096): it must be paid before pickup.
              <View style={[styles.paymentBadge, styles.payOnlineBadge, cardUnpaid && styles.payUnpaidBadge]}>
                <Ionicons name="card-outline" size={13} color={cardUnpaid ? '#B45309' : '#0369A1'} />
                <Text style={[styles.paymentText, { color: cardUnpaid ? '#B45309' : '#0369A1' }]}>
                  {order.customer_paid_at
                    ? 'Card, paid • No cash collection'
                    : cardUnpaid
                    ? 'Card, not paid yet • Customer must pay before pickup'
                    : 'Card • No cash collection'}
                </Text>
              </View>
            )}

            {/* Addresses */}
            <View style={styles.expandedRouteBox}>
              <View style={styles.expandedRouteItem}>
                <Ionicons name="location" size={15} color="#10B981" />
                <View style={{ flex: 1 }}>
                  <Text style={styles.expandedRouteLabel}>Pickup</Text>
                  <ExpandableAddress key={`${order.id}-pickupAddress`} text={pickupAddress} />
                  <Text style={styles.expandedRouteSub} numberOfLines={1}>
                    {senderName}
                    {senderPhone ? ` · ${senderPhone}` : ''}
                    {pickupAddress !== pickupNodeName ? ` · ${pickupNodeName} node` : ''}
                  </Text>
                </View>
              </View>
              <View style={styles.expandedRouteDivider} />
              <View style={styles.expandedRouteItem}>
                <Ionicons name="flag" size={15} color="#EA580C" />
                <View style={{ flex: 1 }}>
                  <Text style={styles.expandedRouteLabel}>Drop-off</Text>
                  <ExpandableAddress key={`${order.id}-dropoffAddress`} text={dropoffAddress} />
                  {/* Who to hand it to: stands out from the address */}
                  <View style={styles.recipientRow}>
                    <Ionicons name="person" size={12} color="#9A3412" />
                    <Text style={styles.recipientText} numberOfLines={1}>
                      {recipientName}
                      {receiverPhone ? <Text style={styles.recipientPhone}>{`  ·  ${receiverPhone}`}</Text> : null}
                    </Text>
                  </View>
                </View>
              </View>
            </View>
          </ScrollView>

          {/* Call · Chat · Google Maps · More on one row, the stage button full width below */}
          <View style={styles.cardFooterRow}>
            <Pressable
              onPress={handleCallCustomer}
              style={({ pressed }) => [styles.footerIconBtn, styles.footerCallBtn, pressed && styles.btnPressed]}
              accessibilityRole="button"
              accessibilityLabel={isAssigned ? 'Call sender' : 'Call'}
            >
              <Ionicons name="call" size={18} color="#10B981" />
              <Text style={[styles.footerBtnLabel, { color: '#047857' }]}>Call</Text>
            </Pressable>
            <Pressable
              onPress={handleChatCustomer}
              style={({ pressed }) => [
                styles.footerIconBtn,
                styles.footerChatBtn,
                unreadChatCount > 0 && styles.footerChatBtnUnread,
                pressed && styles.btnPressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel={unreadChatCount > 0 ? `${unreadChatCount} new messages` : 'Chat'}
            >
              <Ionicons name="chatbubble-ellipses" size={18} color={unreadChatCount > 0 ? '#FFFFFF' : '#0284C7'} />
              <Text style={[styles.footerBtnLabel, { color: unreadChatCount > 0 ? '#FFFFFF' : '#0369A1' }]}>Chat</Text>
              {unreadChatCount > 0 ? (
                <View style={styles.footerBadge}>
                  <Text style={styles.footerBadgeText}>{unreadChatCount > 9 ? '9+' : unreadChatCount}</Text>
                </View>
              ) : null}
            </Pressable>
            <Pressable
              onPress={() => {
                if (routeTarget) {
                  openExternalNavigation(routeTarget.latitude, routeTarget.longitude, targetAddress || targetLabel);
                }
              }}
              style={({ pressed }) => [styles.footerIconBtn, styles.footerNavBtn, pressed && styles.btnPressed]}
              accessibilityRole="button"
              accessibilityLabel="Open in Google Maps"
            >
              <Ionicons name="logo-google" size={17} color="#4285F4" />
              <Text style={[styles.footerBtnLabel, { color: '#1D4ED8' }]} numberOfLines={1}>Google Maps</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                setActionsSheetVisible(true);
              }}
              disabled={updatingStatus}
              style={({ pressed }) => [styles.footerIconBtn, styles.footerMoreBtn, pressed && styles.btnPressed]}
              accessibilityRole="button"
              accessibilityLabel="More actions"
            >
              <Ionicons name="ellipsis-horizontal" size={18} color="#475569" />
              <Text style={[styles.footerBtnLabel, { color: '#475569' }]}>More</Text>
            </Pressable>
          </View>
          <Button
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              if (stageButton.onPress) stageButton.onPress();
              else setActionsSheetVisible(true);
            }}
            disabled={updatingStatus || (status === 'picked_up' && rejecting)}
            loading={updatingStatus}
            variant={stageButton.variant}
            size="md"
            style={styles.footerStageBtn}
            icon={<Ionicons name={stageButton.icon} size={17} color="#FFF" />}
          >
            {stageButton.label}
          </Button>
        </View>
        )}
      </KeyboardAvoider>

      {/* Job actions: everything that isn't needed at a glance */}
      <JobActionsSheet
        visible={actionsSheetVisible}
        onClose={() => setActionsSheetVisible(false)}
        title={stageButton.sheetTitle}
        subtitle={`${orderRef} · ${returning || status !== 'assigned' ? recipientName : senderName}`}
      >
        <View style={styles.sheetActionsCol}>
                {returning ? (
                  <View style={styles.assignedActionCol}>
                    <View style={[styles.returnNotice, returnStatus === 'rejected' && styles.returnNoticeRejected]}>
                      <View style={styles.returnNoticeHeader}>
                        <Ionicons
                          name={returnStatus === 'rejected' ? 'alert-circle' : 'return-up-back'}
                          size={16}
                          color={returnStatus === 'rejected' ? '#DC2626' : '#B45309'}
                        />
                        <Text style={styles.returnNoticeTitle}>
                          {returnStatus === 'rejected'
                            ? 'Sender did not accept the package'
                            : tripCancelled
                            ? 'You cancelled this trip'
                            : 'Returning to sender'}
                        </Text>
                      </View>
                      <Text style={styles.returnNoticeBody}>
                        {returnStatus === 'rejected'
                          ? 'The sender did not accept the package back. NodeLink support will contact you. Hand the package to the node agent at the pickup node.'
                          : tripCancelled
                          ? senderPaidCash
                            ? `Take the package back to the pickup address and have the sender confirm they have it. Give the sender back the ${formatNaira(cashToCollectKobo(order))} they paid you. You are not paid for this trip.`
                            : 'Take the package back to the pickup address and have the sender confirm they have it. Collect nothing from the sender. You are not paid for this trip.'
                          : order.customer_paid_at
                          ? `Take the package back to the pickup address and have the sender confirm they have it. ${returnCashNote}`
                          : `Take the package back to the pickup address. When the sender confirms they have it, ${returnCashNote}`}
                      </Text>
                    </View>

                    {returnStatus === 'rejected' ? (
                      <ReturnClaimCard orderId={order.id} />
                    ) : tripCancelled ? null : (
                      <Pressable
                        onPress={() => fromSheet(handleWithdrawReturn)}
                        disabled={returnBusy}
                        style={({ pressed }) => [styles.issueLinkPress, pressed && styles.btnPressed]}
                        accessibilityRole="button"
                        accessibilityLabel="Receiver is now available, resume delivery"
                      >
                        <Ionicons name="arrow-undo-outline" size={14} color="#0284C7" />
                        <Text style={[styles.issueLinkText, { color: '#0284C7' }]}>
                          {returnBusy ? 'Resuming…' : 'Receiver turned up? Resume delivery'}
                        </Text>
                      </Pressable>
                    )}
                  </View>
                ) : status === 'in_transit' ? (
                  <View style={styles.assignedActionCol}>
                    <Button
                      onPress={() => fromSheet(() => setDeliveryOtpModalVisible(true))}
                      loading={updatingStatus}
                      disabled={updatingStatus}
                      variant="primary"
                      size="md"
                      block
                      style={styles.primaryActionBtn}
                      icon={<Ionicons name="key" size={17} color="#FFF" />}
                    >
                      Verify Delivery Code
                    </Button>

                    <Pressable
                      onPress={() => fromSheet(() => setReceiverIssueModalVisible(true))}
                      disabled={updatingStatus}
                      style={({ pressed }) => [styles.issueLinkPress, pressed && styles.btnPressed]}
                      accessibilityRole="button"
                      accessibilityLabel="Receiver unreachable or no show"
                    >
                      <Ionicons name="alert-circle-outline" size={14} color="#D97706" />
                      <Text style={styles.issueLinkText}>Can't meet receiver? Report issue</Text>
                    </Pressable>

                    <Pressable
                      onPress={() => fromSheet(() => setReturnModalVisible(true))}
                      disabled={updatingStatus || returnBusy}
                      style={({ pressed }) => [styles.cancelLinkPress, pressed && styles.btnPressed]}
                      accessibilityRole="button"
                      accessibilityLabel="Return package to sender"
                    >
                      <Ionicons name="return-up-back" size={14} color="#EF4444" />
                      <Text style={styles.cancelLinkText}>Return to sender</Text>
                    </Pressable>

                    {/* The rider's own choice: he pays the commission (portal 0113) */}
                    <Pressable
                      onPress={() => fromSheet(() => setCancelTripVisible(true))}
                      disabled={updatingStatus || returnBusy}
                      style={({ pressed }) => [styles.cancelLinkPress, pressed && styles.btnPressed]}
                      accessibilityRole="button"
                      accessibilityLabel="Cancel this trip"
                    >
                      <Ionicons name="close-circle-outline" size={14} color="#EF4444" />
                      <Text style={styles.cancelLinkText}>Cancel trip</Text>
                    </Pressable>
                  </View>
                ) : status === 'picked_up' ? (
                  <View style={styles.assignedActionCol}>
                    {/* Once picked up an order can't be cancelled, only returned (portal 0094) */}
                    <Pressable
                      onPress={() => fromSheet(() => setReturnModalVisible(true))}
                      disabled={updatingStatus || returnBusy}
                      style={({ pressed }) => [styles.cancelLinkPress, pressed && styles.btnPressed]}
                      accessibilityRole="button"
                      accessibilityLabel="Return package to sender"
                    >
                      <Ionicons name="return-up-back" size={14} color="#EF4444" />
                      <Text style={styles.cancelLinkText}>Return to sender</Text>
                    </Pressable>

                    {/* The rider's own choice: he pays the commission (portal 0113) */}
                    <Pressable
                      onPress={() => fromSheet(() => setCancelTripVisible(true))}
                      disabled={updatingStatus || returnBusy}
                      style={({ pressed }) => [styles.cancelLinkPress, pressed && styles.btnPressed]}
                      accessibilityRole="button"
                      accessibilityLabel="Cancel this trip"
                    >
                      <Ionicons name="close-circle-outline" size={14} color="#EF4444" />
                      <Text style={styles.cancelLinkText}>Cancel trip</Text>
                    </Pressable>
                  </View>
                ) : (
                  <View style={styles.assignedActionCol}>
                    {order?.id ? <ArrivedButton orderId={order.id} /> : null}

                    {order?.id && order?.accepted_by_rider_at && isInStateStandard(order) ? (
                      <StandardRecheckCard order={order} onChange={handleRecheckChange} />
                    ) : null}

                    {/* First State of Item Photo Card (Pickup Stage) */}
                    <View style={styles.pickupPhotoCard}>
                      <View style={styles.pickupPhotoCardHeader}>
                        <Ionicons name="camera" size={14} color={pickupPhotoUri ? '#059669' : '#D97706'} />
                        <Text style={[styles.pickupPhotoCardTitle, pickupPhotoUri && { color: '#065F46' }]}>
                          FIRST STATE OF ITEM {pickupPhotoUri ? '(ATTACHED)' : '(PHOTO REQUIRED)'}
                        </Text>
                      </View>

                      {pickupPhotoUri ? (
                        <View style={styles.pickupPhotoPreviewRow}>
                          <Image source={{ uri: pickupPhotoUri }} style={styles.pickupPhotoThumb} resizeMode="cover" />
                          <View style={{ flex: 1 }}>
                            <View style={styles.photoReadyBadge}>
                              <Ionicons name="checkmark-circle" size={12} color="#10B981" />
                              <Text style={styles.photoReadyText}>Item Photo Ready</Text>
                            </View>
                            <Text style={styles.photoHintText}>Documented before pickup</Text>
                          </View>
                          <Pressable
                            onPress={() => openPhotoFromSheet()}
                            style={styles.retakePhotoBtn}
                            hitSlop={8}
                          >
                            <Ionicons name="camera-reverse" size={13} color="#334155" />
                            <Text style={styles.retakePhotoBtnText}>Retake</Text>
                          </Pressable>
                        </View>
                      ) : (
                        <Pressable
                          onPress={() => {
                            setPickupPhotoError('');
                            openPhotoFromSheet();
                          }}
                          style={[
                            styles.snapPhotoPromptBtn,
                            pickupPhotoError ? styles.snapPhotoPromptBtnError : null,
                          ]}
                        >
                          <View style={styles.snapPhotoPromptLeft}>
                            <View style={[styles.snapPhotoIconBox, pickupPhotoError ? { backgroundColor: '#FEE2E2' } : null]}>
                              <Ionicons
                                name="camera"
                                size={18}
                                color={pickupPhotoError ? '#DC2626' : '#059669'}
                              />
                            </View>
                            <View style={{ flex: 1 }}>
                              <Text style={[styles.snapPhotoPromptTitle, pickupPhotoError ? { color: '#DC2626' } : null]}>
                                {pickupPhotoError || 'Snap photo of sealed parcel'}
                              </Text>
                              <Text style={styles.snapPhotoPromptSub}>
                                Photograph item condition before loading
                              </Text>
                            </View>
                          </View>
                          <Ionicons name="chevron-forward" size={16} color="#94A3B8" />
                        </Pressable>
                      )}
                    </View>

                    <Button
                      onPress={() => fromSheet(handleMarkPickedUpAction)}
                      loading={updatingStatus}
                      disabled={updatingStatus || rejecting || !pickupPhotoUri}
                      variant={!pickupPhotoUri ? 'secondary' : 'primary'}
                      size="md"
                      block
                      style={[styles.primaryActionBtn, !pickupPhotoUri && { opacity: 0.6 }]}
                      icon={<Ionicons name={!pickupPhotoUri ? 'camera-outline' : 'cube'} size={17} color={!pickupPhotoUri ? '#94A3B8' : '#FFF'} />}
                    >
                      {!pickupPhotoUri ? 'Photo Required to Confirm Pickup' : 'Confirm Pickup'}
                    </Button>

                    <Pressable
                      onPress={() => fromSheet(() => setCancelModalVisible(true))}
                      disabled={updatingStatus || rejecting}
                      style={({ pressed }) => [styles.cancelLinkPress, pressed && styles.btnPressed]}
                      accessibilityRole="button"
                      accessibilityLabel="Cancel order"
                    >
                      <Ionicons name="close-circle-outline" size={14} color="#EF4444" />
                      <Text style={styles.cancelLinkText}>Cancel Order</Text>
                    </Pressable>
                  </View>
                )}
        </View>

        <SheetDivider />

        {/* Package, photos */}
        <View style={styles.metaRow}>
          <View style={[styles.packageBadge, isFragile && styles.pkgFragile]}>
            <Ionicons
              name={isFragile ? 'shield-outline' : isWet ? 'water-outline' : 'cube-outline'}
              size={12}
              color={isFragile ? '#B45309' : isWet ? colors.blue : colors.charcoal}
            />
            <Text style={[styles.packageBadgeText, isFragile && { color: '#B45309' }]}>
              {isFragile ? 'Fragile' : isWet ? 'Wet' : 'Dry'}
              {order.package_weight_kg ? ` • ${order.package_weight_kg}kg` : ''}
            </Text>
          </View>
          {/* The sender's booking photo: any in-state order (portal 0179). */}
          {order.booking_photo_path && order.interstate !== true ? (
            <BookingPhotoPill
              path={order.booking_photo_path}
              style={styles.packagePhotoPill}
              textStyle={styles.packagePhotoPillText}
            />
          ) : null}
          {order.package_photo_url ? (
            <Pressable
              onPress={() => fromSheet(() => setPhotoViewerVisible(true))}
              style={styles.packagePhotoPill}
              hitSlop={6}
            >
              <Ionicons name="image-outline" size={12} color="#4F46E5" />
              <Text style={styles.packagePhotoPillText}>View Photo</Text>
            </Pressable>
          ) : null}
        </View>

        {/* Report the customer to NodeLink support (portal 0118) */}
        <SheetAction
          icon="flag-outline"
          label="Report customer"
          hint="Abuse, fraud or anything NodeLink should know"
          onPress={() => fromSheet(() => setReportVisible(true))}
        />
      </JobActionsSheet>

      {/* Uniform Contact Call Modal */}
      <ContactCallModal
        visible={callModalVisible}
        onClose={() => setCallModalVisible(false)}
        orderRef={orderRef}
        recipientName={recipientName}
        recipientPhone={receiverPhone}
        onRecipientCellularCall={handleStartCellularCallRecipient}
        senderName={senderName}
        senderPhone={senderPhone}
        onSenderInAppCall={handleStartInAppCall}
        onSenderCellularCall={handleStartCellularCallSender}
      />

      {/* Confirmation Modal 1: Decline Offer with Grouped Reason Picker */}
      <Modal
        visible={declineModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setDeclineModalVisible(false)}
      >
        <KeyboardAvoider style={styles.modalOverlay}>
          <View style={[styles.cancelSheet, { paddingBottom: 36 + insets.bottom }]}>
            <View style={styles.cancelHeader}>
              <View style={[styles.cancelIconWrap, { backgroundColor: '#FEE2E2' }]}>
                <Ionicons name="close-circle" size={22} color="#EF4444" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.cancelTitle}>Decline Delivery Offer?</Text>
                <Text style={styles.cancelSub}>
                  Select a reason to release this job back to the node queue.
                </Text>
                <Text style={styles.declineFreeNote}>
                  Declining an offer is free. It doesn't count against your record.
                </Text>
              </View>
            </View>

            <Text style={styles.cancelReasonHeader}>SELECT REASON FOR DECLINING (REQUIRED):</Text>
            <ScrollView style={styles.cancelReasonScroll} nestedScrollEnabled showsVerticalScrollIndicator={false}>
              {DECLINE_GROUPS.map((group) => (
                <View key={group.id} style={styles.groupContainer}>
                  <View style={styles.groupHeaderRow}>
                    <Ionicons name={group.icon || 'list-outline'} size={14} color={group.isSafety ? '#DC2626' : '#64748B'} />
                    <Text style={[styles.groupTitleText, group.isSafety && styles.groupTitleSafety]}>
                      {group.title.toUpperCase()}
                    </Text>
                  </View>
                  {group.reasons.map((reason) => {
                    const isSelected = selectedDeclineReason === reason.code;
                    return (
                      <Pressable
                        key={reason.code}
                        onPress={() => {
                          Haptics.selectionAsync().catch(() => {});
                          setSelectedDeclineReason(reason.code);
                        }}
                        style={[
                          styles.reasonItem,
                          group.isSafety && styles.reasonItemPolicy,
                          isSelected && styles.reasonItemSelected,
                        ]}
                      >
                        <View style={[styles.reasonRadio, isSelected && styles.reasonRadioSelected]}>
                          {isSelected ? <View style={styles.reasonRadioDot} /> : null}
                        </View>
                        {group.isSafety ? (
                          <Ionicons name="shield-half-outline" size={15} color="#DC2626" style={{ marginRight: 2 }} />
                        ) : null}
                        <Text style={[styles.reasonText, isSelected && styles.reasonTextSelected]}>
                          {reason.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ))}
            </ScrollView>

            {/* Optional Additional Detail */}
            <View style={styles.cancelNoteWrap}>
              <View style={styles.cancelNoteHeaderRow}>
                <Text style={styles.cancelNoteLabel}>
                  {isSafetyDeclineCode(selectedDeclineReason)
                    ? 'SAFETY NOTE / REPORT DETAILS (OPTIONAL):'
                    : selectedDeclineReason === 'other'
                    ? 'DETAILS / NOTE (RECOMMENDED):'
                    : 'ADDITIONAL NOTE (OPTIONAL):'}
                </Text>
              </View>
              <TextInput
                value={declineCustomNote}
                onChangeText={setDeclineCustomNote}
                placeholder={
                  isSafetyDeclineCode(selectedDeclineReason)
                    ? 'e.g. Sender insisted on sending wrapped bundle of cash / suspicious powder...'
                    : selectedDeclineReason === 'other'
                    ? 'Explain the reason...'
                    : 'Add brief note for dispatch...'
                }
                placeholderTextColor="#94A3B8"
                style={styles.cancelNoteInput}
                multiline
                maxLength={200}
              />
            </View>

            <View style={styles.cancelActions}>
              <Button
                onPress={() => setDeclineModalVisible(false)}
                variant="secondary"
                size="md"
                style={{ flex: 1 }}
              >
                Keep Offer
              </Button>
              <Button
                onPress={handleConfirmDeclineOffer}
                loading={rejecting}
                disabled={rejecting}
                variant="danger"
                size="md"
                style={{ flex: 1 }}
              >
                Confirm Decline
              </Button>
            </View>
          </View>
        </KeyboardAvoider>
      </Modal>

      {/* Confirmation Modal 2: Cancel Accepted Order with Reason Picker */}
      <Modal
        visible={cancelModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setCancelModalVisible(false)}
      >
        <KeyboardAvoider style={styles.modalOverlay}>
          <View style={[styles.cancelSheet, { paddingBottom: 36 + insets.bottom }]}>
            <View style={styles.cancelHeader}>
              <View style={styles.cancelIconWrap}>
                <Ionicons name="alert-circle" size={22} color="#EF4444" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.cancelTitle}>{atPickup ? 'Release This Job?' : 'Cancel Delivery Order?'}</Text>
                <Text style={styles.cancelSub}>
                  The order will be released back to the node queue for other riders.
                </Text>
                {atPickup ? (
                  <Text style={styles.cancelNoStrikeNote}>
                    You are at the pickup, so this does not count as a strike. A reason is required.
                  </Text>
                ) : (
                  <Text style={styles.cancelRecordWarning}>
                    Cancelling now counts as a strike. If there is a problem at the pickup, go there first.
                  </Text>
                )}
              </View>
            </View>

            <Text style={styles.cancelReasonHeader}>SELECT REASON FOR CANCELLATION (REQUIRED):</Text>
            <ScrollView style={styles.cancelReasonScroll} nestedScrollEnabled showsVerticalScrollIndicator={false}>
              {DECLINE_GROUPS.map((group) => (
                <View key={group.id} style={styles.groupContainer}>
                  <View style={styles.groupHeaderRow}>
                    <Ionicons name={group.icon || 'list-outline'} size={14} color={group.isSafety ? '#DC2626' : '#64748B'} />
                    <Text style={[styles.groupTitleText, group.isSafety && styles.groupTitleSafety]}>
                      {group.title.toUpperCase()}
                    </Text>
                  </View>
                  {group.reasons.map((reason) => {
                    const isSelected = selectedCancelReason === reason.code;
                    return (
                      <Pressable
                        key={reason.code}
                        onPress={() => {
                          Haptics.selectionAsync().catch(() => {});
                          setSelectedCancelReason(reason.code);
                        }}
                        style={[
                          styles.reasonItem,
                          group.isSafety && styles.reasonItemPolicy,
                          isSelected && styles.reasonItemSelected,
                        ]}
                      >
                        <View style={[styles.reasonRadio, isSelected && styles.reasonRadioSelected]}>
                          {isSelected ? <View style={styles.reasonRadioDot} /> : null}
                        </View>
                        {group.isSafety ? (
                          <Ionicons name="shield-half-outline" size={15} color="#DC2626" style={{ marginRight: 2 }} />
                        ) : null}
                        <Text style={[styles.reasonText, isSelected && styles.reasonTextSelected]}>
                          {reason.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ))}
            </ScrollView>

            {/* Optional Additional Detail / Policy Report Notes */}
            <View style={styles.cancelNoteWrap}>
              <View style={styles.cancelNoteHeaderRow}>
                <Text style={styles.cancelNoteLabel}>
                  {isSafetyDeclineCode(selectedCancelReason)
                    ? 'SAFETY NOTE / REPORT DETAILS (OPTIONAL):'
                    : selectedCancelReason === 'other'
                    ? 'DETAILS / NOTE (RECOMMENDED):'
                    : 'ADDITIONAL NOTE (OPTIONAL):'}
                </Text>
              </View>
              <TextInput
                value={cancelCustomNote}
                onChangeText={setCancelCustomNote}
                placeholder={
                  isSafetyDeclineCode(selectedCancelReason)
                    ? 'e.g. Sender insisted on sending wrapped bundle of cash / suspicious powder...'
                    : selectedCancelReason === 'other'
                    ? 'Explain the reason...'
                    : 'Add brief note for dispatch...'
                }
                placeholderTextColor="#94A3B8"
                style={styles.cancelNoteInput}
                multiline
                maxLength={200}
              />
            </View>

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
                loading={rejecting}
                disabled={rejecting}
                variant="danger"
                size="md"
                style={{ flex: 1 }}
              >
                {atPickup ? 'Release Job' : 'Confirm Cancel'}
              </Button>
            </View>
          </View>
        </KeyboardAvoider>
      </Modal>

      {/* Return to sender: reason picker (portal 0094) */}
      <Modal
        visible={returnModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setReturnModalVisible(false)}
      >
        <KeyboardAvoider style={styles.modalOverlay}>
          <View style={[styles.cancelSheet, { paddingBottom: 36 + insets.bottom }]}>
            <View style={styles.cancelHeader}>
              <View style={[styles.cancelIconWrap, { backgroundColor: '#FEF3C7' }]}>
                <Ionicons name="return-up-back" size={22} color="#D97706" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.cancelTitle}>Return to Sender?</Text>
                <Text style={styles.cancelSub}>
                  {order.customer_paid_at
                    ? 'You take the package back to the pickup address. The sender is notified. The order is already paid, so you collect nothing and NodeLink pays you your share.'
                    : senderPaidCash
                    ? 'You take the package back to the pickup address. The sender is notified. You recorded that the sender already paid you, so you collect nothing more.'
                    : `You take the package back to the pickup address. The sender is notified and pays you ${formatNaira(cashToCollectKobo(order))} in cash when they receive it.`}
                </Text>
              </View>
            </View>

            <Text style={styles.cancelReasonHeader}>WHY IS THE ORDER BEING RETURNED? (REQUIRED):</Text>
            {returnReasonsFor(order).map((reason) => {
              const isSelected = selectedReturnReason === reason.code;
              return (
                <Pressable
                  key={reason.code}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setSelectedReturnReason(reason.code);
                  }}
                  style={[styles.reasonItem, isSelected && styles.reasonItemSelected]}
                >
                  <View style={[styles.reasonRadio, isSelected && styles.reasonRadioSelected]}>
                    {isSelected ? <View style={styles.reasonRadioDot} /> : null}
                  </View>
                  <Text style={[styles.reasonText, isSelected && styles.reasonTextSelected]}>{reason.label}</Text>
                </Pressable>
              );
            })}

            <View style={styles.cancelNoteWrap}>
              <View style={styles.cancelNoteHeaderRow}>
                <Text style={styles.cancelNoteLabel}>
                  {selectedReturnReason === 'other' ? 'DETAILS (REQUIRED):' : 'ADDITIONAL NOTE (OPTIONAL):'}
                </Text>
              </View>
              <TextInput
                value={returnNote}
                onChangeText={setReturnNote}
                placeholder="e.g. No such house number on this street"
                placeholderTextColor="#94A3B8"
                style={styles.cancelNoteInput}
                multiline
                maxLength={300}
              />
            </View>

            <View style={styles.cancelActions}>
              <Button
                onPress={() => setReturnModalVisible(false)}
                variant="secondary"
                size="md"
                style={{ flex: 1 }}
                disabled={returnBusy}
              >
                Keep Delivering
              </Button>
              <Button
                onPress={handleConfirmReturn}
                loading={returnBusy}
                disabled={returnBusy}
                variant="danger"
                size="md"
                style={{ flex: 1 }}
              >
                Start Return
              </Button>
            </View>
          </View>
        </KeyboardAvoider>
      </Modal>

      {/* Confirmation Modal 3: Receiver Unreachable / No Show Support Ticket */}
      <Modal
        visible={receiverIssueModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setReceiverIssueModalVisible(false)}
      >
        <KeyboardAvoider style={styles.modalOverlay}>
          <View style={[styles.cancelSheet, { paddingBottom: 36 + insets.bottom }]}>
            <View style={styles.cancelHeader}>
              <View style={[styles.cancelIconWrap, { backgroundColor: '#FEF3C7' }]}>
                <Ionicons name="warning" size={22} color="#D97706" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.cancelTitle}>Receiver Unreachable at Drop-off</Text>
                <Text style={styles.cancelSub}>
                  At the drop-off point pin and receiver isn't answering? A Node Agent will step in to assist.
                </Text>
              </View>
            </View>

            {activeOrderTicket ? (
              <View style={styles.activeTicketNoticeBox}>
                <View style={styles.activeTicketNoticeRow}>
                  <Ionicons name="shield-checkmark" size={16} color="#059669" />
                  <Text style={styles.activeTicketNoticeTitle}>
                    Ticket #{activeOrderTicket.id.slice(0, 8)} in progress
                  </Text>
                </View>
                <Text style={styles.activeTicketNoticeSub}>
                  A support ticket is already active for this delivery. The Node Agent and Dispatch team are reviewing it.
                </Text>
              </View>
            ) : (
              <View style={styles.dropoffChecklistBox}>
                <Text style={styles.checklistTitle}>BEFORE REPORTING:</Text>
                <View style={styles.checkItem}>
                  <Ionicons name="checkmark-circle" size={15} color="#10B981" />
                  <Text style={styles.checkText}>Tried calling receiver at least twice</Text>
                </View>
                <View style={styles.checkItem}>
                  <Ionicons name="checkmark-circle" size={15} color="#10B981" />
                  <Text style={styles.checkText}>Waited at least 5 minutes at the drop-off point</Text>
                </View>
              </View>
            )}

            <View style={styles.cancelActions}>
              <Button
                onPress={() => setReceiverIssueModalVisible(false)}
                variant="secondary"
                size="md"
                style={{ flex: 1 }}
              >
                {activeOrderTicket ? 'Close' : 'Keep Waiting'}
              </Button>
              {activeOrderTicket ? (
                <Button
                  onPress={() => {
                    setReceiverIssueModalVisible(false);
                    router.push({ pathname: '/ticket-detail', params: { ticketId: activeOrderTicket.id } });
                  }}
                  variant="primary"
                  size="md"
                  style={{ flex: 1.4, backgroundColor: '#0284C7' }}
                  icon={<Ionicons name="chatbubbles" size={14} color="#FFF" />}
                >
                  View Ticket Chat
                </Button>
              ) : (
                <Button
                  onPress={handleCreateReceiverTicket}
                  loading={submittingIssueTicket}
                  disabled={submittingIssueTicket}
                  variant="primary"
                  size="md"
                  style={{ flex: 1.4, backgroundColor: '#D97706' }}
                  icon={<Ionicons name="send" size={14} color="#FFF" />}
                >
                  Alert Node Agent
                </Button>
              )}
            </View>
          </View>
        </KeyboardAvoider>
      </Modal>

      <ReportCustomerSheet
        visible={reportVisible}
        orderId={order?.id}
        onClose={() => setReportVisible(false)}
      />

      <CancelTripSheet
        visible={cancelTripVisible}
        order={order}
        coords={riderLocation}
        onClose={() => setCancelTripVisible(false)}
        onCancelled={handleTripCancelled}
      />

      {/* Delivery Verification OTP Modal */}
      <DeliveryOtpModal
        visible={deliveryOtpModalVisible}
        onClose={() => setDeliveryOtpModalVisible(false)}
        order={order}
        coords={riderLocation}
        onDeliveryVerified={handleCompleteDeliveryAction}
      />

      {/* Pickup Photo Verification Modal */}
      <PickupPhotoModal
        visible={pickupPhotoModalVisible}
        onClose={() => setPickupPhotoModalVisible(false)}
        order={order}
        currentPhotoUri={pickupPhotoUri}
        onPhotoCaptured={(uri) => {
          setPickupPhotoUri(uri);
          setPickupPhotoError('');
        }}
      />

      {/* Package Photo Full View Modal */}
      {order?.package_photo_url ? (
        <Modal
          visible={photoViewerVisible}
          transparent
          animationType="fade"
          onRequestClose={() => setPhotoViewerVisible(false)}
        >
          <Pressable style={styles.photoModalBackdrop} onPress={() => setPhotoViewerVisible(false)}>
            <View style={styles.photoModalCard}>
              <View style={styles.photoModalHeader}>
                <Text style={styles.photoModalTitle}>Package Photo</Text>
                <Pressable onPress={() => setPhotoViewerVisible(false)} style={{ padding: 4 }}>
                  <Ionicons name="close" size={20} color="#FFF" />
                </Pressable>
              </View>
              <Image source={{ uri: order.package_photo_url }} style={styles.photoModalImage} resizeMode="contain" />
            </View>
          </Pressable>
        </Modal>
      ) : null}
    </View>
  );
}

/**
 * An address shown on two lines, with Read more / Read less when it's longer.
 * A hidden full-length copy measures the text, so the toggle only appears
 * when something is actually cut off.
 */
function ExpandableAddress({ text, lines = 2 }) {
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  return (
    <View>
      <Text
        style={[styles.expandedRouteText, styles.addressMeasure]}
        onTextLayout={(e) => setOverflows(e.nativeEvent.lines.length > lines)}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {text}
      </Text>
      <Text style={styles.expandedRouteText} numberOfLines={expanded ? undefined : lines}>
        {text}
      </Text>
      {overflows ? (
        <Pressable
          onPress={() => setExpanded((v) => !v)}
          hitSlop={8}
          style={styles.readMoreBtn}
          accessibilityRole="button"
          accessibilityLabel={expanded ? 'Show less of the address' : 'Show the full address'}
        >
          <Text style={styles.readMoreText}>{expanded ? 'Read less' : 'Read more'}</Text>
          <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={12} color={'#0284C7'} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0B132B' },
  center: { justifyContent: 'center', alignItems: 'center', padding: spacing.xl },
  map: { ...StyleSheet.absoluteFillObject },

  /* Top Floating Controls */
  topControlsRow: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 20,
  },
  locationWarningBanner: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#F59E0B',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    zIndex: 25,
    ...elevation.md,
  },
  locationWarningText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    color: '#92400E',
    lineHeight: 16,
  },
  floatingRoundBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    ...elevation.sm,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  navMetricBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(15, 23, 42, 0.88)',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
    ...elevation.sm,
  },
  navMetricDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#10B981',
  },
  navMetricText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFF',
  },

  /* Bottom Active Order Card Container */
  bottomCardContainer: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    zIndex: 25,
    justifyContent: 'flex-end',
  },
  cardDetailsScroll: { flexGrow: 0, flexShrink: 1 },
  activeDeliveryCard: {
    flexShrink: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 6,
  },
  activeCardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  activeBadgeGroup: {
    flex: 1,
    gap: 4,
    marginRight: 8,
  },
  stagePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    alignSelf: 'flex-start',
  },
  stagePillOrange: { backgroundColor: '#FFF7ED', borderWidth: 1, borderColor: '#FFEDD5' },
  stagePillBlue: {
    backgroundColor: "#EFF6FF",
    borderColor: "#BFDBFE",
  },
  stagePillGreen: { backgroundColor: '#ECFDF5', borderWidth: 1, borderColor: '#D1FAE5' },
  pulseDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.green },
  stagePillText: { fontSize: 10, fontWeight: '800', color: colors.charcoal, letterSpacing: 0.3 },
  orderRefText: { fontSize: 13, fontWeight: '700', color: colors.muted },
  handoverBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#DBEAFE',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 10,
  },
  handoverText: { flex: 1, fontSize: 13, fontWeight: '700', color: '#1D4ED8' },
  earningBadge: {
    alignItems: 'flex-end',
    flexShrink: 0,
  },
  earningSub: { fontSize: 10, fontWeight: '700', color: '#94A3B8', textTransform: 'uppercase' },
  earningAmount: { fontSize: 18, fontWeight: '900', color: '#10B981' },
  activeCardHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },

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
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 6,
  },
  minimizedLeft: {
    flex: 1,
    marginRight: 10,
  },
  minimizedStagePill: {
    marginBottom: 2,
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

  paymentBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    marginVertical: 4,
  },
  payOnlineBadge: { backgroundColor: '#F0F9FF' },
  paymentText: { fontSize: 11, fontWeight: '700' },

  targetRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: '#F8FAFC',
    borderRadius: 14,
    padding: 10,
    marginVertical: 4,
    borderWidth: 1,
    borderColor: '#F1F5F9',
  },
  targetIconBox: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  targetIconGreen: { backgroundColor: '#10B981' },
  targetIconOrange: { backgroundColor: '#F97316' },
  targetLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  targetLabel: { fontSize: 10, fontWeight: '800', letterSpacing: 0.3 },
  ratingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  ratingBadgeText: { fontSize: 10, fontWeight: '700', color: '#B45309' },
  targetAddress: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.charcoal,
    marginTop: 2,
    lineHeight: 17,
  },
  targetSubNote: { fontSize: 11, color: colors.muted, marginTop: 2 },

  expandTogglePress: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 3,
  },
  expandToggleText: { fontSize: 11, fontWeight: '700', color: colors.green },

  expandedRouteBox: {
    backgroundColor: '#F1F5F9',
    borderRadius: 12,
    padding: 10,
    marginVertical: 4,
  },
  expandedRouteItem: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  expandedRouteLabel: { fontSize: 10, fontWeight: '700', color: colors.muted },
  expandedRouteText: { fontSize: 12, fontWeight: '600', color: colors.charcoal, marginTop: 1 },
  addressMeasure: { position: 'absolute', left: 0, right: 0, opacity: 0 },
  readMoreBtn: { flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'flex-start', marginTop: 2 },
  readMoreText: { fontSize: 11, fontWeight: '700', color: '#0284C7' },
  recipientRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    maxWidth: '100%',
    marginTop: 5,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
  },
  recipientText: { flexShrink: 1, fontSize: 12.5, fontWeight: '800', color: '#9A3412' },
  recipientPhone: { fontWeight: '700', color: '#C2410C' },
  expandedRouteDivider: { height: 1, backgroundColor: '#E2E8F0', marginVertical: 6 },

  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginVertical: 6,
    flexWrap: 'wrap',
  },
  packageBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  pkgFragile: { backgroundColor: '#FEF3C7', borderWidth: 1, borderColor: '#F59E0B' },
  packageBadgeText: { fontSize: 11, fontWeight: '700', color: colors.charcoal },
  packagePhotoPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EEF2FF',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#C7D2FE',
  },
  packagePhotoPillText: { fontSize: 10.5, fontWeight: '700', color: '#4338CA' },


  headerMinimizeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  expandedRouteSub: { fontSize: 11, color: colors.muted, marginTop: 1 },
  cardFooterRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
  footerIconBtn: {
    flex: 1,
    height: 52,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    borderWidth: 1,
  },
  footerBtnLabel: { fontSize: 10.5, fontWeight: '700' },
  footerCallBtn: { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' },
  footerChatBtn: { backgroundColor: '#F0F9FF', borderColor: '#BAE6FD' },
  footerChatBtnUnread: { backgroundColor: '#0284C7', borderColor: '#0284C7' },
  footerNavBtn: { backgroundColor: '#EFF6FF', borderColor: '#BFDBFE' },
  footerMoreBtn: { backgroundColor: '#F8FAFC', borderColor: '#E2E8F0' },
  footerBadge: {
    position: 'absolute',
    top: -5,
    right: -5,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: '#DC2626',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  footerBadgeText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' },
  footerStageBtn: { alignSelf: 'stretch', borderRadius: 14, minHeight: 50, marginTop: 8 },
  sheetActionsCol: { gap: 6 },
  offerBtnRow: { flexDirection: 'row', gap: 10 },
  assignedActionCol: { gap: 6 },
  primaryActionBtn: { borderRadius: 12 },
  cancelLinkPress: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 4,
  },
  cancelLinkText: { fontSize: 12, fontWeight: '700', color: '#EF4444' },
  issueLinkPress: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 5,
  },
  issueLinkText: { fontSize: 12, fontWeight: '700', color: '#D97706' },

  /* Celebration Screen */
  celebrateContainer: { justifyContent: 'center', alignItems: 'center', padding: spacing.xl },
  celebrateCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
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
  successTitle: { fontSize: 22, fontWeight: '800', color: colors.charcoal, marginBottom: 4 },
  successText: { fontSize: 13, color: colors.muted, textAlign: 'center', lineHeight: 18 },
  earningSummaryBox: {
    backgroundColor: '#ECFDF5',
    borderRadius: 16,
    padding: spacing.md,
    alignItems: 'center',
    marginVertical: spacing.md,
    width: '100%',
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  earningSummaryLabel: { fontSize: 10, fontWeight: '800', color: '#059669', letterSpacing: 0.5 },
  earningSummaryAmount: { fontSize: 26, fontWeight: '900', color: '#047857', marginVertical: 3 },
  earningSummarySub: { fontSize: 11, color: '#065F46', textAlign: 'center' },
  debtRemitNoticeBox: {
    backgroundColor: '#FEF3C7',
    padding: 12,
    borderRadius: 12,
    marginBottom: spacing.md,
    width: '100%',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  debtRemitNoticeTitle: { fontSize: 12, fontWeight: '800', color: '#B45309', textAlign: 'center' },
  debtRemitNoticeSub: { fontSize: 11, color: '#92400E', textAlign: 'center', marginTop: 2, lineHeight: 15 },
  celebrateActions: { width: '100%', gap: 8 },
  celebrateBtn: { borderRadius: 12 },

  /* Call Sheet Modal */
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  callSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: spacing.lg,
    paddingBottom: 36,
  },
  sheetHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#E2E8F0',
    alignSelf: 'center',
    marginBottom: 12,
  },
  callModalHeader: { marginBottom: 14 },
  callModalTitle: { fontSize: 18, fontWeight: '800', color: colors.charcoal },
  callModalSubtitle: { fontSize: 12, color: colors.muted, marginTop: 2 },
  callOptionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: 14,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 10,
  },
  callIconBox: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  callOptionBody: { flex: 1 },
  callOptionTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  callOptionTitle: { fontSize: 14, fontWeight: '800', color: colors.charcoal },
  freePill: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
  },
  freePillText: { fontSize: 9.5, fontWeight: '800', color: '#15803D' },
  cellularPill: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
  },
  cellularPillText: { fontSize: 9.5, fontWeight: '700', color: '#475569' },
  callOptionDesc: { fontSize: 11, color: colors.muted, marginTop: 2 },
  callCancelBtn: {
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F1F5F9',
    borderRadius: 12,
    marginTop: 4,
  },
  callCancelText: { fontSize: 14, fontWeight: '700', color: colors.charcoal },

  /* Confirm Dialogs */
  confirmCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: spacing.xl,
    alignItems: 'center',
    margin: spacing.lg,
  },
  confirmIconWrap: { marginBottom: 12 },
  confirmTitle: { fontSize: 18, fontWeight: '800', color: colors.charcoal, marginBottom: 4 },
  confirmText: { fontSize: 13, color: colors.muted, textAlign: 'center', lineHeight: 18, marginBottom: 16 },
  confirmBtnRow: { flexDirection: 'row', gap: 10, width: '100%' },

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
  payUnpaidBadge: { backgroundColor: '#FFFBEB' },
  cancelNoStrikeNote: { fontSize: 12, color: '#047857', fontWeight: '700', marginTop: 4 },
  returnNotice: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 12,
    padding: 12,
  },
  returnNoticeRejected: { backgroundColor: '#FEF2F2', borderColor: '#FECACA' },
  returnNoticeHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  returnNoticeTitle: { fontSize: 13, fontWeight: '800', color: '#0F172A' },
  returnNoticeBody: { fontSize: 12, color: '#475569', lineHeight: 17, marginTop: 4 },
  declineFreeNote: { fontSize: 12, color: colors.green, fontWeight: '600', marginTop: 4 },
  cancelReasonHeader: { fontSize: 10, fontWeight: '800', color: colors.muted, letterSpacing: 0.4, marginBottom: 8 },
  groupContainer: { marginBottom: 12 },
  groupHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6, marginTop: 4 },
  groupTitleText: { fontSize: 10.5, fontWeight: '800', color: '#64748B', letterSpacing: 0.5 },
  groupTitleSafety: { color: '#DC2626' },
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
  reasonItemPolicy: {
    backgroundColor: '#FFF1F2',
    borderColor: '#FECDD3',
  },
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
  reasonText: { fontSize: 12.5, fontWeight: '600', color: colors.charcoal, flex: 1 },
  reasonTextSelected: { color: '#991B1B', fontWeight: '700' },
  cancelReasonScroll: {
    maxHeight: 230,
    marginBottom: 8,
  },
  cancelNoteWrap: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginTop: 4,
  },
  cancelNoteHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  cancelNoteLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: '#64748B',
    letterSpacing: 0.4,
  },
  cancelNoteInput: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    fontSize: 12.5,
    color: colors.charcoal,
    minHeight: 50,
    textAlignVertical: 'top',
  },
  cancelActions: { flexDirection: 'row', gap: 10, marginTop: 14 },
  dropoffChecklistBox: {
    backgroundColor: '#FFFBEB',
    borderRadius: 12,
    padding: 12,
    marginVertical: 10,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  checklistTitle: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#92400E',
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  checkItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
  },
  checkText: {
    fontSize: 12,
    color: '#78350F',
    fontWeight: '500',
  },
  activeTicketNoticeBox: {
    backgroundColor: '#F0FDF4',
    borderRadius: 12,
    padding: 12,
    marginVertical: 10,
    borderWidth: 1,
    borderColor: '#BBF7D0',
  },
  activeTicketNoticeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  activeTicketNoticeTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#065F46',
  },
  activeTicketNoticeSub: {
    fontSize: 11.5,
    color: '#047857',
    lineHeight: 16,
  },

  /* Photo Modal */
  photoModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.92)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  photoModalCard: {
    width: '100%',
    maxHeight: '85%',
    backgroundColor: '#0F172A',
    borderRadius: 16,
    overflow: 'hidden',
  },
  photoModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#334155',
  },
  photoModalTitle: { color: '#FFF', fontSize: 15, fontWeight: '700' },
  photoModalImage: { width: '100%', height: 400, backgroundColor: '#020617' },

  /* Pickup Stage Photo Card */
  pickupPhotoCard: {
    backgroundColor: '#F8FAFC',
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    padding: 10,
    marginBottom: 10,
  },
  pickupPhotoCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
  },
  pickupPhotoCardTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: '#D97706',
    letterSpacing: 0.4,
  },
  pickupPhotoPreviewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#BBF7D0',
    padding: 8,
  },
  pickupPhotoThumb: {
    width: 48,
    height: 48,
    borderRadius: 8,
    backgroundColor: '#0F172A',
  },
  photoReadyBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  photoReadyText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#065F46',
  },
  photoHintText: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 1,
  },
  retakePhotoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  retakePhotoBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#334155',
  },
  snapPhotoPromptBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 8,
  },
  snapPhotoPromptBtnError: {
    borderColor: '#FCA5A5',
    backgroundColor: '#FEF2F2',
  },
  snapPhotoPromptLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  snapPhotoIconBox: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: '#ECFDF5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  snapPhotoPromptTitle: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#1E293B',
  },
  snapPhotoPromptSub: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 1,
  },

  btnPressed: { opacity: 0.7 },
});
