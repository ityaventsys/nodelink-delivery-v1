import { useCallback, useState } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius } from '../lib/theme';
import { fetchRatingState } from '../lib/ratings';

// "Rate your rider" entry point for a delivered order — the fallback for a
// missed/dismissed push. One state RPC per mount/focus (never per list row).
// Renders nothing unless the order can be rated, so it never nags. Refetches
// on focus so it disappears after the rating screen sends a rating.
export default function RateRiderPrompt({ orderId }) {
  const router = useRouter();
  const [state, setState] = useState(null);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      fetchRatingState(orderId).then(({ data }) => {
        if (!cancelled) setState(data);
      });
      return () => {
        cancelled = true;
      };
    }, [orderId])
  );

  if (!state?.can_rate) return null;

  return (
    <Pressable
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
      onPress={() => router.push({ pathname: '/(main)/rate-order', params: { orderId } })}
    >
      <View style={styles.icon}>
        <Ionicons name="star" size={20} color="#F59E0B" />
      </View>
      <View style={styles.text}>
        <Text style={styles.title}>Rate your rider</Text>
        <Text style={styles.sub} numberOfLines={1}>
          How was your delivery{state.rider_name ? ` with ${state.rider_name}` : ''}?
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.subtle} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    marginHorizontal: 16,
    marginTop: 12,
  },
  pressed: { backgroundColor: '#F8FAFC' },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { flex: 1 },
  title: { color: colors.charcoal, fontSize: 15, fontWeight: '700' },
  sub: { color: colors.muted, fontSize: 13, marginTop: 2 },
});
