import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, Pressable, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius } from '../lib/theme';
import Button from './Button';
import {
  fetchCardFee,
  fetchOrderPayment,
  payByCard,
  refundStatusText,
  setPaymentMethod,
  useCardPaymentsEnabled,
} from '../lib/orderPayments';

// How an order is paid for (portal 0096), on the Track screen:
//   before pickup, cash  — offer "Pay by card instead"
//   before pickup, card  — the charge breakdown and a Pay button (a card trip
//                          must be paid before the rider can pick up)
//   paid by card         — a "Paid by card" line
//   cancelled after pay  — the refund's status
// Renders nothing for a cash order past pickup (the cash banner covers it).

function naira(kobo) {
  if (kobo == null) return '—';
  return '₦' + Math.round(kobo / 100).toLocaleString('en-NG');
}

/**
 * @param {{
 *   order: object,
 *   onChanged?: (patch: object) => void,
 *   autoPay?: boolean,  // open the checkout once, unprompted (card chosen at order creation)
 * }} props
 */
export default function PaymentCard({ order, onChanged, autoPay = false }) {
  const orderId = order?.id;
  const status = order?.status;
  const isCard = order?.payment_method === 'online';
  const paid = !!order?.customer_paid_at;
  const beforePickup = status === 'created' || status === 'assigned';
  const priceKobo = order?.price_kobo ?? null;

  const [feeKobo, setFeeKobo] = useState(null);
  const [payment, setPayment] = useState(null);
  const [busy, setBusy] = useState(null); // 'pay' | 'switch'
  const [notice, setNotice] = useState(null); // { tone: 'ok'|'warn', text }
  const cardEnabled = useCardPaymentsEnabled();

  // Card charge for the breakdown — re-read when the price changes (an
  // "extra for the rider" raises it).
  useEffect(() => {
    if (!isCard || paid || !beforePickup || !priceKobo) return;
    let cancelled = false;
    fetchCardFee(priceKobo).then((fee) => {
      if (!cancelled) setFeeKobo(fee);
    });
    return () => {
      cancelled = true;
    };
  }, [isCard, paid, beforePickup, priceKobo]);

  // Refund status only matters once a paid order is cancelled.
  useEffect(() => {
    if (!orderId || !paid || status !== 'cancelled') {
      setPayment(null);
      return;
    }
    let cancelled = false;
    fetchOrderPayment(orderId).then((row) => {
      if (!cancelled) setPayment(row);
    });
    return () => {
      cancelled = true;
    };
  }, [orderId, paid, status]);

  useEffect(() => {
    setNotice(null);
  }, [orderId]);

  // Card was chosen on the confirm screen: go straight to the checkout, once.
  const autoPaidRef = useRef(false);
  useEffect(() => {
    if (!autoPay || autoPaidRef.current || !orderId || !isCard || paid || !beforePickup) return;
    autoPaidRef.current = true;
    handlePay();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoPay, orderId, isCard, paid, beforePickup]);

  if (!order) return null;

  async function handleSwitch(method) {
    setBusy('switch');
    setNotice(null);
    const res = await setPaymentMethod(orderId, method);
    setBusy(null);
    if (!res.ok) {
      setNotice({ tone: 'warn', text: res.error });
      return;
    }
    onChanged?.({ payment_method: method });
  }

  async function handlePay() {
    setBusy('pay');
    setNotice(null);
    const res = await payByCard({ purpose: 'order', orderId });
    setBusy(null);
    if (res.outcome === 'paid') {
      // Realtime delivers the real timestamp; this just flips the card now.
      onChanged?.({ customer_paid_at: order.customer_paid_at || new Date().toISOString() });
      return;
    }
    setNotice({ tone: res.outcome === 'refund' ? 'ok' : 'warn', text: res.message });
  }

  if (paid) {
    const refund = status === 'cancelled' ? refundStatusText(payment) : null;
    return (
      <View style={[styles.card, styles.cardPaid]}>
        <View style={styles.headerRow}>
          <Ionicons name="checkmark-circle" size={18} color={colors.green} />
          <Text style={styles.title}>Paid by card</Text>
        </View>
        {refund ? <Text style={styles.body}>{refund}</Text> : null}
      </View>
    );
  }

  if (!beforePickup) return null;

  if (!isCard) {
    // Nothing to offer while card payments are switched off (portal 0120).
    if (!cardEnabled) return null;
    return (
      <View style={styles.switchRow}>
        <Pressable
          onPress={() => handleSwitch('online')}
          disabled={busy != null}
          accessibilityRole="button"
          hitSlop={8}
          style={styles.switchPress}
        >
          {busy === 'switch' ? (
            <ActivityIndicator size="small" color={colors.green} />
          ) : (
            <>
              <Ionicons name="card-outline" size={16} color={colors.green} />
              <Text style={styles.switchText}>Pay by card instead</Text>
            </>
          )}
        </Pressable>
        {notice ? <Text style={styles.notice}>{notice.text}</Text> : null}
      </View>
    );
  }

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <Ionicons name="card-outline" size={18} color={colors.orange} />
        <Text style={styles.title}>Card payment — not paid yet</Text>
      </View>
      <Text style={styles.body}>
        Pay before the rider collects the package. The rider can't pick it up until it is paid.
      </Text>
      {priceKobo != null ? (
        <Text style={styles.breakdown}>
          {feeKobo != null
            ? `Delivery ${naira(priceKobo)} + card charge ${naira(feeKobo)} = ${naira(priceKobo + feeKobo)}`
            : `Delivery ${naira(priceKobo)} + card charge`}
        </Text>
      ) : null}

      {notice ? (
        <Text style={[styles.notice, notice.tone === 'ok' && styles.noticeOk]}>{notice.text}</Text>
      ) : null}

      <Button
        label={feeKobo != null && priceKobo != null ? `Pay ${naira(priceKobo + feeKobo)}` : 'Pay now'}
        loading={busy === 'pay'}
        disabled={busy != null}
        onPress={handlePay}
        style={styles.action}
      />
      <Button
        label="Pay cash on delivery instead"
        variant="ghost"
        loading={busy === 'switch'}
        disabled={busy != null}
        onPress={() => handleSwitch('cash')}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.softOrange,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: '#FED7AA',
    padding: 14,
    marginBottom: 14,
    gap: 2,
  },
  cardPaid: { backgroundColor: colors.softGreen, borderColor: '#A7F3D0' },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { color: colors.charcoal, fontSize: 15, fontWeight: '800', flex: 1 },
  body: { color: '#475569', fontSize: 13, lineHeight: 19, marginTop: 6 },
  breakdown: { color: colors.charcoal, fontSize: 14, fontWeight: '700', marginTop: 10 },
  notice: { color: colors.danger, fontSize: 13, fontWeight: '600', marginTop: 8 },
  noticeOk: { color: colors.charcoal },
  action: { marginTop: 12, marginBottom: 8 },
  switchRow: { marginBottom: 14 },
  switchPress: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingVertical: 4 },
  switchText: { color: colors.green, fontSize: 13, fontWeight: '700' },
});
