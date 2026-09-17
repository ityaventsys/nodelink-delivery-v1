import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  Pressable,
  Animated,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, spacing, radius, typography, elevation } from '../lib/theme';
import { Button } from './Button';
import { formatKobo, formatNaira } from '../lib/payments';
import { formatOrderRef, rejectOrder, acceptOrder, normalizeOrder, fetchActiveOrderForRider } from '../lib/orders';
import { setActiveOrder, getState } from '../lib/riderState';
import { session } from '../lib/session';
import { supabase } from '../lib/supabaseClient';
import {
  subscribeToAssignedOrders,
  startOrderAlertRinger,
  stopOrderAlertRinger,
} from '../lib/notifications';

const OFFER_TIMEOUT_SECS = 45;

// Module-level deduplication sets to permanently ignore already handled orders in this session
const acceptedOrderIds = new Set();
const declinedOrderIds = new Set();

export function OrderAlertModal() {
  const [assignedOrder, setAssignedOrder] = useState(null);
  const [visible, setVisible] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(OFFER_TIMEOUT_SECS);

  const timerRef = useRef(null);
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const progressAnim = useRef(new Animated.Value(1)).current;
  const riderIdRef = useRef(null);
  const isPresentingRef = useRef(false);

  const dismissModal = useCallback(() => {
    stopOrderAlertRinger();
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    isPresentingRef.current = false;
    setVisible(false);
    setAssignedOrder(null);
  }, []);

  const triggerOrderOffer = useCallback((order) => {
    if (!order?.id) return;
    if (isPresentingRef.current && assignedOrder?.id === order.id) return;

    // 1. Never re-alert for orders already accepted or declined
    if (acceptedOrderIds.has(order.id) || declinedOrderIds.has(order.id)) {
      return;
    }

    // 2. Check rider's current active delivery state
    const currentState = getState();
    if (currentState.activeOrder) {
      if (currentState.activeOrder.id === order.id) {
        acceptedOrderIds.add(order.id);
      }
      // Never interrupt a rider on an active delivery with offer popups
      return;
    }

    if (order.confirmed_by_rider_at) {
      acceptedOrderIds.add(order.id);
      return;
    }

    isPresentingRef.current = true;
    setAssignedOrder(order);
    setVisible(true);
    setSecondsLeft(OFFER_TIMEOUT_SECS);

    startOrderAlertRinger().catch(() => {});

    progressAnim.setValue(1);
    Animated.timing(progressAnim, {
      toValue: 0,
      duration: OFFER_TIMEOUT_SECS * 1000,
      useNativeDriver: false,
    }).start();

    if (timerRef.current) clearInterval(timerRef.current);
    const startTime = Date.now();
    timerRef.current = setInterval(() => {
      const elapsed = Math.floor((Date.now() - startTime) / 1000);
      const remaining = Math.max(0, OFFER_TIMEOUT_SECS - elapsed);
      setSecondsLeft(remaining);

      if (remaining <= 0) {
        clearInterval(timerRef.current);
        timerRef.current = null;
        dismissModal();
      }
    }, 1000);
  }, [assignedOrder?.id, dismissModal, progressAnim]);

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

    const syncRiderAndListen = async () => {
      try {
        const sess = await session.get();
        const riderId = sess?.riderId;
        if (!riderId || !isMounted) return;
        riderIdRef.current = riderId;

        // 1. Check if rider is already executing an active delivery
        const active = await fetchActiveOrderForRider(riderId);
        if (active && ['assigned', 'picked_up', 'in_transit'].includes(active.status)) {
          setActiveOrder(active);
          acceptedOrderIds.add(active.id);
          stopOrderAlertRinger();
          dismissModal();
        }

        if (!unsubscribe) {
          unsubscribe = subscribeToAssignedOrders(riderId, (order) => {
            if (!isMounted || !order?.id) return;
            const current = getState();
            if (current.activeOrder) {
              acceptedOrderIds.add(order.id);
              return;
            }
            if (
              !acceptedOrderIds.has(order.id) &&
              !declinedOrderIds.has(order.id) &&
              !order.confirmed_by_rider_at
            ) {
              triggerOrderOffer(order);
            }
          });
        }

        const checkForOffer = async () => {
          if (!isMounted || isPresentingRef.current) return;
          const currentState = getState();
          // Skip polling if rider is already executing an active delivery in memory
          if (currentState.activeOrder && ['assigned', 'picked_up', 'in_transit'].includes(currentState.activeOrder.status)) {
            acceptedOrderIds.add(currentState.activeOrder.id);
            return;
          }

          // Verify with server before treating any order as a new offer
          const currentActive = await fetchActiveOrderForRider(riderId);
          if (currentActive && ['assigned', 'picked_up', 'in_transit'].includes(currentActive.status)) {
            setActiveOrder(currentActive);
            acceptedOrderIds.add(currentActive.id);
            return;
          }

          try {
            const { data, error } = await supabase
              .from('orders')
              .select('*')
              .eq('assigned_rider_id', riderId)
              .eq('status', 'assigned')
              .order('created_at', { ascending: false })
              .limit(1)
              .maybeSingle();

            if (!error && data && isMounted) {
              const norm = normalizeOrder(data);
              if (
                norm?.id &&
                !acceptedOrderIds.has(norm.id) &&
                !declinedOrderIds.has(norm.id) &&
                !norm.confirmed_by_rider_at
              ) {
                triggerOrderOffer(norm);
              }
            }
          } catch (_) {}
        };

        checkForOffer();

        if (!pollInterval) {
          pollInterval = setInterval(checkForOffer, 5000);
        }
      } catch (_) {}
    };

    syncRiderAndListen();

    return () => {
      isMounted = false;
      if (unsubscribe) unsubscribe();
      if (pollInterval) clearInterval(pollInterval);
      stopOrderAlertRinger();
    };
  }, [triggerOrderOffer]);

  if (!assignedOrder || !visible) return null;

  const orderRef = assignedOrder.ref || formatOrderRef(assignedOrder.id);
  const earning =
    assignedOrder.rider_earning_kobo ||
    (assignedOrder.price_kobo ? Math.round(assignedOrder.price_kobo * 0.8) : 0);
  const pickup = assignedOrder.pickup_node_name || assignedOrder.node_name || assignedOrder.pickup_label || 'Service Node';
  const recipientName =
    assignedOrder.receiver_name ||
    assignedOrder.recipient_name ||
    'Recipient';
  const dropoff = assignedOrder.dropoff_label || 'Destination';
  const pkgType = (assignedOrder.package_type || 'dry').toLowerCase();
  const isWet = pkgType === 'wet';
  const isFragile = pkgType === 'fragile';
  const isCash =
    assignedOrder.payment_method === 'cash' ||
    assignedOrder.payment_mode === 'cash' ||
    assignedOrder.payment_mode === 'cod' ||
    assignedOrder.payment_mode === 'pod';
  const deliveryOption = (assignedOrder.delivery_option || 'INSTANT').toUpperCase();
  const isScheduled = deliveryOption === 'SCHEDULED';
  const isInstant = deliveryOption === 'INSTANT';
  const isSameDay = deliveryOption === 'SAME_DAY';
  const isStandard = deliveryOption === 'STANDARD';

  const bonusPct = Number(assignedOrder.zone_commission_discount_pct) || 0;

  const customerRating =
    assignedOrder.customer_rating != null
      ? Number(assignedOrder.customer_rating).toFixed(1)
      : '5.0';

  const handleAcceptOrder = async () => {
    if (accepting || !assignedOrder?.id) return;
    const acceptedId = assignedOrder.id;
    acceptedOrderIds.add(acceptedId); // Immediately mark accepted to prevent repeats
    setAccepting(true);
    stopOrderAlertRinger();

    try {
      const updated = await acceptOrder(acceptedId);
      const fullOrder = {
        ...assignedOrder,
        ...(updated || {}),
        status: 'assigned',
        confirmed_by_rider_at: updated?.confirmed_by_rider_at || new Date().toISOString(),
      };

      setActiveOrder(fullOrder);
      dismissModal();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      router.push({ pathname: '/active-job', params: { orderId: fullOrder.id } });
    } catch (err) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      dismissModal();
    } finally {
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
      await rejectOrder(declinedId);
      setActiveOrder(null);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    } catch (_) {
    } finally {
      setDeclining(false);
      dismissModal();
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
                  <Text style={styles.countdownText}>{secondsLeft}s</Text>
                </View>
              </View>
              <Text style={styles.orderRef}>{orderRef}</Text>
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
          </View>

          {isScheduled && assignedOrder.rbt_latest_arrival_at ? (
            <View style={styles.deadlineNotice}>
              <Ionicons name="alarm-outline" size={14} color="#7C3AED" />
              <Text style={styles.deadlineNoticeText}>
                Promised Arrival: Deliver by {formatDeadlineTime(assignedOrder.rbt_latest_arrival_at)} (Lagos Time)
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

          {/* Payment Method Badge: COD vs Online Paid */}
          <View style={[styles.paymentMethodRow, isCash ? styles.paymentMethodCod : styles.paymentMethodOnline]}>
            <Ionicons
              name={isCash ? 'cash-outline' : 'card-outline'}
              size={14}
              color={isCash ? '#B45309' : '#0369A1'}
            />
            <Text style={[styles.paymentMethodText, isCash ? { color: '#92400E' } : { color: '#0369A1' }]}>
              {isCash
                ? `COD (Cash on Delivery) • Collect ${formatNaira(assignedOrder.price_kobo)}`
                : 'Prepaid Online • No Cash Collection'}
            </Text>
          </View>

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
              <Text style={styles.customerName}>
                {assignedOrder.customer_name || assignedOrder.sender_name || 'Service Node Merchant'}
              </Text>
              <Text style={styles.customerNote} numberOfLines={1}>
                📍 {assignedOrder.customer_address || assignedOrder.pickup_instructions || 'Inside Service Node • Locate stall/shop'}
              </Text>
            </View>
          </View>

          {/* Route details */}
          <View style={styles.routeBox}>
            <View style={styles.routeItem}>
              <View style={[styles.routeIconDot, { backgroundColor: colors.green }]}>
                <Ionicons name="business" size={13} color={colors.white} />
              </View>
              <View style={styles.routeCopy}>
                <Text style={styles.routeLabel}>PICKUP LOCATION</Text>
                <Text style={styles.routeAddress} numberOfLines={1}>
                  {pickup}
                </Text>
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
                  <Text style={styles.routeAddress} numberOfLines={1}>
                  📍 {dropoff}
                </Text>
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
    alignItems: 'center',
    justifyContent: 'space-between',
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
  paymentMethodCod: {
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  paymentMethodOnline: {
    backgroundColor: '#F0F9FF',
    borderWidth: 1,
    borderColor: '#BAE6FD',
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
  declineBtn: {
    height: 44,
    borderRadius: 12,
  },
});
