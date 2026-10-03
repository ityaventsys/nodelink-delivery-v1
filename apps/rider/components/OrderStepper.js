import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../lib/theme';

const MILESTONES = [
  { key: 'assigned', label: 'Accepted' },
  { key: 'picked_up', label: 'Picked Up' },
  { key: 'in_transit', label: 'In Transit' },
  { key: 'delivered', label: 'Delivered' },
];

export function OrderStepper({ currentStatus, style }) {
  // A milestone is ticked as soon as the order REACHES that status; the dot
  // sits on the next one the rider is working towards.
  const reachedIndex = MILESTONES.findIndex((m) => m.key === currentStatus);
  const currentIndex = (reachedIndex === -1 ? 0 : reachedIndex) + 1;

  return (
    <View style={[styles.container, style]}>
      {MILESTONES.map((step, index) => {
        const done = index < currentIndex;
        const current = index === currentIndex;
        const last = index === MILESTONES.length - 1;
        return (
          <View key={step.key} style={styles.step}>
            <View style={styles.col}>
              <View style={[styles.circle, done && styles.circleDone, current && styles.circleCurrent]}>
                {done ? <Ionicons name="checkmark" size={13} color="#FFFFFF" /> : null}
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
                {step.label}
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
  container: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 8,
  },
  step: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  col: {
    alignItems: 'center',
    width: '100%',
  },
  circle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleDone: {
    backgroundColor: '#10B981',
    borderColor: '#10B981',
  },
  circleCurrent: {
    borderColor: colors.orange,
    backgroundColor: '#FFFFFF',
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.orange,
  },
  label: {
    marginTop: 4,
    fontSize: 10,
    fontWeight: '600',
    color: '#94A3B8',
    textAlign: 'center',
  },
  labelActive: {
    color: colors.charcoal,
    fontWeight: '700',
  },
  labelCurrent: {
    color: colors.orange,
    fontWeight: '700',
  },
  line: {
    position: 'absolute',
    top: 10,
    left: '55%',
    right: -4,
    height: 2,
    backgroundColor: '#E2E8F0',
  },
  lineDone: {
    backgroundColor: '#10B981',
  },
});

