import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { RIDER_JOB_STATUSES, ORDER_STATUS_LABELS } from '@nodelink/shared';
import { colors, spacing, icons } from '../lib/theme';

export function OrderStepper({ currentStatus }) {
  const currentIndex = RIDER_JOB_STATUSES.indexOf(currentStatus);

  return (
    <View style={styles.container}>
      {RIDER_JOB_STATUSES.map((status, index) => {
        const done = index < currentIndex;
        const current = index === currentIndex;
        const last = index === RIDER_JOB_STATUSES.length - 1;
        return (
          <View key={status} style={styles.step}>
            <View style={styles.col}>
              <View style={[styles.circle, done && styles.circleDone, current && styles.circleCurrent]}>
                {done ? <Ionicons name={icons.check} size={14} color={colors.white} /> : null}
                {current ? <View style={styles.dot} /> : null}
              </View>
              <Text
                style={[
                  styles.label,
                  (done || current) && styles.labelActive,
                  current && styles.labelCurrent,
                ]}
                numberOfLines={1}
              >
                {ORDER_STATUS_LABELS[status]}
              </Text>
            </View>
            {!last ? <View style={[styles.line, done && styles.lineDone]} /> : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: spacing.md },
  step: { flex: 1, flexDirection: 'row', alignItems: 'flex-start' },
  col: { alignItems: 'center', width: '100%' },
  circle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleDone: { backgroundColor: colors.green, borderColor: colors.green },
  circleCurrent: { borderColor: colors.orange, backgroundColor: colors.white },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.orange },
  label: { marginTop: spacing.xs, fontSize: 11, color: colors.muted, textAlign: 'center' },
  labelActive: { color: colors.charcoal, fontWeight: '600' },
  labelCurrent: { color: colors.orange },
  line: {
    position: 'absolute',
    top: 13,
    left: '55%',
    right: -4,
    height: 2,
    backgroundColor: colors.border,
  },
  lineDone: { backgroundColor: colors.green },
});
