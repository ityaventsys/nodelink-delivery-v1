import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, radius, typography, icons } from '../lib/theme';
import { stepIndex } from '../lib/onboarding/steps';

const VISIBLE = [
  { key: 'phone', label: 'Phone', completeAt: 'phone_verified' },
  { key: 'identity', label: 'Identity', completeAt: 'identity' },
  { key: 'vehicle', label: 'Vehicle', completeAt: 'vehicle' },
  { key: 'guarantor', label: 'Guarantor', completeAt: 'guarantor' },
  { key: 'payout', label: 'Payout', completeAt: 'payout' },
  { key: 'documents', label: 'Docs', completeAt: 'documents' },
  { key: 'pin', label: 'PIN', completeAt: 'pin_created' },
];

export function OnboardingProgress({ currentStep, onBack }) {
  const accountIdx = Math.max(0, Math.min(stepIndex(currentStep), VISIBLE.length - 1));
  const current = VISIBLE[accountIdx];
  const progress = ((accountIdx + 1) / VISIBLE.length) * 100;

  return (
    <View style={styles.wrap}>
      <View style={styles.meta}>
        {onBack ? (
          <Pressable
            onPress={onBack}
            hitSlop={8}
            style={styles.backBtn}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Ionicons name="chevron-back" size={18} color={colors.charcoal} />
          </Pressable>
        ) : null}
        <Text style={[styles.eyebrow, onBack && styles.eyebrowShifted]}>Rider application</Text>
        <Text style={styles.count}>
          Step {accountIdx + 1} of {VISIBLE.length}
        </Text>
      </View>

      <View style={styles.segments}>
        {VISIBLE.map((step, i) => {
          const done = i < accountIdx;
          const active = i === accountIdx;
          return (
            <View
              key={step.key}
              style={[
                styles.segment,
                done && styles.segmentDone,
                active && styles.segmentActive,
              ]}
            />
          );
        })}
      </View>

      <View style={styles.currentRow}>
        <View style={styles.currentBadge}>
          {accountIdx > 0 ? (
            <Ionicons name={icons.check} size={12} color={colors.green} />
          ) : null}
          <Text style={styles.current}>{current.label}</Text>
        </View>
        <Text style={styles.pct}>{Math.round(progress)}%</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    backgroundColor: colors.white,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  meta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.sm,
    backgroundColor: colors.surface,
  },
  eyebrow: { color: colors.charcoal, ...typography.bodyStrong, fontSize: 14 },
  eyebrowShifted: { flex: 1 },
  count: { color: colors.muted, ...typography.micro },
  segments: {
    flexDirection: 'row',
    gap: 4,
    marginTop: spacing.sm,
  },
  segment: {
    flex: 1,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.surface,
  },
  segmentDone: { backgroundColor: colors.green },
  segmentActive: { backgroundColor: colors.green },
  currentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.sm,
  },
  currentBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.softGreen,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.full,
  },
  current: { color: colors.green, ...typography.micro, fontWeight: '700' },
  pct: { color: colors.muted, ...typography.micro },
});
