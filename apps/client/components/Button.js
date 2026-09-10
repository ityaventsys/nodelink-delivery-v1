import { Pressable, Text, View, StyleSheet, ActivityIndicator } from 'react-native';
import { colors, radius } from '@nodelink/shared';
import Icon from './Icon';

export default function Button({
  label,
  icon, // optional Icon name (see components/Icon.js) — renders before the label, or alone if no label
  onPress,
  variant = 'primary',
  disabled = false,
  loading = false,
}) {
  const bg =
    variant === 'primary' ? colors.green : variant === 'accent' ? colors.orange : colors.white;
  const fg = variant === 'ghost' ? colors.charcoal : variant === 'accent' ? colors.white : colors.white;
  const border = variant === 'ghost' ? colors.border : 'transparent';

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.base,
        { backgroundColor: bg, borderColor: border, opacity: disabled ? 0.4 : pressed ? 0.85 : 1 },
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <View style={styles.content}>
          {icon ? <Icon name={icon} size={20} color={fg} /> : null}
          {label ? <Text style={[styles.label, { color: fg }]}>{label}</Text> : null}
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 56,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    borderWidth: 1,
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
