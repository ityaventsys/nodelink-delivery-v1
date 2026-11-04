import React, { useEffect } from 'react';
import {
  TouchableOpacity,
  Text,
  StyleSheet,
  ActivityIndicator,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { colors, spacing, radius, typography } from '../lib/theme';

const VARIANTS = {
  primary: {
    bg: colors.green,
    fg: colors.white,
    border: colors.green,
    disabledBg: colors.border,
    disabledFg: colors.muted,
    shadowed: false,
  },
  orange: {
    bg: colors.orange,
    fg: colors.white,
    border: colors.orange,
    disabledBg: colors.border,
    disabledFg: colors.muted,
    shadowed: false,
  },
  blue: {
    bg: colors.blue,
    fg: colors.white,
    border: colors.blue,
    disabledBg: colors.border,
    disabledFg: colors.muted,
    shadowed: false,
  },
  slate: {
    bg: '#334155',
    fg: colors.white,
    border: '#334155',
    disabledBg: colors.border,
    disabledFg: colors.muted,
    shadowed: false,
  },
  soft: {
    bg: colors.softGreen,
    fg: colors.green,
    border: 'transparent',
    disabledBg: colors.surface,
    disabledFg: colors.muted,
    shadowed: false,
  },
  ghost: {
    bg: colors.white,
    fg: colors.charcoal,
    border: colors.border,
    disabledBg: colors.white,
    disabledFg: colors.muted,
    shadowed: false,
  },
  danger: {
    bg: colors.white,
    fg: colors.danger,
    border: colors.danger,
    disabledBg: colors.white,
    disabledFg: colors.muted,
    shadowed: false,
  },
};

const SIZES = {
  sm: { minHeight: 40, paddingHorizontal: 14, label: { fontSize: 14, fontWeight: '600' } },
  md: { minHeight: 46, paddingHorizontal: 18, label: { fontSize: 15, fontWeight: '600' } },
  lg: { minHeight: 50, paddingHorizontal: 20, label: { fontSize: 16, fontWeight: '700' } },
};

/**
 * @param {boolean} [block] - stretch to parent width; default false (content-sized)
 */
export function Button({
  children,
  onPress,
  variant = 'primary',
  size = 'md',
  disabled = false,
  loading = false,
  icon = null,
  iconPosition = 'left',
  haptic = true,
  block = false,
  style,
}) {
  const isDisabled = disabled || loading;
  // A loading button keeps its normal colours (e.g. white spinner on green)
  // instead of greying out like a disabled one.
  const looksDisabled = disabled && !loading;
  const v = VARIANTS[variant] || VARIANTS.primary;
  const s = SIZES[size] || SIZES.md;
  const fg = looksDisabled ? v.disabledFg : v.fg;
  const bg = looksDisabled ? v.disabledBg : v.bg;
  const border =
    looksDisabled && (variant === 'ghost' || variant === 'danger')
      ? colors.border
      : looksDisabled
        ? v.disabledBg
        : v.border;

  const handlePress = () => {
    if (isDisabled || !onPress) return;
    if (haptic) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }
    onPress();
  };

  // `Remit ({amount})` arrives as an array of strings — still a text label,
  // and bare strings outside <Text> crash the screen.
  const isTextPart = (c) => typeof c === 'string' || typeof c === 'number';
  const isTextLabel = isTextPart(children) || (Array.isArray(children) && children.every(isTextPart));
  const label =
    isTextLabel ? (
      <Text style={[styles.label, s.label, { color: fg }]} numberOfLines={1}>
        {children}
      </Text>
    ) : (
      children
    );

  return (
    <TouchableOpacity
      onPress={handlePress}
      disabled={isDisabled}
      activeOpacity={0.82}
      style={[
        styles.base,
        {
          minHeight: s.minHeight,
          paddingHorizontal: s.paddingHorizontal,
          backgroundColor: bg,
          borderColor: border,
          alignSelf: block ? 'stretch' : 'auto',
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <View style={styles.row}>
          {icon && iconPosition === 'left' ? <View style={styles.iconLeft}>{icon}</View> : null}
          {label}
          {icon && iconPosition === 'right' ? <View style={styles.iconRight}>{icon}</View> : null}
        </View>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  base: {
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    textAlign: 'center',
  },
  iconLeft: { marginRight: 6 },
  iconRight: { marginLeft: 6 },
});
