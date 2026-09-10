import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { colors, spacing, radius, typography } from '../../lib/theme';
import { JobCard } from '../../components/JobCard';
import { Card } from '../../components/Card';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { JobCardSkeleton } from '../../components/Skeleton';
import { TAB_BAR_CLEARANCE } from '../../components/FloatingTabBar';
import {
  getState,
  subscribe,
  claimOrder as claimOrderState,
  setOpenOrders,
  setActiveOrder,
} from '../../lib/riderState';
import {
  fetchAvailableOrders,
  fetchActiveOrderForRider,
  acceptOrder,
  subscribeToNodeOrders,
} from '../../lib/orders';
import { session } from '../../lib/session';

export default function JobsScreen() {
  const [state, setState] = useState(getState());
  const [riderSession, setRiderSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [claimingId, setClaimingId] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  const currentNode = state.currentNode;
  const activeOrder = state.activeOrder;
  const openOrders = state.openOrders;

  useEffect(() => {
    session.get().then(setRiderSession);
    return subscribe(setState);
  }, []);

  const loadJobs = useCallback(async () => {
    setErrorMsg('');
    try {
      // 1. Sync active order if session is present (regardless of node check-in)
      const currentRiderSession = await session.get();
      if (currentRiderSession?.riderId) {
        const liveActive = await fetchActiveOrderForRider(currentRiderSession.riderId);
        setActiveOrder(liveActive);
      }

      // 2. Fetch available orders via rider_available_orders RPC
      const orders = await fetchAvailableOrders(currentNode?.id);
      // Open jobs include unassigned orders and offered orders awaiting acceptance
      const availableUnclaimed = orders.filter(
        (o) => o.status === 'created' || (o.status === 'assigned' && !o.accepted_by_rider_at)
      );
      setOpenOrders(availableUnclaimed);
    } catch (err) {
      const msg = (err?.message || '').toLowerCase();
      if (!msg.includes('permission denied') && !msg.includes('riders')) {
        setErrorMsg(err?.message || 'Could not load jobs from server.');
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [currentNode?.id]);

  useEffect(() => {
    setLoading(true);
    loadJobs();
  }, [loadJobs]);

  // Periodic polling of available orders (every 10s) as required by backend loop
  useEffect(() => {
    const timer = setInterval(() => {
      loadJobs();
    }, 10000);
    return () => clearInterval(timer);
  }, [loadJobs]);

  // Real-time subscription to orders at the checked-in node
  useEffect(() => {
    if (!currentNode?.id) return;
    const unsubscribe = subscribeToNodeOrders(currentNode.id, () => {
      loadJobs();
    });
    return unsubscribe;
  }, [currentNode?.id, loadJobs]);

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
      const order = await acceptOrder(orderId, riderSession.riderId);
      claimOrderState(order);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      router.push({ pathname: '/active-job', params: { orderId: order.id } });
    } catch (err) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      Alert.alert('Unable to claim job', err?.message || 'This job is no longer available.');
      loadJobs();
    } finally {
      setClaimingId(null);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.green} />
        }
      >
        <View style={styles.header}>
          <View>
            <Text style={styles.title}>Jobs</Text>
            <Text style={styles.subtitle}>
              {activeOrder
                ? 'Delivery assigned to you'
                : currentNode
                  ? currentNode.name
                  : 'Check in to see deliveries'}
            </Text>
          </View>
          {currentNode && !activeOrder ? (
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

        {/* 1. If rider has an active/assigned order in DB: show card to open job */}
        {activeOrder ? (
          <View style={styles.activeSection}>
            <View style={styles.activeNotice}>
              <Ionicons name="bicycle" size={20} color={colors.orange} />
              <Text style={styles.activeNoticeText}>
                {activeOrder.status === 'assigned'
                  ? 'Delivery assigned to you. Tap to open and manage delivery.'
                  : 'Active delivery in progress. Tap to open live navigation.'}
              </Text>
            </View>
            <JobCard
              order={activeOrder}
              showClaim={false}
              onOpen={() =>
                router.push({ pathname: '/active-job', params: { orderId: activeOrder.id } })
              }
            />
          </View>
        ) : !currentNode ? (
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
        ) : loading ? (
          <View>
            <JobCardSkeleton />
            <JobCardSkeleton />
          </View>
        ) : openOrders.length === 0 ? (
          <Card variant="elevated">
            <EmptyState
              icon="cube-outline"
              iconColor={colors.muted}
              title={`No open jobs at ${currentNode.name}`}
              body="When customers place deliveries from this service node, they will appear here in real time."
            />
          </Card>
        ) : (
          openOrders.map((order) => (
            <JobCard
              key={order.id}
              order={order}
              onClaim={handleClaim}
              claiming={claimingId === order.id}
              showClaim
            />
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  container: { flex: 1 },
  content: { padding: spacing.lg, paddingBottom: TAB_BAR_CLEARANCE + spacing.lg },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: spacing.lg,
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
  activeSection: { gap: spacing.md },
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
