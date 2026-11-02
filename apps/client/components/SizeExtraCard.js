import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius } from '../lib/theme';
import { supabase } from '../lib/supabaseClient';
import { isHostHandled } from '../lib/interstate';

// Standard re-weigh (portal 0177), on Track. The host (interstate) or the van
// driver (in-state) weighed the parcel; at 20% or more over what was booked
// the sender owes the difference and the parcel is held until it's settled.
// Renders nothing until the parcel has been re-weighed with a charge.

const naira = (kobo) => `₦${Math.round((Number(kobo) || 0) / 100).toLocaleString('en-NG')}`;
const kg = (v) => `${Number(v).toLocaleString('en-NG', { maximumFractionDigits: 1 })} kg`;

const ACCEPT_HINTS = {
  not_found: 'This order could not be found.',
  no_extra: 'There is no extra charge on this order any more.',
  order_closed: 'This order is closed, so the extra can no longer be accepted.',
  pay_at_host: 'Pay the extra in cash at the host.',
  pay_by_card: 'This order was paid by card, so the extra must be paid by card too. Card payments are not open yet. Please contact support.',
};

/** @param {{ order: object, onUpdated?: (fields: object) => void }} props */
export default function SizeExtraCard({ order, onUpdated }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const status = order?.size_extra_status;
  if (!order || !['owed', 'accepted', 'paid'].includes(status) || !(order.size_extra_kobo > 0)) return null;

  const atHost = isHostHandled(order);
  const measured = order.verified_chargeable_kg ?? order.verified_weight_kg;
  const booked = order.chargeable_kg ?? order.package_weight_kg;
  const who = atHost ? 'The host' : 'The driver';
  const weighLine =
    measured != null && booked != null
      ? `${who} weighed your parcel: ${kg(measured)} (you entered ${kg(booked)}).`
      : `${who} weighed your parcel.`;

  const accept = async () => {
    setBusy(true);
    setError('');
    const { data, error: rpcError } = await supabase.rpc('customer_accept_size_extra', { p_order_id: order.id });
    setBusy(false);
    if (rpcError) {
      setError(ACCEPT_HINTS[rpcError.hint] || rpcError.message || 'Could not accept the extra. Try again.');
      return;
    }
    const row = Array.isArray(data) ? data[0] : data;
    if (row && onUpdated) {
      onUpdated({
        size_extra_status: row.size_extra_status,
        size_extra_paid_via: row.size_extra_paid_via,
        price_kobo: row.price_kobo,
        amount_to_collect_kobo: row.amount_to_collect_kobo,
      });
    }
  };

  if (status !== 'owed') {
    return (
      <View style={[styles.card, styles.cardDone]}>
        <Ionicons name="checkmark-circle" size={18} color="#059669" />
        <Text style={styles.doneText}>
          {weighLine} The extra {naira(order.size_extra_kobo)} was{' '}
          {status === 'paid' ? 'paid' : 'added to your order'}.
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Ionicons name="scale-outline" size={18} color={colors.orange} />
        <Text style={styles.title}>{atHost ? 'Held at the host: extra charge to pay' : 'Extra charge to accept'}</Text>
      </View>
      <Text style={styles.body}>
        {weighLine} That's 20% or more over, so the difference is{' '}
        <Text style={styles.amount}>{naira(order.size_extra_kobo)}</Text>.
      </Text>
      {atHost ? (
        <Text style={styles.body}>
          Pay {naira(order.size_extra_kobo)} in cash at the host. Your parcel leaves once it's paid.
        </Text>
      ) : (
        <>
          <Text style={styles.body}>
            {order.payment_method === 'cash'
              ? `Accept to add it to your order. The driver collects it with the rest, ${naira(
                  (Number(order.amount_to_collect_kobo) || Number(order.price_kobo) || 0) + Number(order.size_extra_kobo)
                )} in total.`
              : 'Accept to add it to your order. The driver can only pick up your parcel once you accept.'}
          </Text>
          <Pressable
            onPress={accept}
            disabled={busy}
            style={({ pressed }) => [styles.button, (pressed || busy) && { opacity: 0.8 }]}
            accessibilityRole="button"
          >
            {busy ? (
              <ActivityIndicator color="#FFFFFF" size="small" />
            ) : (
              <Text style={styles.buttonText}>Accept {naira(order.size_extra_kobo)} extra</Text>
            )}
          </Pressable>
          <Text style={styles.small}>Don't agree? You can cancel the order instead.</Text>
        </>
      )}
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFF7ED',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: '#FED7AA',
    padding: 14,
    marginBottom: 14,
    gap: 8,
  },
  cardDone: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#F0FDF4',
    borderColor: '#BBF7D0',
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, color: colors.charcoal, fontSize: 15, fontWeight: '800' },
  body: { color: colors.charcoal, fontSize: 13, lineHeight: 19 },
  amount: { fontWeight: '800' },
  doneText: { flex: 1, color: '#166534', fontSize: 13, lineHeight: 19, fontWeight: '600' },
  button: {
    marginTop: 4,
    backgroundColor: colors.green,
    borderRadius: radius.md,
    paddingVertical: 13,
    alignItems: 'center',
  },
  buttonText: { color: '#FFFFFF', fontWeight: '800', fontSize: 14 },
  small: { color: colors.muted, fontSize: 12, textAlign: 'center' },
  error: { color: '#DC2626', fontSize: 12, fontWeight: '600' },
});
