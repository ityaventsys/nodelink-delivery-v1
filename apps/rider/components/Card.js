import React from 'react';
import { View, StyleSheet } from 'react-native';
import { colors, spacing, radius } from '../lib/theme';

/**
 * @param {'solid'|'soft'|'outline'} [variant]
 * Default solid — no grey drop shadow on white cards.
 */
export function Card({ children, style, variant = 'solid' }) {
  return <View style={[styles.base, styles[variant], style]}>{children}</View>;
}

const styles = StyleSheet.create({
  base: {
    borderRadius: radius.lg,
    padding: spacing.lg,
  },
  solid: {
    backgroundColor: colors.white,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  outline: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: colors.border,
  },
  soft: {
    backgroundColor: colors.softGreen,
    borderWidth: 0,
  },
  // keep elevated name as alias without heavy shadow
  elevated: {
    backgroundColor: colors.white,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
});
