import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { formatNaira, getOrderMoney } from '../lib/payments';
import { useCashReceived } from '../lib/cashReceived';

const PAYERS = [
  { key: 'sender', label: 'Sender paid me' },
  { key: 'receiver', label: 'Receiver paid me' },
];

/** True when the rider is expected to be handed cash for this order. */
export function needsCashConfirmation(order) {
  return getOrderMoney(order).isCash && !order?.customer_paid_at;
}

/**
 * The rider's own confirmation that they have the cash for a cash order, and
 * who paid it. The sender sometimes pays up front at pickup, so this can be
 * ticked at any point in the trip; the delivery PIN is held back until it is.
 * Tapping the chosen answer again clears it. The answer is saved on the order,
 * and the sender is told when the rider says they paid. Renders nothing for
 * orders with no cash to collect.
 */
export function CashReceivedCheck({ order, style }) {
  const { paidBy, saving, error, setPaidBy } = useCashReceived(order);
  if (!needsCashConfirmation(order)) return null;

  const { collectKobo } = getOrderMoney(order);

  return (
    <View style={[styles.box, paidBy && styles.boxDone, style]}>
      <View style={styles.headRow}>
        <Ionicons
          name={paidBy ? 'checkmark-circle' : 'help-circle-outline'}
          size={16}
          color={paidBy ? '#059669' : '#B45309'}
        />
        <Text style={[styles.title, paidBy && styles.titleDone]}>
          {paidBy
            ? `${formatNaira(collectKobo)} received from the ${paidBy}`
            : `Have you received the ${formatNaira(collectKobo)}?`}
        </Text>
      </View>
      <View style={styles.optionRow}>
        {PAYERS.map((p) => {
          const selected = paidBy === p.key;
          return (
            <Pressable
              key={p.key}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                setPaidBy(selected ? null : p.key);
              }}
              disabled={saving}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: selected, disabled: saving }}
              style={[styles.option, selected && styles.optionSelected, saving && styles.optionSaving]}
            >
              <Ionicons
                name={selected ? 'checkbox' : 'square-outline'}
                size={16}
                color={selected ? '#059669' : '#64748B'}
              />
              <Text style={[styles.optionText, selected && styles.optionTextSelected]}>{p.label}</Text>
            </Pressable>
          );
        })}
      </View>
      {error ? <Text style={styles.errorText}>{error}</Text> : null}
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
  boxDone: {
    backgroundColor: '#F0FDF4',
    borderColor: '#BBF7D0',
  },
  headRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
  },
  title: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '800',
    color: '#92400E',
  },
  titleDone: {
    color: '#065F46',
  },
  optionRow: {
    flexDirection: 'row',
    gap: 8,
  },
  option: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  optionSelected: {
    borderColor: '#059669',
    backgroundColor: '#ECFDF5',
  },
  optionSaving: {
    opacity: 0.6,
  },
  errorText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#B91C1C',
    marginTop: 8,
  },
  optionText: {
    flexShrink: 1,
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  optionTextSelected: {
    color: '#065F46',
  },
});
