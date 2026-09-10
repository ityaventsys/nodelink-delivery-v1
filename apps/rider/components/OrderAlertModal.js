import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  Pressable,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, spacing, radius, typography, elevation } from '../lib/theme';
import { Button } from './Button';
import { formatKobo } from '../lib/payments';
import { formatOrderRef, rejectOrder } from '../lib/orders';
import { setActiveOrder } from '../lib/riderState';
import { session } from '../lib/session';
import { subscribeToAssignedOrders, playOrderAlertSound } from '../lib/notifications';

export function OrderAlertModal() {
  const [assignedOrder, setAssignedOrder] = useState(null);
  const [visible, setVisible] = useState(false);
  const [declining, setDeclining] = useState(false);

  useEffect(() => {
    let unsubscribe = null;

    session.get().then((sess) => {
      if (sess?.riderId) {
        unsubscribe = subscribeToAssignedOrders(sess.riderId, (order) => {
          if (order) {
            setAssignedOrder(order);
            setVisible(true);
            playOrderAlertSound().catch(() => {});
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
          }
        });
      }
    });

    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, []);

  if (!assignedOrder || !visible) return null;

  const orderRef = assignedOrder.ref || formatOrderRef(assignedOrder.id);
  const earning = assignedOrder.rider_earning_kobo || (assignedOrder.price_kobo ? Math.round(assignedOrder.price_kobo * 0.8) : 0);
  const pickup = assignedOrder.pickup_label || 'Service Node';
  const dropoff = assignedOrder.dropoff_label || 'Destination';
  const pkgType = (assignedOrder.package_type || 'dry').toLowerCase();
  const isWet = pkgType === 'wet';
  const isFragile = pkgType === 'fragile';

  const handleOpenOrder = () => {
    setActiveOrder(assignedOrder);
    setVisible(false);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    router.push({ pathname: '/active-job', params: { orderId: assignedOrder.id } });
  };

  const handleDismiss = () => {
    setVisible(false);
  };

  const handleDecline = async () => {
    if (!assignedOrder?.id || declining) return;
    setDeclining(true);
    try {
      await rejectOrder(assignedOrder.id);
      setActiveOrder(null);
      setVisible(false);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    } catch (_) {
      setVisible(false);
    } finally {
      setDeclining(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={handleDismiss}>
      <View style={styles.overlay}>
        <View style={styles.card}>
          {/* Header Banner */}
          <View style={styles.topRow}>
            <View style={styles.bellWrap}>
              <Ionicons name="notifications" size={24} color={colors.white} />
            </View>
            <View style={styles.topInfo}>
              <Text style={styles.kicker}>NEW ORDER ASSIGNED!</Text>
              <Text style={styles.orderRef}>{orderRef}</Text>
            </View>
            <View style={styles.earningBadge}>
              <Text style={styles.earningLabel}>EARN</Text>
              <Text style={styles.earningAmount}>{formatKobo(earning)}</Text>
            </View>
          </View>

          {/* Package Type Tag */}
          <View style={[styles.packageTag, isFragile ? styles.packageTagFragile : isWet ? styles.packageTagWet : styles.packageTagDry]}>
            <Ionicons
              name={isFragile ? 'shield' : isWet ? 'water' : 'cube'}
              size={13}
              color={isFragile ? '#B45309' : isWet ? colors.blue : colors.charcoal}
            />
            <Text style={[styles.packageTagText, isFragile && styles.packageTagTextFragile]}>
              {isFragile ? 'FRAGILE GOODS' : isWet ? 'WET GOODS' : 'DRY GOODS'}
              {assignedOrder.package_weight_kg ? ' • ' + assignedOrder.package_weight_kg + 'kg' : ''}
            </Text>
          </View>

          {/* Route details */}
          <View style={styles.routeBox}>
            <View style={styles.routeItem}>
              <Ionicons name="location" size={16} color={colors.green} />
              <View style={styles.routeCopy}>
                <Text style={styles.routeLabel}>PICKUP (NODE)</Text>
                <Text style={styles.routeAddress} numberOfLines={1}>{pickup}</Text>
              </View>
            </View>
            <View style={styles.routeDivider} />
            <View style={styles.routeItem}>
              <Ionicons name="navigate" size={16} color={colors.orange} />
              <View style={styles.routeCopy}>
                <Text style={styles.routeLabel}>DROPOFF</Text>
                <Text style={styles.routeAddress} numberOfLines={1}>{dropoff}</Text>
              </View>
            </View>
          </View>

          {/* Action CTAs */}
          <View style={styles.actions}>
            <Button onPress={handleOpenOrder} variant="primary" size="lg" block>
              Review & Accept
            </Button>
            <Button
              onPress={handleDecline}
              loading={declining}
              disabled={declining}
              variant="danger"
              size="md"
              block
              style={styles.dismissBtn}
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
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    justifyContent: 'flex-end',
    padding: spacing.md,
    paddingBottom: spacing.xl,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: spacing.lg,
    ...elevation.lg,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.md,
  },
  bellWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.orange,
    alignItems: 'center',
    justifyContent: 'center',
    ...elevation.sm,
  },
  topInfo: {
    flex: 1,
  },
  kicker: {
    ...typography.label,
    color: colors.orange,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  orderRef: {
    ...typography.titleSm,
    color: colors.charcoal,
  },
  earningBadge: {
    alignItems: 'flex-end',
    backgroundColor: colors.softGreen,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.md,
  },
  earningLabel: {
    ...typography.label,
    fontSize: 10,
    color: colors.green,
    fontWeight: '700',
  },
  earningAmount: {
    ...typography.bodyStrong,
    color: colors.green,
    fontSize: 16,
  },
  packageTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    backgroundColor: colors.surfaceAlt,
    paddingHorizontal: 10,
    paddingVertical: 4,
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
  packageTagTextFragile: {
    color: '#B45309',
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
  routeCopy: {
    flex: 1,
  },
  routeLabel: {
    ...typography.label,
    fontSize: 10,
    color: colors.muted,
  },
  routeAddress: {
    ...typography.body,
    fontSize: 13,
    color: colors.charcoal,
    fontWeight: '600',
  },
  routeDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginVertical: spacing.sm,
    marginLeft: 24,
  },
  actions: {
    gap: spacing.sm,
  },
  dismissBtn: {
    marginTop: 2,
  },
});
