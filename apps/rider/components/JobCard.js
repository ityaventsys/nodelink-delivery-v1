import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, radius, typography, icons } from '../lib/theme';
import { Button } from './Button';
import { formatKobo } from '../lib/payments';
import { formatOrderRef } from '../lib/orders';

function timeAgo(iso) {
  if (!iso) return '';
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export function JobCard({
  order,
  onClaim,
  showClaim = true,
  onOpen,
  claiming = false,
}) {
  if (!order) return null;

  const rawEarning =
    order.rider_earning_kobo != null
      ? order.rider_earning_kobo
      : order.price_kobo
        ? Math.round(order.price_kobo * 0.8)
        : null;

  const formattedEarning = rawEarning != null ? formatKobo(rawEarning) : null;
  const pkgType = (order.package_type || 'dry').toLowerCase();
  const isWet = pkgType === 'wet';
  const isFragile = pkgType === 'fragile';
  const pickupText = order.pickup_label || order.pickup_address || 'Service Node Pickup';
  const dropoffText = order.dropoff_label || order.dropoff_address || 'Delivery Destination';
  const shortRef = order.ref || order.order_code || formatOrderRef(order.id);

  return (
    <Pressable onPress={onOpen ? () => onOpen(order) : undefined} style={styles.card}>
      {/* Header: Ref, Time, and 80% Earning */}
      <View style={styles.header}>
        <View>
          <Text style={styles.ref}>{shortRef}</Text>
          <Text style={styles.time}>{timeAgo(order.created_at)}</Text>
        </View>
        {formattedEarning ? (
          <View style={styles.earningBadge}>
            <Text style={styles.earningAmount}>{formattedEarning}</Text>
          </View>
        ) : null}
      </View>

      {/* Package Attributes: Wet/Fragile/Dry & Weight */}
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
            size={13}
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
              ? 'FRAGILE (HANDLE WITH CARE)'
              : isWet
              ? 'WET (LIQUIDS/FOOD)'
              : 'DRY GOODS'}
          </Text>
        </View>

        {order.package_weight_kg ? (
          <View style={styles.weightBadge}>
            <Ionicons name="scale-outline" size={13} color={colors.muted} />
            <Text style={styles.weightText}>{order.package_weight_kg} kg</Text>
          </View>
        ) : null}
      </View>

      {/* Package Description Note if present */}
      {order.package_description ? (
        <View style={styles.descBox}>
          <Text style={styles.descText} numberOfLines={2}>
            "{order.package_description}"
          </Text>
        </View>
      ) : null}

      {/* Pickup Location */}
      <View style={styles.routeRow}>
        <View style={[styles.iconWrap, { backgroundColor: colors.softGreen }]}>
          <Ionicons name={icons.pickup} size={15} color={colors.green} />
        </View>
        <View style={styles.routeCopy}>
          <Text style={[styles.kicker, { color: colors.green }]}>Pickup</Text>
          <Text style={styles.address} numberOfLines={2}>
            {pickupText}
          </Text>
        </View>
      </View>

      {/* Dropoff Location */}
      <View style={styles.routeRow}>
        <View style={[styles.iconWrap, { backgroundColor: colors.softOrange }]}>
          <Ionicons name={icons.dropoff} size={15} color={colors.orange} />
        </View>
        <View style={styles.routeCopy}>
          <Text style={[styles.kicker, { color: colors.orange }]}>Dropoff</Text>
          <Text style={styles.address} numberOfLines={2}>
            {dropoffText}
          </Text>
        </View>
      </View>

      {/* Action CTA */}
      {showClaim && onClaim ? (
        <Button
          onPress={() => onClaim(order.id)}
          loading={claiming}
          disabled={claiming}
          variant="orange"
          size="md"
          block
          style={styles.cta}
        >
          Claim job
        </Button>
      ) : null}

      {onOpen && !showClaim ? (
        <Button
          onPress={() => onOpen(order)}
          variant="primary"
          size="md"
          block
          style={styles.cta}
        >
          Open job
        </Button>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: spacing.md,
    marginBottom: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: spacing.sm,
  },
  ref: { ...typography.bodyStrong, color: colors.charcoal },
  time: { ...typography.caption, color: colors.muted, marginTop: 1 },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.sm,
    flexWrap: 'wrap',
  },
  typeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.sm,
  },
  typeWet: {
    backgroundColor: colors.softBlue,
  },
  typeFragile: {
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#F59E0B',
  },
  typeDry: {
    backgroundColor: colors.surface,
  },
  typeText: {
    ...typography.micro,
    fontWeight: '700',
    fontSize: 10,
    letterSpacing: 0.3,
  },
  typeTextWet: {
    color: colors.blue,
  },
  typeTextFragile: {
    color: '#B45309',
  },
  typeTextDry: {
    color: colors.charcoal,
  },
  weightBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.surface,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.sm,
  },
  weightText: {
    ...typography.micro,
    color: colors.muted,
    fontWeight: '600',
    fontSize: 10,
  },
  descBox: {
    backgroundColor: `${colors.surface}`,
    borderLeftWidth: 2,
    borderLeftColor: colors.green,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.xs,
    marginBottom: spacing.sm,
  },
  descText: {
    ...typography.caption,
    color: colors.muted,
    fontStyle: 'italic',
  },
  routeRow: {
    flexDirection: 'row',
    marginBottom: spacing.sm,
    alignItems: 'flex-start',
  },
  iconWrap: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.sm,
    marginTop: 2,
  },
  routeCopy: { flex: 1 },
  kicker: {
    ...typography.label,
    fontSize: 11,
    marginBottom: 1,
  },
  address: {
    ...typography.body,
    fontSize: 13,
    color: colors.charcoal,
    lineHeight: 18,
  },
  cta: { marginTop: spacing.sm, alignSelf: 'stretch' },
  earningBadge: {
    backgroundColor: colors.softGreen,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 4,
    borderRadius: radius.md,
    alignItems: 'flex-end',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: `${colors.green}33`,
  },
  earningAmount: {
    ...typography.bodyStrong,
    color: colors.green,
    fontSize: 15,
  },
  earningKicker: {
    ...typography.micro,
    color: colors.green,
    fontWeight: '700',
    fontSize: 10,
    marginTop: 1,
  },
});
