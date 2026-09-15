import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, radius, typography } from '../lib/theme';
import { Button } from './Button';

/**
 * Consistent empty / blocked / error state for rider screens.
 */
export function EmptyState({
  icon = 'cube-outline',
  iconColor = colors.muted,
  title,
  body,
  actionLabel,
  onAction,
  actionVariant = 'primary',
  style,
}) {
  return (
    <View style={[styles.wrap, style]}>
      <View style={[styles.iconWrap, { backgroundColor: `${iconColor}14` }]}>
        <Ionicons name={icon} size={28} color={iconColor} />
      </View>
      {title ? <Text style={styles.title}>{title}</Text> : null}
      {body ? <Text style={styles.body}>{body}</Text> : null}
      {actionLabel && onAction ? (
        <Button onPress={onAction} variant={actionVariant} style={styles.cta}>
          {actionLabel}
        </Button>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.lg,
  },
  iconWrap: {
    width: 64,
    height: 64,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  title: {
    ...typography.titleSm,
    color: colors.charcoal,
    textAlign: 'center',
  },
  body: {
    ...typography.body,
    color: colors.muted,
    textAlign: 'center',
    marginTop: spacing.sm,
  },
  cta: {
    width: '100%',
    marginTop: spacing.lg,
  },
});
