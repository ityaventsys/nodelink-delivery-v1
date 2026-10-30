import { memo, useEffect, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius } from '../lib/theme';
import { supabase } from '../lib/supabaseClient';

function formatPhone(phone) {
  if (!phone) return null;
  const digits = String(phone).replace(/\D/g, '');
  if (digits.startsWith('234') && digits.length === 13) return `0${digits.slice(3)}`;
  return phone;
}

/**
 * A web order held until the pickup node's agent phones the sender (portal
 * 0137). No rider list and no matching switch: both are refused until the
 * agent confirms, and Realtime then moves the order to automatic matching.
 */
function ConfirmingOrderCard({ order }) {
  const [phone, setPhone] = useState(null);

  useEffect(() => {
    let cancelled = false;
    supabase.auth.getSession().then(({ data }) => {
      if (!cancelled) setPhone(formatPhone(data?.session?.user?.phone));
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.iconWrap}>
          <Ionicons name="call" size={18} color={colors.green} />
        </View>
        <View style={styles.flex}>
          <Text style={styles.title}>Confirming your order</Text>
          {order?.source === 'web' ? <Text style={styles.sub}>Booked on the web</Text> : null}
        </View>
      </View>
      <Text style={styles.body}>
        {`NodeLink will call you shortly${phone ? ` on ${phone}` : ''} to confirm this order. Once confirmed, we find you a rider.`}
      </Text>
    </View>
  );
}

export default memo(ConfirmingOrderCard);

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 14,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#F0FDF4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex: { flex: 1 },
  title: { color: colors.charcoal, fontSize: 16, fontWeight: '800' },
  sub: { color: colors.muted, fontSize: 12, marginTop: 2 },
  body: { color: colors.charcoal, fontSize: 14, lineHeight: 20, marginTop: 10 },
});
