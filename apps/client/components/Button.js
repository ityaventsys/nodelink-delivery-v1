import { Pressable, Text, View, StyleSheet, ActivityIndicator } from 'react-native';
import { colors, radius, elevation } from '../lib/theme';
import Icon from './Icon';

export default function Button({
  label,
  icon,
  onPress,
  variant = 'primary',
  disabled = false,
  loading = false,
  style,
}) {
  const isPrimary = variant === 'primary';
  const isAccent = variant === 'accent';
  const isGhost = variant === 'ghost';
  const isSecondary = variant === 'secondary';

  const bg = isPrimary
    ? colors.green
    : isAccent
    ? colors.orange
    : isSecondary
    ? colors.softGreen
    : colors.white;

  const fg = isGhost
    ? colors.charcoal
    : isSecondary
    ? colors.green
    : colors.white;

  const borderColor = isGhost ? colors.border : isSecondary ? 'transparent' : 'transparent';

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.base,
        isPrimary && styles.elevatedBtn,
        isAccent && styles.elevatedBtn,
        {
          backgroundColor: bg,
          borderColor,
          opacity: disabled ? 0.45 : pressed ? 0.88 : 1,
          transform: [{ scale: pressed && !disabled && !loading ? 0.985 : 1 }],
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} size="small" />
      ) : (
        <View style={styles.content}>
          {icon ? <Icon name={icon} size={18} color={fg} /> : null}
          {label ? <Text style={[styles.label, { color: fg }]}>{label}</Text> : null}
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 54,
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    borderWidth: 1,
  },
  elevatedBtn: {
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  label: {
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
});
