import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  Alert,
  Pressable,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { colors, spacing, radius, typography } from '../../lib/theme';
import { JobCard } from '../../components/JobCard';
import { ActiveZoneModal } from '../../components/ActiveZoneModal';
import { getActiveZone, subscribeActiveZone } from '../../lib/zones';
import { Card } from '../../components/Card';
import { EmptyState } from '../../components/EmptyState';
import { JobsSearching } from '../../components/JobsSearching';
import { NearbyWaitingJobs } from '../../components/NearbyWaitingJobs';
import { JobCardSkeleton } from '../../components/Skeleton';
import { useTabBarClearance } from '../../components/FloatingTabBar';
import {
  getState,
  subscribe,
  claimOrder as claimOrderState,
  setOpenOrders,
  setActiveJobs,
  MAX_RIDER_BATCH_JOBS,
} from '../../lib/riderState';
import {
  fetchAvailableOrders,
  fetchActiveOrdersForRider,
  acceptOrder,
  isActiveJobStatus,
  fetchNearbyWaitingJobs,
} from '../../lib/orders';
import { session } from '../../lib/session';
import { getRiderDebtStatus, formatNaira } from '../../lib/payments';
import { onNetworkRestored } from '../../lib/network';
import { showBlockedIfDisciplined } from '../../lib/disciplineNav';
import { useOpeningHours, formatOpeningTime } from '../../lib/openingHours';

export default function JobsScreen() {
  const tabBarClearance = useTabBarClearance();
  const [state, setState] = useState(getState());
  const [riderSession, setRiderSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [claimingId, setClaimingId] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [checking, setChecking] = useState(false);
  const [lastCheckedAt, setLastCheckedAt] = useState(null);
  const [checkFailed, setCheckFailed] = useState(false);
  const [nearbyJobs, setNearbyJobs] = useState([]);

  // A `nearby_jobs_waiting` push tap opens here with the node to show.
  const { nearbyNodeId } = useLocalSearchParams();
  const scrollRef = useRef(null);
  const nearbySectionYRef = useRef(0);
  const nearbyNodeYRef = useRef({});

  const [activeZone, setActiveZoneState] = useState(null);
  const [zoneModalVisible, setZoneModalVisible] = useState(false);

  // Closed hours (portal 0106/0107): jobs left over at closing stay listed but
  // can't be accepted until the server reopens. Standard is never closed.
  const hours = useOpeningHours();
  const reopensAt = formatOpeningTime(hours?.reopensAt);
  const closedLabel =
    hours?.closedNow === true
      ? reopensAt
        ? `Closed for the night. You can accept this job from ${reopensAt}.`
        : 'Closed for the night. You can accept this job when NodeLink reopens.'
      : null;

  const currentNode = state.currentNode;
  const activeOrder = state.activeOrder;
  const activeJobs = state.activeJobs;
  const openOrders = state.openOrders;
  // Room for more? The server also hides orders that can't join this batch
  // (rider_available_orders), so what's listed below is safe to try.
  const canTakeMore = activeJobs.length < MAX_RIDER_BATCH_JOBS;
  // An Instant job closes the batch (portal 0123): the server lists nothing
  // else until it is delivered, so say so instead of an empty list.
  const onInstant = activeJobs.some((j) => j.delivery_option === 'INSTANT');

  useEffect(() => {
    session.get().then(setRiderSession);
    getActiveZone().then(setActiveZoneState);
    const unsubZone = subscribeActiveZone(setActiveZoneState);
    const unsubState = subscribe(setState);
    return () => {
      unsubZone();
      unsubState();
    };
  }, []);

  // Auto-reload jobs when internet is restored
  useEffect(() => {
    const unsub = onNetworkRestored(() => {
      loadJobs();
    });
    return unsub;
  }, [loadJobs]);

  const loadJobs = useCallback(async () => {
    setErrorMsg('');
    setChecking(true);
    try {
      // 1. Sync active order if session is present
      const currentRiderSession = await session.get();
      if (currentRiderSession?.riderId) {
        const liveJobs = await fetchActiveOrdersForRider(currentRiderSession.riderId);
        if (liveJobs.length > 0) {
          setActiveJobs(liveJobs);
        } else if (!getState().activeJobs.some(isActiveJobStatus)) {
          setActiveJobs([]);
        }
      }

      // 2. Fetch available orders via rider_available_orders RPC
      const orders = await fetchAvailableOrders(currentNode?.id);
      const availableUnclaimed = orders.filter(
        (o) => o.status === 'created' || (o.status === 'assigned' && !o.accepted_by_rider_at)
      );
      setOpenOrders(availableUnclaimed);
      setLastCheckedAt(Date.now());

      // 3. Jobs waiting at neighbouring nodes (portal 0142). Keep the last
      // list if the call failed.
      const nearby = await fetchNearbyWaitingJobs();
      if (nearby) setNearbyJobs(nearby);
      setCheckFailed(false);
    } catch (err) {
      setCheckFailed(true);
      const msg = (err?.message || '').toLowerCase();
      if (!msg.includes('permission denied') && !msg.includes('riders')) {
        setErrorMsg(err?.message || 'Could not load jobs from server.');
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
      setChecking(false);
    }
  }, [currentNode?.id]);

  useEffect(() => {
    setLoading(true);
    loadJobs();
  }, [loadJobs]);

  // Periodic polling of available orders (every 10s)
  useEffect(() => {
    const timer = setInterval(() => {
      loadJobs();
    }, 10000);
    return () => clearInterval(timer);
  }, [loadJobs]);

  // (No realtime subscription on the node's orders: open `created` orders are
  // invisible to a rider under RLS, so realtime can't deliver them — only
  // rider_available_orders() can, hence the poll above. A `pickup_node_id`
  // subscription would only fire on the rider's OWN held orders, i.e. on
  // every GPS ping, and reload this list each time.)

  // Scroll once per push tap, not again on every poll's re-layout.
  const scrolledForRef = useRef(null);
  const scrollToNearbyNode = useCallback(() => {
    if (!nearbyNodeId || scrolledForRef.current === nearbyNodeId) return;
    const nodeY = nearbyNodeYRef.current[nearbyNodeId];
    if (nodeY == null) return;
    scrolledForRef.current = nearbyNodeId;
    // Next frame: the section's own onLayout may land after its children's.
    requestAnimationFrame(() => {
      const y = nearbySectionYRef.current + nodeY;
      scrollRef.current?.scrollTo({ y: Math.max(0, y - spacing.md), animated: true });
    });
  }, [nearbyNodeId]);

  useEffect(() => {
    if (nearbyNodeId && nearbyJobs.length > 0) scrollToNearbyNode();
  }, [nearbyNodeId, nearbyJobs.length, scrollToNearbyNode]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    loadJobs();
  }, [loadJobs]);

  const handleClaim = async (orderId) => {
    if (!riderSession?.riderId) {
      Alert.alert('Session error', 'Please sign in to claim delivery orders.');
      return;
    }

    setClaimingId(orderId);
    try {
      const debtCap = await getRiderDebtStatus();
      if (debtCap.isBlocked) {
        Alert.alert(
          'Job Dispatch Blocked',
          `Your outstanding COD commission debt has reached ${formatNaira(debtCap.maxDebtKobo)}. Please remit your commission in Earnings & Settlements to continue claiming cash delivery jobs.`,
          [
            { text: 'Later', style: 'cancel' },
            { text: 'View Remittance', onPress: () => router.push('/trips') },
          ]
        );
        return;
      }

      const order = await acceptOrder(orderId);
      claimOrderState(order);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      router.push({ pathname: '/active-job', params: { orderId: order.id } });
    } catch (err) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      if (!showBlockedIfDisciplined(err)) {
        Alert.alert('Unable to claim job', err?.message || 'This job is no longer available.');
      }
      loadJobs();
    } finally {
      setClaimingId(null);
    }
  };

  const handleOpenActiveJob = (orderToOpen) => {
    const targetId = orderToOpen?.id || activeOrder?.id;
    if (!targetId) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    router.push({ pathname: '/active-job', params: { orderId: targetId } });
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        ref={scrollRef}
        style={styles.container}
        contentContainerStyle={[styles.content, { paddingBottom: tabBarClearance + spacing.lg }]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.green} />
        }
      >
        {/* Header */}
        <View style={styles.header}>
          <View>
            <Text style={styles.title}>Jobs</Text>
            <Text style={styles.subtitle}>
              {activeJobs.length > 1
                ? `${activeJobs.length} deliveries assigned to you`
                : activeOrder
                ? 'Delivery assigned to you'
                : currentNode
                  ? currentNode.name
                  : 'Check in to see deliveries'}
            </Text>
          </View>
          {currentNode && canTakeMore ? (
            <View style={styles.countBadge}>
              <Text style={styles.countText}>{openOrders.length} open</Text>
            </View>
          ) : null}
        </View>

        {errorMsg ? (
          <View style={styles.errorBanner}>
            <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
            <Text style={styles.errorText}>{errorMsg}</Text>
          </View>
        ) : null}

        {/* Preferred Dropoff Zone Bar */}
        <View style={styles.zonePrefContainer}>
          <View style={styles.zonePrefLabelRow}>
            <Ionicons name="compass-outline" size={15} color="#059669" />
            <Text style={styles.zonePrefTitle}>Preferred Dropoff Zone</Text>
          </View>

          <Pressable
            onPress={() => setZoneModalVisible(true)}
            style={({ pressed }) => [
              styles.zoneDropdownPill,
              activeZone ? styles.zoneDropdownPillActive : styles.zoneDropdownPillInactive,
              pressed && styles.btnPressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Select preferred dropoff zone"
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
              size={13}
              color={activeZone ? '#059669' : '#64748B'}
            />
          </Pressable>
        </View>

        {/* 1. Jobs the rider already holds (up to 3): each with 'Open job' */}
        {activeJobs.length > 0 ? (
          <View style={styles.activeSection}>
            <View style={styles.activeNotice}>
              <Ionicons
                name={activeOrder?.status === 'in_transit' ? 'navigate' : 'bicycle'}
                size={18}
                color={colors.orange}
              />
              <Text style={styles.activeNoticeText}>
                {activeJobs.length > 1
                  ? `${activeJobs.length} of ${MAX_RIDER_BATCH_JOBS} jobs · Tap "Open job" to manage each delivery`
                  : activeOrder?.status === 'in_transit'
                    ? 'Delivery in transit · Tap "Open job" to manage trip & routing'
                    : 'Delivery assigned to you · Tap "Open job" to start trip'}
              </Text>
            </View>

            {activeJobs.map((job) => (
              <JobCard key={job.id} order={job} showClaim={false} onOpen={handleOpenActiveJob} />
            ))}
          </View>
        ) : null}

        {onInstant ? (
          <View style={styles.instantNotice}>
            <Ionicons name="flash" size={16} color={colors.blue} />
            <Text style={styles.instantNoticeText}>
              You're on an Instant delivery. New jobs show after you deliver it.
            </Text>
          </View>
        ) : null}

        {/* 2. Open orders — hidden once the rider's batch is full */}
        {(activeJobs.length > 0 && !canTakeMore) || onInstant ? null : !currentNode ? (
          activeJobs.length > 0 ? null : (
            <Card variant="elevated">
              <EmptyState
                icon="location-outline"
                iconColor={colors.green}
                title="Check in to see jobs"
                body="Check in at a service node on Home to view real-time deliveries."
                actionLabel="Go to Home"
                onAction={() => router.push('/(main)')}
              />
            </Card>
          )
        ) : loading ? (
          <View>
            <JobCardSkeleton />
            <JobCardSkeleton />
          </View>
        ) : openOrders.length === 0 ? (
          activeJobs.length > 0 ? (
            // Carrying a Scheduled / Same-day job with room left: the server
            // (portal 0176) also leaves out any job that could make one of
            // the held deliveries late, so an empty list may mean that.
            <View style={styles.instantNotice}>
              <Ionicons name="time-outline" size={16} color={colors.blue} />
              <Text style={styles.instantNoticeText}>
                No jobs to add right now. New jobs only show here if they won't make the deliveries you're
                carrying late.
              </Text>
            </View>
          ) : (
            <Card variant="elevated">
              <JobsSearching
                nodeName={currentNode.name}
                lastCheckedAt={lastCheckedAt}
                checking={checking}
                stale={checkFailed}
              />
            </Card>
          )
        ) : (
          <>
            {activeJobs.length > 0 ? (
              <Text style={styles.moreJobsLabel}>Add another delivery</Text>
            ) : null}
            {openOrders.map((order) => (
              <JobCard
                key={order.id}
                order={order}
                onClaim={handleClaim}
                claiming={claimingId === order.id}
                closedUntil={order.delivery_option === 'STANDARD' ? null : closedLabel}
                showClaim
              />
            ))}
          </>
        )}

        {/* 3. Jobs at neighbouring nodes: shown, not taken from here */}
        {currentNode && nearbyJobs.length > 0 ? (
          <View onLayout={(e) => { nearbySectionYRef.current = e.nativeEvent.layout.y; }}>
            <NearbyWaitingJobs
              jobs={nearbyJobs}
              highlightNodeId={nearbyNodeId || undefined}
              onNodeLayout={(nodeId, y) => {
                nearbyNodeYRef.current[nodeId] = y;
                if (nodeId === nearbyNodeId) scrollToNearbyNode();
              }}
            />
          </View>
        ) : null}
      </ScrollView>
      <ActiveZoneModal visible={zoneModalVisible} onClose={() => setZoneModalVisible(false)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  container: { flex: 1 },
  content: { padding: spacing.lg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  title: { color: colors.charcoal, ...typography.display, fontSize: 28 },
  subtitle: { color: colors.muted, ...typography.caption, marginTop: spacing.xs },
  countBadge: {
    backgroundColor: colors.softGreen,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.full,
  },
  countText: { color: colors.green, fontSize: 13, fontWeight: '700' },
  moreJobsLabel: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginTop: spacing.md,
    marginBottom: spacing.sm,
  },
  zonePrefContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 7,
    marginBottom: 14,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  zonePrefLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
    marginRight: 8,
  },
  zonePrefTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  zoneDropdownPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 20,
    borderWidth: 1,
  },
  zoneDropdownPillInactive: {
    backgroundColor: '#F8FAFC',
    borderColor: '#CBD5E1',
  },
  zoneDropdownPillActive: {
    backgroundColor: '#ECFDF5',
    borderColor: '#6EE7B7',
  },
  zoneDropdownPillText: {
    fontSize: 12,
    fontWeight: '700',
    maxWidth: 110,
  },
  zoneDropdownPillTextInactive: {
    color: '#475569',
  },
  zoneDropdownPillTextActive: {
    color: '#059669',
  },
  btnPressed: {
    opacity: 0.78,
    transform: [{ scale: 0.98 }],
  },
  activeSection: { gap: spacing.sm, marginBottom: spacing.md },
  activeNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.softOrange,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: `${colors.orange}33`,
  },
  activeNoticeText: {
    ...typography.caption,
    color: colors.charcoal,
    fontWeight: '600',
    flex: 1,
    lineHeight: 18,
  },
  instantNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.softBlue,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  instantNoticeText: {
    ...typography.caption,
    color: colors.charcoal,
    fontWeight: '600',
    flex: 1,
    lineHeight: 18,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.softDanger,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  errorText: {
    ...typography.caption,
    color: colors.danger,
    flex: 1,
  },
});
