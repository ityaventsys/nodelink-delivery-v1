import { View, Text, StyleSheet } from 'react-native';
import { colors } from '@nodelink/shared';
import Icon from './Icon';

// Read-only 5-star display — there's no customer-facing rating editor (the
// portal writes clients.rating, the customer's app never does, see
// DEVELOPMENT.md → "Business address + customer rating").
export default function RatingStars({ rating, size = 18 }) {
  const rounded = Math.round(rating);
  return (
    <View style={styles.row}>
      <View style={styles.stars}>
        {[1, 2, 3, 4, 5].map((i) => (
          <Icon key={i} name={i <= rounded ? 'star' : 'star-outline'} size={size} color={colors.orange} />
        ))}
      </View>
      <Text style={styles.value}>{rating.toFixed(1)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  stars: { flexDirection: 'row', gap: 2 },
  value: { color: colors.charcoal, fontSize: 15, fontWeight: '600' },
});
