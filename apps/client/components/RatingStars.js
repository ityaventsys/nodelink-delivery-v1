import { View, Text, Pressable, StyleSheet } from 'react-native';
import { colors } from '@nodelink/shared';
import Icon from './Icon';

// 5-star display. Pass `onChange` to make it a tap-to-rate input (whole
// stars, 1–5) — the numeric value is then hidden. Without it, it's the
// read-only display used for scores (`rating` may be fractional).
export default function RatingStars({ rating = 0, size = 18, onChange, disabled }) {
  const interactive = typeof onChange === 'function';
  const rounded = Math.round(rating);
  return (
    <View style={styles.row}>
      <View style={[styles.stars, interactive && styles.starsInteractive]}>
        {[1, 2, 3, 4, 5].map((i) => {
          const icon = (
            <Icon name={i <= rounded ? 'star' : 'star-outline'} size={size} color={colors.orange} />
          );
          return interactive ? (
            <Pressable
              key={i}
              onPress={() => onChange(i)}
              disabled={disabled}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={`${i} star${i > 1 ? 's' : ''}`}
            >
              {icon}
            </Pressable>
          ) : (
            <View key={i}>{icon}</View>
          );
        })}
      </View>
      {interactive ? null : <Text style={styles.value}>{Number(rating).toFixed(1)}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  stars: { flexDirection: 'row', gap: 2 },
  starsInteractive: { gap: 8 },
  value: { color: colors.charcoal, fontSize: 15, fontWeight: '600' },
});
