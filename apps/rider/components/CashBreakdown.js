import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { formatNaira, getOrderMoney } from '../lib/payments';

/**
 * Cash-on-delivery money breakdown: the cash the receiver hands over (the
 * quote minus any customer discount, portal 0159), the discount NodeLink pays
 * the rider as credit, then how the price splits between the rider and
 * NodeLink. Renders nothing for prepaid orders.
 */
export function CashBreakdown({ order, collected = false, style }) {
  const { isCash, collectKobo, discountKobo, earningKobo, commissionKobo } = getOrderMoney(order);
  if (!isCash) return null;

  return (
    <View style={[styles.box, style]}>
      <View style={styles.collectRow}>
        <View style={styles.collectLabelWrap}>
          <Ionicons name="cash-outline" size={15} color="#B45309" />
          <Text style={styles.collectLabel}>
            {collected ? 'Cash from receiver' : 'Collect cash from receiver'}
          </Text>
        </View>
        <Text style={styles.collectAmount}>{formatNaira(collectKobo)}</Text>
      </View>
      {discountKobo > 0 ? (
        <Text style={styles.discountNote}>
          Customer discount {formatNaira(discountKobo)}, NodeLink pays you this as credit
        </Text>
      ) : null}
      <View style={styles.divider} />
      <View style={styles.splitRow}>
        <Text style={styles.splitLabel}>Your earning</Text>
        <Text style={styles.splitEarning}>{formatNaira(earningKobo)}</Text>
      </View>
      <View style={styles.splitRow}>
        <Text style={styles.splitLabel}>NodeLink commission (to remit)</Text>
        <Text style={styles.splitCommission}>{formatNaira(commissionKobo)}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 10,
    width: '100%',
  },
  collectRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  collectLabelWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  collectLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: '#92400E',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
    flexShrink: 1,
  },
  collectAmount: {
    fontSize: 20,
    fontWeight: '900',
    color: '#92400E',
  },
  discountNote: {
    fontSize: 12,
    fontWeight: '700',
    color: '#047857',
    marginTop: 4,
  },
  divider: {
    height: 1,
    backgroundColor: '#FDE68A',
    marginVertical: 8,
  },
  splitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingVertical: 1,
  },
  splitLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#78350F',
    flexShrink: 1,
  },
  splitEarning: {
    fontSize: 13,
    fontWeight: '800',
    color: '#047857',
  },
  splitCommission: {
    fontSize: 13,
    fontWeight: '800',
    color: '#B45309',
  },
});
