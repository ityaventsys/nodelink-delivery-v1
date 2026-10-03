import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius } from '../lib/theme';
import DotLoader from './DotLoader';
import { usePendingOrders, pendingOrderCopy } from '../lib/pendingOrders';

/**
 * Home-screen prompt for an order that still has no rider committed: says
 * what it's waiting on and sends the customer back to the tracking screen.
 * Renders nothing when every order is under way.
 */
export default function PendingOrderCard({ style }) {
  const router = useRouter();
  const pending = usePendingOrders();
  const order = pending[0];
  if (!order) return null;

  const { title, body } = pendingOrderCopy(order);
  const more = pending.length - 1;

  return (
    <Pressable
      style={({ pressed }) => [styles.card, pressed && styles.pressed, style]}
      onPress={() => router.push({ pathname: '/(main)/track-order', params: { orderId: order.id } })}
      accessibilityRole="button"
      accessibilityLabel={`${title}. Open tracking.`}
    >
      <View style={styles.head}>
        <DotLoader color="#B45309" size={6} />
        <Text style={styles.kicker}>ORDER WAITING FOR A RIDER</Text>
      </View>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.body}>{body}</Text>
      {more > 0 ? (
        <Text style={styles.more}>
          +{more} more order{more === 1 ? '' : 's'} waiting
        </Text>
      ) : null}
      <View style={styles.cta}>
        <Text style={styles.ctaText}>Return to tracking</Text>
        <Ionicons name="arrow-forward" size={15} color="#FFFFFF" />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
    borderWidth: 1,
    borderRadius: radius.md,
    padding: 14,
    marginBottom: 16,
  },
  pressed: { opacity: 0.85 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  kicker: { fontSize: 10.5, fontWeight: '800', color: '#B45309', letterSpacing: 0.5 },
  title: { fontSize: 15, fontWeight: '800', color: colors.charcoal },
  body: { fontSize: 12.5, fontWeight: '500', color: '#78350F', marginTop: 3, lineHeight: 17 },
  more: { fontSize: 11.5, fontWeight: '700', color: '#B45309', marginTop: 6 },
  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    marginTop: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.full,
    backgroundColor: '#B45309',
  },
  ctaText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
});
