import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable, Image, Modal } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, spacing, radius, typography } from '../lib/theme';
import { Button } from './Button';
import { formatKobo, getOrderMoney, isPaymentKnown } from '../lib/payments';
import { CashBreakdown } from './CashBreakdown';
import { formatOrderRef, formatTripLine, pickupPlaceText } from '../lib/orders';
import { formatLagosDateTime } from '../lib/discipline';

function timeAgo(iso) {
  if (!iso) return '';
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

function formatNaira(kobo) {
  if (kobo == null || !Number.isFinite(Number(kobo))) return '₦0';
  const val = Math.round(Number(kobo) / 100);
  return `₦${val.toLocaleString('en-NG')}`;
}

export function JobCard({
  order,
  onClaim,
  showClaim = true,
  onOpen,
  claiming = false,
  closedUntil = null,
}) {
  const [photoViewerVisible, setPhotoViewerVisible] = useState(false);
  if (!order) return null;

  const { isCash, earningKobo: rawEarning } = getOrderMoney(order);

  const formattedEarning = rawEarning != null ? formatNaira(rawEarning) : null;
  const pkgType = (order.package_type || 'dry').toLowerCase();
  const isWet = pkgType === 'wet';
  const isFragile = pkgType === 'fragile';
  const pickupNodeName =
    order.pickup_node_name ||
    order.node_name ||
    order.pickup_label ||
    order.customer_address ||
    'Service Node';
  // The sender's pickup point first; the node name is the area it's in.
  const pickupPlace = pickupPlaceText(order);
  const pickupText = pickupPlace || pickupNodeName;
  const pickupArea = pickupPlace && pickupNodeName !== pickupPlace ? pickupNodeName : null;
  const dropoffText = order.dropoff_address || order.dropoff_label || 'Delivery Destination';
  const shortRef = order.ref || order.order_code || formatOrderRef(order.id);
  const tripLine = formatTripLine(order);

  const deliveryOption = (order.delivery_option || 'INSTANT').toUpperCase();
  const isScheduled = deliveryOption === 'SCHEDULED';
  const isInstant = deliveryOption === 'INSTANT';
  const isSameDay = deliveryOption === 'SAME_DAY';
  const isStandard = deliveryOption === 'STANDARD';

  const bonusPct = Number(order.zone_commission_discount_pct) || 0;
  // Portal 0081/0082 — the extra is already inside the earning shown below.
  const extraKobo = Number(order.price_boost_kobo) || 0;
  const isCustomerPick = order.matching_mode === 'manual';

  const customerRating =
    order.customer_rating != null
      ? Number(order.customer_rating).toFixed(1)
      : '5.0';

  const handleClaimPress = () => {
    if (onClaim) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      onClaim(order.id);
    }
  };

  return (
    <Pressable onPress={onOpen ? () => onOpen(order) : undefined} style={styles.card}>
      {/* Top Product Type & Surge Zone Bonus Row */}
      <View style={styles.topOptionRow}>
        <View
          style={[
            styles.optionBadge,
            isInstant
              ? styles.optionInstant
              : isScheduled
              ? styles.optionScheduled
              : isSameDay
              ? styles.optionSameDay
              : styles.optionStandard,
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
            size={11}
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
              styles.optionBadgeText,
              isInstant
                ? styles.optionInstantText
                : isScheduled
                ? styles.optionScheduledText
                : isSameDay
                ? styles.optionSameDayText
                : styles.optionStandardText,
            ]}
          >
            {isInstant
              ? 'INSTANT'
              : isScheduled
              ? 'SCHEDULED'
              : isSameDay
              ? 'SAME-DAY'
              : 'STANDARD'}
          </Text>
        </View>

        {bonusPct > 0 ? (
          <View style={styles.zoneBonusBadge}>
            <Text style={styles.zoneBonusFire}>🔥</Text>
            <Text style={styles.zoneBonusText}>+{bonusPct}% Zone Bonus</Text>
          </View>
        ) : null}

        {extraKobo > 0 ? (
          <View style={styles.extraBadge}>
            <Ionicons name="gift" size={11} color="#15803D" />
            <Text style={styles.extraBadgeText}>+{formatNaira(extraKobo)} extra from customer</Text>
          </View>
        ) : null}

        {order.missed_offer ? (
          <View style={styles.missedBadge}>
            <Ionicons name="alert-circle" size={11} color="#B91C1C" />
            <Text style={styles.missedBadgeText}>Missed offer · still available</Text>
          </View>
        ) : null}

        {isCustomerPick ? (
          <View style={styles.chosenBadge}>
            <Ionicons name="heart" size={11} color="#1D4ED8" />
            <Text style={styles.chosenBadgeText}>The customer chose you</Text>
          </View>
        ) : null}
      </View>

      {/* Scheduled Deadline Notice */}
      {isScheduled && order.rbt_latest_arrival_at ? (
        <View style={styles.scheduledDeadlineBanner}>
          <Ionicons name="alarm-outline" size={13} color="#7C3AED" />
          <Text style={styles.scheduledDeadlineText}>
            Deliver by {formatLagosDateTime(order.rbt_latest_arrival_at)} (Lagos Time)
          </Text>
        </View>
      ) : null}

      {/* Header: Ref, Time, Customer Rating & Pure Naira Earning */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <View style={styles.refRow}>
            <Text style={styles.ref}>{shortRef}</Text>
            <View style={styles.ratingBadge}>
              <Ionicons name="star" size={11} color="#F59E0B" />
              <Text style={styles.ratingText}>{customerRating}</Text>
            </View>
          </View>
          <Text style={styles.time}>{timeAgo(order.created_at)}</Text>
        </View>

        {formattedEarning ? (
          <View style={styles.earningBadge}>
            <Text style={styles.earningSub}>Rider Earning</Text>
            <Text style={styles.earningAmount}>{formattedEarning}</Text>
          </View>
        ) : null}
      </View>

      {/* Payment: COD shows the full amount to collect and how it splits */}
      {isCash ? (
        <CashBreakdown order={order} />
      ) : isPaymentKnown(order) ? (
        <View style={[styles.paymentBadge, styles.paymentOnline]}>
          <Ionicons name="card-outline" size={13} color="#0369A1" />
          <Text style={[styles.paymentText, { color: '#0369A1' }]}>
            Card payment • No cash collection
          </Text>
        </View>
      ) : (
        <View style={[styles.paymentBadge, styles.paymentUnknown]}>
          <Ionicons name="help-circle-outline" size={13} color="#475569" />
          <Text style={[styles.paymentText, { color: '#475569' }]}>
            Cash or card: shown on the job once accepted
          </Text>
        </View>
      )}

      {/* Package Specs Badge Row */}
      <View style={styles.metaRow}>
        <View
          style={[
            styles.typeBadge,
            isFragile
              ? styles.typeFragile
              : isWet
              ? styles.typeWet
              : styles.typeDry,
          ]}
        >
          <Ionicons
            name={isFragile ? 'shield-outline' : isWet ? 'water-outline' : 'cube-outline'}
            size={12}
            color={isFragile ? '#B45309' : isWet ? colors.blue : colors.charcoal}
          />
          <Text
            style={[
              styles.typeText,
              isFragile
                ? styles.typeTextFragile
                : isWet
                ? styles.typeTextWet
                : styles.typeTextDry,
            ]}
          >
            {isFragile
              ? 'FRAGILE'
              : isWet
              ? 'WET (FOOD/LIQUIDS)'
              : 'DRY GOODS'}
          </Text>
        </View>

        {order.package_weight_kg ? (
          <View style={styles.weightBadge}>
            <Ionicons name="scale-outline" size={12} color={colors.muted} />
            <Text style={styles.weightText}>{order.package_weight_kg} kg</Text>
          </View>
        ) : null}

        {order.package_photo_url ? (
          <Pressable
            onPress={() => setPhotoViewerVisible(true)}
            style={styles.photoBadge}
            hitSlop={6}
          >
            <Ionicons name="image-outline" size={12} color="#4F46E5" />
            <Text style={styles.photoBadgeText}>Package Photo</Text>
          </Pressable>
        ) : null}
      </View>

      {/* Package Photo Preview Thumbnail if available */}
      {order.package_photo_url ? (
        <Pressable onPress={() => setPhotoViewerVisible(true)} style={styles.photoThumbContainer}>
          <Image source={{ uri: order.package_photo_url }} style={styles.photoThumb} />
          <View style={styles.photoThumbOverlay}>
            <Ionicons name="expand-outline" size={14} color="#FFF" />
            <Text style={styles.photoThumbText}>Tap to enlarge</Text>
          </View>
        </Pressable>
      ) : null}

      {/* Package Description Note if present */}
      {order.package_description ? (
        <View style={styles.descBox}>
          <Text style={styles.descText} numberOfLines={2}>
            "{order.package_description}"
          </Text>
        </View>
      ) : null}

      {/* Trip distance and drive time, pickup → dropoff */}
      {tripLine ? (
        <View style={styles.tripRow}>
          <Ionicons name="navigate-outline" size={13} color={colors.charcoal} />
          <Text style={styles.tripText}>{tripLine}</Text>
        </View>
      ) : null}

      {/* Route: Pickup & Dropoff */}
      <View style={styles.routeContainer}>
        {/* Pickup Row */}
        <View style={styles.routeRow}>
          <View style={[styles.iconWrap, { backgroundColor: '#DCFCE7' }]}>
            <Ionicons name="business" size={14} color="#10B981" />
          </View>
          <View style={styles.routeCopy}>
            <Text style={[styles.kicker, { color: '#059669' }]}>Pickup</Text>
            <Text style={styles.address} numberOfLines={2}>
              {pickupText}
            </Text>
            {pickupArea ? (
              <Text style={styles.pickupArea} numberOfLines={1}>
                {pickupArea} node
              </Text>
            ) : null}
          </View>
        </View>

        <View style={styles.routeConnector} />

        {/* Dropoff Row */}
        <View style={styles.routeRow}>
          <View style={[styles.iconWrap, { backgroundColor: '#FFEDD5' }]}>
            <Ionicons name="flag" size={14} color="#F97316" />
          </View>
          <View style={styles.routeCopy}>
            <View style={styles.dropoffKickerRow}>
              <Text style={[styles.kicker, { color: '#EA580C' }]}>Dropoff Destination</Text>
              {order.dropoff_zone ? (
                <View style={styles.dropoffZonePill}>
                  <Ionicons name="location-sharp" size={10} color="#C2410C" />
                  <Text style={styles.dropoffZonePillText} numberOfLines={1}>{order.dropoff_zone}</Text>
                </View>
              ) : null}
            </View>
            <Text style={styles.address} numberOfLines={2}>
              {dropoffText}
            </Text>
          </View>
        </View>
      </View>

      {/* Action CTA */}
      {/* A courtesy mark only: the button stays live and the server decides. */}
      {showClaim && onClaim && closedUntil ? (
        <View style={styles.closedNotice}>
          <Ionicons name="moon-outline" size={15} color="#475569" />
          <Text style={styles.closedNoticeText}>{closedUntil}</Text>
        </View>
      ) : null}
      {showClaim && onClaim ? (
        <Button
          onPress={handleClaimPress}
          loading={claiming}
          disabled={claiming}
          variant="primary"
          size="md"
          block
          style={styles.cta}
          icon={<Ionicons name="flash-outline" size={17} color="#FFF" />}
        >
          Claim Delivery Job
        </Button>
      ) : null}

      {onOpen && !showClaim ? (
        <Button
          onPress={() => onOpen(order)}
          variant="primary"
          size="md"
          block
          style={styles.cta}
          icon={<Ionicons name="navigate-outline" size={17} color="#FFF" />}
        >
          Open Job
        </Button>
      ) : null}

      {/* Full Photo Modal Viewer */}
      {order.package_photo_url ? (
        <Modal
          visible={photoViewerVisible}
          transparent
          animationType="fade"
          onRequestClose={() => setPhotoViewerVisible(false)}
        >
          <Pressable
            style={styles.modalBackdrop}
            onPress={() => setPhotoViewerVisible(false)}
          >
            <View style={styles.modalContent}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Package Photo</Text>
                <Pressable
                  onPress={() => setPhotoViewerVisible(false)}
                  style={styles.modalCloseBtn}
                >
                  <Ionicons name="close" size={20} color="#FFF" />
                </Pressable>
              </View>
              <Image
                source={{ uri: order.package_photo_url }}
                style={styles.modalImage}
                resizeMode="contain"
              />
            </View>
          </Pressable>
        </Modal>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.white,
    borderRadius: 18,
    padding: spacing.md,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 8,
  },
  headerLeft: {
    gap: 2,
  },
  refRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  ref: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.charcoal,
    letterSpacing: 0.2,
  },
  topOptionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
  },
  extraBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#DCFCE7',
    borderWidth: 1,
    borderColor: '#86EFAC',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  extraBadgeText: { color: '#15803D', fontSize: 10, fontWeight: '800' },
  chosenBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#DBEAFE',
    borderWidth: 1,
    borderColor: '#93C5FD',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  chosenBadgeText: { color: '#1D4ED8', fontSize: 10, fontWeight: '800' },
  missedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FEE2E2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  missedBadgeText: { color: '#B91C1C', fontSize: 10, fontWeight: '800' },
  closedNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F1F5F9',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginTop: 10,
  },
  closedNoticeText: { color: '#475569', fontSize: 12, fontWeight: '700', flex: 1 },
  ratingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  ratingText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#B45309',
  },
  time: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 1,
  },
  earningBadge: {
    alignItems: 'flex-end',
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  earningSub: {
    fontSize: 9,
    fontWeight: '700',
    color: '#059669',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  earningAmount: {
    fontSize: 15,
    fontWeight: '900',
    color: '#047857',
  },
  paymentBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    marginBottom: 10,
  },
  paymentOnline: {
    backgroundColor: '#F0F9FF',
  },
  paymentUnknown: {
    backgroundColor: '#F8FAFC',
  },
  paymentText: {
    fontSize: 11,
    fontWeight: '700',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 10,
    flexWrap: 'wrap',
  },
  typeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  typeWet: {
    backgroundColor: '#EFF6FF',
  },
  typeFragile: {
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#F59E0B',
  },
  typeDry: {
    backgroundColor: '#F1F5F9',
  },
  typeText: {
    fontWeight: '700',
    fontSize: 10,
    letterSpacing: 0.3,
  },
  typeTextWet: {
    color: '#1D4ED8',
  },
  typeTextFragile: {
    color: '#B45309',
  },
  typeTextDry: {
    color: '#475569',
  },
  weightBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  weightText: {
    color: '#64748B',
    fontWeight: '600',
    fontSize: 10,
  },
  photoBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EEF2FF',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#C7D2FE',
  },
  photoBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#4338CA',
  },
  photoThumbContainer: {
    height: 90,
    borderRadius: 12,
    overflow: 'hidden',
    marginBottom: 10,
    position: 'relative',
    backgroundColor: '#1E293B',
  },
  photoThumb: {
    width: '100%',
    height: '100%',
    resizeMode: 'cover',
  },
  photoThumbOverlay: {
    position: 'absolute',
    bottom: 6,
    right: 8,
    backgroundColor: 'rgba(0,0,0,0.65)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  photoThumbText: {
    color: '#FFF',
    fontSize: 10,
    fontWeight: '600',
  },
  descBox: {
    backgroundColor: '#F8FAFC',
    borderLeftWidth: 3,
    borderLeftColor: colors.green,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: 4,
    marginBottom: 10,
  },
  descText: {
    fontSize: 12,
    color: colors.charcoal,
    fontStyle: 'italic',
  },
  tripRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 8,
  },
  tripText: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.charcoal,
  },
  routeContainer: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 10,
    marginBottom: 12,
  },
  routeRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  routeConnector: {
    width: 2,
    height: 12,
    backgroundColor: '#CBD5E1',
    marginLeft: 13,
    marginVertical: 2,
  },
  iconWrap: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  routeCopy: {
    flex: 1,
  },
  kicker: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  address: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.charcoal,
    marginTop: 1,
    lineHeight: 16,
  },
  pickupArea: { fontSize: 11, color: colors.muted, fontWeight: '600', marginTop: 1 },
  cta: {
    borderRadius: 12,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.88)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalContent: {
    width: '100%',
    maxHeight: '85%',
    backgroundColor: '#0F172A',
    borderRadius: 16,
    overflow: 'hidden',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#334155',
  },
  modalTitle: {
    color: '#FFF',
    fontSize: 15,
    fontWeight: '700',
  },
  modalCloseBtn: {
    padding: 4,
  },
  modalImage: {
    width: '100%',
    height: 380,
    backgroundColor: '#020617',
  },
});
