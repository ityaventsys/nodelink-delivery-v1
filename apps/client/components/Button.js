import { Pressable, Text, StyleSheet, ActivityIndicator } from 'react-native';
import { colors, radius } from '@nodelink/shared';

export default function Button({
  label,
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
        <Text style={[styles.label, { color: fg }]}>{label}</Text>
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
  label: {
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
});