import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  Pressable,
  Animated,
  Alert,
  AppState,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, spacing, radius, typography, elevation } from '../lib/theme';
import { Button } from './Button';
import { formatKobo, formatNaira, getOrderMoney, isPaymentKnown } from '../lib/payments';
import { CashBreakdown } from './CashBreakdown';
import {
  pickupPlaceText,
  formatOrderRef,
  formatTripLine,
  rejectOrder,
  acceptOrder,
  fetchRiderJobsAndOffers,
  CUSTOMER_PICK_NO_PENALTY,
} from '../lib/orders';
import { setActiveOrder, setActiveJobs, removeJob, getState, MAX_RIDER_BATCH_JOBS } from '../lib/riderState';
import { session } from '../lib/session';
import { showBlockedIfDisciplined } from '../lib/disciplineNav';
import { formatLagosDateTime } from '../lib/discipline';
import {
  subscribeToAssignedOrders,
  startOrderAlertRinger,
  stopOrderAlertRinger,
  postOrderOfferNotification,
  dismissOrderOfferNotification,
} from '../lib/notifications';

// Matches the server: an offer nobody answers is withdrawn after 2 minutes
// (portal migration 0067 — cron runs every minute, so it can live ~2–3 min).
// A withdrawn offer is never re-offered to the same rider.
const OFFER_TIMEOUT_SECS = 120;
const POLL_MS = 5000;

// Module-level sets so an order is never re-alerted in this session
const acceptedOrderIds = new Set();
const declinedOrderIds = new Set();
// Offers that ran out their clock (or were swiped away) — don't ring again.
const lapsedOrderIds = new Set();
// When each offer was first seen, so its countdown survives being queued.
const offerFirstSeen = new Map();

// An address clamped to `lines`, with a "View more" link only when it really
// is cut off. The first pass renders unclamped to count the lines, because
// onTextLayout on a clamped Text doesn't report the hidden ones on every
// platform. Key it by order + text so a new offer measures afresh.
function ExpandableAddress({ text, lines = 1, style }) {
  const [lineCount, setLineCount] = useState(null);
  const [expanded, setExpanded] = useState(false);
  const isLong = lineCount != null && lineCount > lines;

  return (
    <View>
      <Text
        style={style}
        numberOfLines={lineCount == null || expanded ? undefined : lines}
        onTextLayout={lineCount == null ? (e) => setLineCount(e.nativeEvent.lines.length) : undefined}
      >
        {text}
      </Text>
      {isLong ? (
        <Pressable
          onPress={() => setExpanded((v) => !v)}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={expanded ? 'Show less of the address' : 'Show the full address'}
        >
          <Text style={styles.viewMoreLink}>{expanded ? 'View less' : 'View more'}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const formatCountdown = (secs) =>
  `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;

export function OrderAlertModal() {
  const [assignedOrder, setAssignedOrder] = useState(null);
  const [visible, setVisible] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(OFFER_TIMEOUT_SECS);
  const [queuedCount, setQueuedCount] = useState(0);

  const timerRef = useRef(null);
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const progressAnim = useRef(new Animated.Value(1)).current;
  const riderIdRef = useRef(null);
  const presentingIdRef = useRef(null); // offer currently on screen
  const presentingOrderRef = useRef(null);
  const queueRef = useRef([]); // further offers waiting their turn
  const acceptingRef = useRef(false);
  // Long-lived effects/timers call through here so they always see the
  // latest closures without re-subscribing.
  const api = useRef({});

  // Several offers can arrive at once (auto-offer, migration 0066): one popup
  // at a time, the rest queue behind it, each on its own clock.
  api.current.stopTimer = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  // An unanswered offer: never ring for it again. It stays claimable — the
  // server keeps listing it on the Jobs tab with `missed_offer` (portal 0089).
  api.current.markLapsed = (order) => {
    if (order?.id) lapsedOrderIds.add(order.id);
  };

  api.current.closeAndAdvance = () => {
    stopOrderAlertRinger();
    api.current.stopTimer();
    dismissOrderOfferNotification(presentingIdRef.current);
    presentingIdRef.current = null;
    presentingOrderRef.current = null;
    setVisible(false);
    setAssignedOrder(null);
    api.current.presentNext();
  };

  api.current.presentNext = () => {
    const next = queueRef.current.shift();
    setQueuedCount(queueRef.current.length);
    if (next) api.current.presentOffer(next);
  };

  api.current.presentOffer = (order) => {
    if (!offerFirstSeen.has(order.id)) offerFirstSeen.set(order.id, Date.now());
    const firstSeen = offerFirstSeen.get(order.id);
    const remainingAt = () =>
      Math.max(0, OFFER_TIMEOUT_SECS - Math.floor((Date.now() - firstSeen) / 1000));

    const remaining = remainingAt();
    if (remaining <= 0) {
      // Waited in the queue past its own deadline — the server has (or is
      // about to have) withdrawn it.
      api.current.markLapsed(order);
      api.current.presentNext();
      return;
    }

    presentingIdRef.current = order.id;
    presentingOrderRef.current = order;
    setAssignedOrder(order);
    setVisible(true);
    setSecondsLeft(remaining);
    startOrderAlertRinger().catch(() => {});
    if (AppState.currentState !== 'active') {
      const money = getOrderMoney(order);
      postOrderOfferNotification(
        order,
        `${order.ref || formatOrderRef(order.id)} · Earn ${formatNaira(money.earningKobo)}` +
          (money.isCash ? ` · Collect ${formatNaira(money.collectKobo)} cash` : '') +
          '. Open the app to accept.'
      );
    }

    progressAnim.setValue(remaining / OFFER_TIMEOUT_SECS);
    Animated.timing(progressAnim, {
      toValue: 0,
      duration: remaining * 1000,
      useNativeDriver: false,
    }).start();

    api.current.stopTimer();
    timerRef.current = setInterval(() => {
      const left = remainingAt();
      setSecondsLeft(left);
      if (left <= 0) {
        api.current.markLapsed(order);
        api.current.closeAndAdvance();
      }
    }, 1000);
  };

  // Entry point for a newly seen offer (realtime or poll).
  api.current.enqueueOffer = (order) => {
    if (!order?.id || order.accepted_by_rider_at) return;
    if (
      acceptedOrderIds.has(order.id) ||
      declinedOrderIds.has(order.id) ||
      lapsedOrderIds.has(order.id)
    ) {
      return;
    }
    // A rider can carry up to MAX_RIDER_BATCH_JOBS at once (0062) and the
    // matcher offers compatible jobs to riders already holding one — so only
    // a job we already hold, or a full batch, suppresses the popup.
    const held = getState().activeJobs;
    if (held.some((j) => j.id === order.id)) {
      acceptedOrderIds.add(order.id);
      return;
    }
    if (held.length >= MAX_RIDER_BATCH_JOBS) return;

    if (presentingIdRef.current === order.id) return;
    if (queueRef.current.some((o) => o.id === order.id)) return;

    // The server's 2-minute clock starts when the offer is made, not when its
    // popup reaches the front of the queue, so start ours on arrival too. A
    // queued offer then shows the time it really has left.
    if (!offerFirstSeen.has(order.id)) offerFirstSeen.set(order.id, Date.now());

    if (presentingIdRef.current) {
      queueRef.current.push(order);
      setQueuedCount(queueRef.current.length);
    } else {
      api.current.presentOffer(order);
    }
  };

  // Reconcile with the server's list of pending offers: drop any offer it has
  // withdrawn (expired, or released because it no longer fits the batch —
  // 0066/0067) and pick up new ones.
  api.current.syncOffers = (serverOffers) => {
    const liveIds = new Set(serverOffers.map((o) => o.id));

    if (queueRef.current.some((o) => !liveIds.has(o.id))) {
      queueRef.current.filter((o) => !liveIds.has(o.id)).forEach(api.current.markLapsed);
      queueRef.current = queueRef.current.filter((o) => liveIds.has(o.id));
      setQueuedCount(queueRef.current.length);
    }

    const presenting = presentingIdRef.current;
    if (presenting && !liveIds.has(presenting) && !acceptingRef.current) {
      api.current.markLapsed(presentingOrderRef.current);
      api.current.closeAndAdvance();
    }

    serverOffers.forEach((o) => api.current.enqueueOffer(o));
  };

  const dismissModal = useCallback(() => {
    // Back-button / swipe away: don't ring for this offer again. It stays
    // claimable from the Jobs tab until the server withdraws it.
    api.current.markLapsed(presentingOrderRef.current);
    api.current.closeAndAdvance();
  }, []);

  useEffect(() => {
    if (!visible) return;
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1.15,
          duration: 400,
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1.0,
          duration: 400,
          useNativeDriver: true,
        }),
      ])
    );
    pulse.start();
    return () => pulse.stop();
  }, [visible, pulseAnim]);

  useEffect(() => {
    let unsubscribe = null;
    let pollInterval = null;
    let isMounted = true;

    const poll = async () => {
      if (!isMounted) return;
      // This modal mounts with the root layout, before sign-in — so the rider
      // id is re-read every tick rather than once at mount, or a rider who
      // signs in would get no offer alerts until the app is restarted.
      const sess = await session.get();
      const riderId = sess?.riderId || null;
      if (!isMounted) return;
      if (riderId !== riderIdRef.current) {
        riderIdRef.current = riderId;
        if (unsubscribe) unsubscribe();
        // Realtime on `orders` (portal 0069) is a HINT, not the data: its
        // payload is missing the joined fields rider_available_orders()
        // returns (e.g. estimated_rider_earning_kobo, customer details), so
        // presenting from it could show the wrong earning. Just poll now.
        // It can't tell us an offer was withdrawn either (filters match the
        // NEW row) — the 5 s poll stays for that.
        unsubscribe = riderId
          ? subscribeToAssignedOrders(riderId, () => {
              if (isMounted) poll();
            })
          : null;
        // Signed out with an offer on screen: it isn't this session's to answer.
        if (!riderId) api.current.syncOffers([]);
      }
      if (!riderId) return;
      const res = await fetchRiderJobsAndOffers(riderId);
      if (!isMounted || !res) return; // offline: keep what we have
      if (riderIdRef.current !== riderId) return; // signed out / switched mid-request

      setActiveJobs(res.jobs);
      res.jobs.forEach((j) => acceptedOrderIds.add(j.id));
      // Batch full → nothing can be offered/accepted; anything queued is moot.
      api.current.syncOffers(res.jobs.length >= MAX_RIDER_BATCH_JOBS ? [] : res.offers);
    };

    poll().catch(() => {});
    pollInterval = setInterval(() => poll().catch(() => {}), POLL_MS);

    return () => {
      isMounted = false;
      if (unsubscribe) unsubscribe();
      if (pollInterval) clearInterval(pollInterval);
      api.current.stopTimer();
      stopOrderAlertRinger();
    };
  }, []);

  if (!assignedOrder || !visible) return null;

  const orderRef = assignedOrder.ref || formatOrderRef(assignedOrder.id);
  const { isCash, earningKobo: earning } = getOrderMoney(assignedOrder);
  const pickup =
    pickupPlaceText(assignedOrder) || assignedOrder.pickup_node_name || assignedOrder.node_name || 'Service Node';
  const recipientName =
    assignedOrder.receiver_name ||
    assignedOrder.recipient_name ||
    'Recipient';
  const dropoff = assignedOrder.dropoff_label || 'Destination';
  const tripLine = formatTripLine(assignedOrder);
  const pkgType = (assignedOrder.package_type || 'dry').toLowerCase();
  const isWet = pkgType === 'wet';
  const isFragile = pkgType === 'fragile';
  const deliveryOption = (assignedOrder.delivery_option || 'INSTANT').toUpperCase();
  const isScheduled = deliveryOption === 'SCHEDULED';
  const isInstant = deliveryOption === 'INSTANT';
  const isSameDay = deliveryOption === 'SAME_DAY';
  const isStandard = deliveryOption === 'STANDARD';

  const bonusPct = Number(assignedOrder.zone_commission_discount_pct) || 0;
  // Portal 0081/0082: extra the customer added (already in `earning`), and
  // whether the customer picked this rider — declining that costs nothing.
  const extraKobo = Number(assignedOrder.price_boost_kobo) || 0;
  const isCustomerPick = assignedOrder.matching_mode === 'manual';

  const customerRating =
    assignedOrder.customer_rating != null
      ? Number(assignedOrder.customer_rating).toFixed(1)
      : '5.0';

  const handleAcceptOrder = async () => {
    if (accepting || !assignedOrder?.id) return;
    const acceptedId = assignedOrder.id;
    acceptedOrderIds.add(acceptedId); // Immediately mark accepted to prevent repeats
    acceptingRef.current = true;
    setAccepting(true);
    stopOrderAlertRinger();

    try {
      const updated = await acceptOrder(acceptedId);
      const fullOrder = {
        ...assignedOrder,
        ...(updated || {}),
        status: 'assigned',
        accepted_by_rider_at: updated?.accepted_by_rider_at || new Date().toISOString(),
      };

      setActiveOrder(fullOrder);
      offerFirstSeen.delete(acceptedId);
      api.current.closeAndAdvance();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      router.push({ pathname: '/active-job', params: { orderId: fullOrder.id } });
    } catch (err) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      api.current.closeAndAdvance();
      // A sanction that started while the offer was on screen (0088) opens the
      // discipline screen; otherwise BATCH_FULL / BATCH_INCOMPATIBLE (0062) or
      // TAKEN (offer lapsed, 0067).
      if (!showBlockedIfDisciplined(err)) {
        Alert.alert('Could not accept order', err?.message || 'This job is no longer available.');
      }
    } finally {
      acceptingRef.current = false;
      setAccepting(false);
    }
  };

  const handleDeclineOrder = async () => {
    if (declining || !assignedOrder?.id) return;
    const declinedId = assignedOrder.id;
    declinedOrderIds.add(declinedId); // Immediately mark declined to prevent repeats
    setDeclining(true);
    stopOrderAlertRinger();

    try {
      await rejectOrder(declinedId, isCustomerPick ? CUSTOMER_PICK_NO_PENALTY : undefined);
      removeJob(declinedId); // an offer isn't held, but never clear the rest of the batch
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    } catch (_) {
    } finally {
      setDeclining(false);
      offerFirstSeen.delete(declinedId);
      api.current.closeAndAdvance();
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={dismissModal}>
      <View style={styles.overlay}>
        <View style={styles.card}>
          {/* Top Progress Bar for Offer Timeout */}
          <View style={styles.progressBarBg}>
            <Animated.View
              style={[
                styles.progressBarFill,
                {
                  width: progressAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: ['0%', '100%'],
                  }),
                },
              ]}
            />
          </View>

          {/* Header Banner */}
          <View style={styles.topRow}>
            <Animated.View style={[styles.bellWrap, { transform: [{ scale: pulseAnim }] }]}>
              <Ionicons name="notifications" size={26} color={colors.white} />
            </Animated.View>
            <View style={styles.topInfo}>
              <View style={styles.kickerRow}>
                <Text style={styles.kicker}>NEW DELIVERY OFFER</Text>
                <View style={styles.countdownBadge}>
                  <Text style={styles.countdownText}>{formatCountdown(secondsLeft)}</Text>
                </View>
              </View>
              <Text style={styles.orderRef}>
                {orderRef}
                {queuedCount > 0 ? `  ·  +${queuedCount} more offer${queuedCount === 1 ? '' : 's'}` : ''}
              </Text>
            </View>
            <View style={styles.earningBadge}>
              <Text style={styles.earningLabel}>YOUR EARNING</Text>
              <Text style={styles.earningAmount}>{formatKobo(earning)}</Text>
            </View>
          </View>

          {/* Delivery Option & Surge Zone Bonus Row */}
          <View style={styles.optionRow}>
            <View
              style={[
                styles.optionPill,
                isInstant
                  ? styles.optInstant
                  : isScheduled
                  ? styles.optScheduled
                  : isSameDay
                  ? styles.optSameDay
                  : styles.optStandard,
              ]}
            >
              <Ionicons
                name={
                  isInstant
                    ? 'flash'
                    : isScheduled
                    ? 'time'
                    : isSameDay
                    ? 'cube'
                    : 'calendar'
                }
                size={12}
                color={
                  isInstant
                    ? '#B45309'
                    : isScheduled
                    ? '#6D28D9'
                    : isSameDay
                    ? '#1D4ED8'
                    : '#475569'
                }
              />
              <Text
                style={[
                  styles.optionPillText,
                  isInstant
                    ? styles.optInstantText
                    : isScheduled
                    ? styles.optScheduledText
                    : isSameDay
                    ? styles.optSameDayText
                    : styles.optStandardText,
                ]}
              >
                {isInstant
                  ? 'INSTANT DELIVERY'
                  : isScheduled
                  ? 'SCHEDULED DELIVERY'
                  : isSameDay
                  ? 'SAME-DAY DELIVERY'
                  : 'STANDARD DELIVERY'}
              </Text>
            </View>

            {bonusPct > 0 ? (
              <View style={styles.surgeBonusBadge}>
                <Text style={styles.surgeBonusText}>🔥 +{bonusPct}% Zone Bonus</Text>
              </View>
            ) : null}

            {extraKobo > 0 ? (
              <View style={styles.extraBadge}>
                <Ionicons name="gift" size={12} color="#15803D" />
                <Text style={styles.extraBadgeText}>+{formatNaira(extraKobo)} extra from customer</Text>
              </View>
            ) : null}

            {isCustomerPick ? (
              <View style={styles.chosenBadge}>
                <Ionicons name="heart" size={12} color="#1D4ED8" />
                <Text style={styles.chosenBadgeText}>The customer chose you</Text>
              </View>
            ) : null}
          </View>

          {isScheduled && assignedOrder.rbt_latest_arrival_at ? (
            <View style={styles.deadlineNotice}>
              <Ionicons name="alarm-outline" size={14} color="#7C3AED" />
              <Text style={styles.deadlineNoticeText}>
                Promised Arrival: Deliver by {formatLagosDateTime(assignedOrder.rbt_latest_arrival_at)} (Lagos Time)
              </Text>
            </View>
          ) : null}

          {/* Package Type Tag */}
          <View
            style={[
              styles.packageTag,
              isFragile
                ? styles.packageTagFragile
                : isWet
                ? styles.packageTagWet
                : styles.packageTagDry,
            ]}
          >
            <Ionicons
              name={isFragile ? 'shield' : isWet ? 'water' : 'cube'}
              size={14}
              color={isFragile ? '#B45309' : isWet ? colors.blue : colors.charcoal}
            />
            <Text style={[styles.packageTagText, isFragile && styles.packageTagTextFragile]}>
              {isFragile
                ? 'FRAGILE GOODS (HANDLE WITH CARE)'
                : isWet
                ? 'WET GOODS'
                : 'DRY GOODS'}
              {assignedOrder.package_weight_kg ? ' • ' + assignedOrder.package_weight_kg + 'kg' : ''}
            </Text>
          </View>

          {/* Payment: COD shows the full amount to collect and how it splits */}
          {isCash ? (
            <CashBreakdown order={assignedOrder} style={{ marginBottom: spacing.xs }} />
          ) : isPaymentKnown(assignedOrder) ? (
            <View style={[styles.paymentMethodRow, styles.paymentMethodOnline]}>
              <Ionicons name="card-outline" size={14} color="#0369A1" />
              <Text style={[styles.paymentMethodText, { color: '#0369A1' }]}>
                Card Payment • No Cash Collection
              </Text>
            </View>
          ) : (
            <View style={[styles.paymentMethodRow, styles.paymentMethodUnknown]}>
              <Ionicons name="help-circle-outline" size={14} color="#475569" />
              <Text style={[styles.paymentMethodText, { color: '#475569' }]}>
                Cash or card: shown on the job once accepted
              </Text>
            </View>
          )}

          {/* Customer / Merchant In Service Node with Rating & Address */}
          <View style={styles.customerBox}>
            <View style={styles.customerIconWrap}>
              <Ionicons name="person-circle" size={26} color={colors.green} />
            </View>
            <View style={styles.customerCopy}>
              <View style={styles.customerHeaderLine}>
                <Text style={styles.customerLabel}>MERCHANT / SENDER</Text>
                <View style={styles.ratingBadge}>
                  <Ionicons name="star" size={11} color="#F59E0B" />
                  <Text style={styles.ratingBadgeText}>{customerRating}</Text>
                </View>
              </View>
              <Text style={styles.customerName} numberOfLines={1}>
                {assignedOrder.sender_display_name ||
                  assignedOrder.sender_display_phone ||
                  'Sender details not provided'}
              </Text>
              {assignedOrder.sender_display_name && assignedOrder.sender_display_phone ? (
                <Text style={styles.customerNote} numberOfLines={1}>
                  📞 {assignedOrder.sender_display_phone}
                </Text>
              ) : null}
              <ExpandableAddress
                key={`sender-${assignedOrder.id}`}
                style={styles.customerNote}
                lines={2}
                text={`📍 ${assignedOrder.pickup_label || assignedOrder.customer_address || 'Inside the service node'}`}
              />
            </View>
          </View>

          {/* Trip distance and drive time, pickup → dropoff */}
          {tripLine ? (
            <View style={styles.tripRow}>
              <Ionicons name="navigate-outline" size={14} color={colors.charcoal} />
              <Text style={styles.tripText}>{tripLine}</Text>
            </View>
          ) : null}

          {/* Route details */}
          <View style={styles.routeBox}>
            <View style={styles.routeItem}>
              <View style={[styles.routeIconDot, { backgroundColor: colors.green }]}>
                <Ionicons name="business" size={13} color={colors.white} />
              </View>
              <View style={styles.routeCopy}>
                <Text style={styles.routeLabel}>PICKUP LOCATION</Text>
                <ExpandableAddress key={`pickup-${assignedOrder.id}`} style={styles.routeAddress} text={pickup} />
              </View>
            </View>
            <View style={styles.routeConnectorLine} />
            <View style={styles.routeItem}>
              <View style={[styles.routeIconDot, { backgroundColor: colors.orange }]}>
                <Ionicons name="flag" size={13} color={colors.white} />
              </View>
              <View style={styles.routeCopy}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <Text style={styles.routeLabel}>DELIVERY DROPOFF</Text>
                    {assignedOrder.dropoff_zone ? (
                      <View style={styles.dropoffZonePill}>
                        <Ionicons name="location-sharp" size={10} color="#C2410C" />
                        <Text style={styles.dropoffZonePillText}>{assignedOrder.dropoff_zone}</Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={styles.routeRecipientName} numberOfLines={1}>
                    👤 To: <Text style={{ fontWeight: '800', color: colors.charcoal }}>{recipientName}</Text>
                  </Text>
                  <ExpandableAddress
                    key={`dropoff-${assignedOrder.id}`}
                    style={styles.routeAddress}
                    text={`📍 ${dropoff}`}
                  />
              </View>
            </View>
          </View>

          {/* Uber/Bolt Action CTAs */}
          <View style={styles.actions}>
            <Button
              onPress={handleAcceptOrder}
              loading={accepting}
              disabled={accepting || declining}
              variant="primary"
              size="lg"
              block
              style={styles.acceptBtn}
            >
              Accept Delivery
            </Button>
            <Button
              onPress={handleDeclineOrder}
              loading={declining}
              disabled={accepting || declining}
              variant="danger"
              size="md"
              block
              style={styles.declineBtn}
            >
              Decline Offer
            </Button>
            {isCustomerPick ? (
              <Text style={styles.noPenaltyText}>No penalty if you decline</Text>
            ) : null}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    justifyContent: 'flex-end',
    padding: spacing.md,
    paddingBottom: spacing.xl,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 24,
    padding: spacing.lg,
    overflow: 'hidden',
    ...elevation.lg,
  },
  progressBarBg: {
    height: 4,
    backgroundColor: '#E2E8F0',
    borderRadius: 2,
    marginBottom: spacing.md,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: colors.orange,
    borderRadius: 2,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.md,
  },
  bellWrap: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.orange,
    alignItems: 'center',
    justifyContent: 'center',
    ...elevation.sm,
  },
  topInfo: {
    flex: 1,
  },
  kickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  kicker: {
    ...typography.label,
    color: colors.orange,
    fontWeight: '800',
    letterSpacing: 0.8,
    fontSize: 11,
  },
  countdownBadge: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
  },
  countdownText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#B45309',
  },
  orderRef: {
    ...typography.titleSm,
    color: colors.charcoal,
    marginTop: 2,
  },
  earningBadge: {
    alignItems: 'flex-end',
    backgroundColor: colors.softGreen,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.md,
  },
  earningLabel: {
    ...typography.label,
    fontSize: 9,
    color: colors.green,
    fontWeight: '700',
  },
  earningAmount: {
    ...typography.bodyStrong,
    color: colors.green,
    fontSize: 17,
    fontWeight: '800',
  },
  optionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
  },
  optionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  optInstant: { backgroundColor: '#FEF3C7' },
  optInstantText: { fontSize: 10, fontWeight: '800', color: '#92400E' },
  optScheduled: { backgroundColor: '#EDE9FE' },
  optScheduledText: { fontSize: 10, fontWeight: '800', color: '#6D28D9' },
  optSameDay: { backgroundColor: '#EFF6FF' },
  optSameDayText: { fontSize: 10, fontWeight: '800', color: '#1D4ED8' },
  optStandard: { backgroundColor: '#F1F5F9' },
  optStandardText: { fontSize: 10, fontWeight: '800', color: '#475569' },
  optionPillText: { fontSize: 10, fontWeight: '800' },
  surgeBonusBadge: {
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FFEDD5',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
  },
  surgeBonusText: { fontSize: 10, fontWeight: '800', color: '#EA580C' },
  deadlineNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F5F3FF',
    borderWidth: 1,
    borderColor: '#DDD6FE',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    marginBottom: 8,
  },
  deadlineNoticeText: { fontSize: 11, fontWeight: '700', color: '#6D28D9' },
  dropoffZonePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: '#FFEDD5',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  dropoffZonePillText: { fontSize: 9.5, fontWeight: '800', color: '#C2410C' },
  packageTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    backgroundColor: colors.surfaceAlt,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    marginBottom: spacing.md,
  },
  packageTagFragile: {
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#F59E0B',
  },
  packageTagWet: {
    backgroundColor: colors.softBlue,
  },
  packageTagDry: {
    backgroundColor: colors.surfaceAlt,
  },
  packageTagText: {
    ...typography.caption,
    fontWeight: '700',
    color: colors.charcoal,
    fontSize: 11,
  },
  paymentMethodRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radius.md,
    marginBottom: spacing.xs,
  },
  paymentMethodOnline: {
    backgroundColor: '#F0F9FF',
    borderWidth: 1,
    borderColor: '#BAE6FD',
  },
  paymentMethodUnknown: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  paymentMethodText: {
    fontSize: 11.5,
    fontWeight: '800',
  },
  customerBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#DCFCE7',
    borderRadius: radius.md,
    padding: spacing.sm,
    marginBottom: spacing.sm,
  },
  customerIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  customerCopy: {
    flex: 1,
  },
  customerHeaderLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  ratingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 6,
  },
  ratingBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#B45309',
  },
  customerLabel: {
    fontSize: 9,
    fontWeight: '800',
    color: colors.green,
    letterSpacing: 0.5,
  },
  customerName: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.charcoal,
    marginTop: 1,
  },
  customerNote: {
    fontSize: 11,
    fontWeight: '500',
    color: colors.muted,
    marginTop: 2,
  },
  tripRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: spacing.sm,
  },
  tripText: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.charcoal,
  },
  routeBox: {
    backgroundColor: colors.surfaceAlt,
    borderRadius: radius.lg,
    padding: spacing.md,
    marginBottom: spacing.lg,
  },
  routeItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  routeIconDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  routeCopy: {
    flex: 1,
  },
  routeLabel: {
    ...typography.label,
    fontSize: 9,
    color: colors.muted,
  },
  routeRecipientName: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#0F172A',
    marginTop: 2,
  },
  routeAddress: {
    ...typography.body,
    fontSize: 13,
    color: colors.charcoal,
    fontWeight: '600',
    marginTop: 1,
  },
  viewMoreLink: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.green,
    marginTop: 2,
  },
  routeConnectorLine: {
    width: 2,
    height: 16,
    backgroundColor: colors.border,
    marginLeft: 11,
    marginVertical: 2,
  },
  actions: {
    gap: spacing.sm,
  },
  acceptBtn: {
    height: 52,
    borderRadius: 14,
  },
  extraBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#DCFCE7',
    borderWidth: 1,
    borderColor: '#86EFAC',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  extraBadgeText: { color: '#15803D', fontSize: 11, fontWeight: '800' },
  chosenBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#DBEAFE',
    borderWidth: 1,
    borderColor: '#93C5FD',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  chosenBadgeText: { color: '#1D4ED8', fontSize: 11, fontWeight: '800' },
  noPenaltyText: {
    color: '#64748B',
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
    marginTop: 6,
  },
  declineBtn: {
    height: 44,
    borderRadius: 12,
  },
});
