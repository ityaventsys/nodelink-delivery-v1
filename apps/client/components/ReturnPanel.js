import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius } from '../lib/theme';
import Button from './Button';
import ConfirmModal from './ConfirmModal';
import ReasonModal from './ReasonModal';
import {
  acknowledgeReturn,
  fetchLatestReturn,
  fetchReturnClaim,
  isTripCancelled,
  rejectReturn,
  returnReasonText,
} from '../lib/orderReturns';
import { fetchOrderPaymentProvider, payByCard, useCardPaymentsEnabled } from '../lib/orderPayments';

// Everything the sender sees about a return (portal 0094 / 0095), shown on
// the Track screen:
//   return_status 'in_progress' — the rider is bringing the package back;
//                                 the sender acknowledges or rejects it
//   return_status 'rejected'    — the sender refused it; support steps in
//   status 'returned'           — closed; offers "Send again"
// Renders nothing for an order with no return.

function naira(kobo) {
  if (kobo == null) return '—';
  return '₦' + Math.round(kobo / 100).toLocaleString('en-NG');
}

/**
 * @param {{
 *   order: object,
 *   onChanged?: (patch: object) => void,  // optimistic order patch after an action
 *   onSendAgain?: (order: object) => void,
 * }} props
 */
export default function ReturnPanel({ order, onChanged, onSendAgain }) {
  const orderId = order?.id;
  const returnStatus = order?.return_status ?? null;
  const isReturned = order?.status === 'returned';

  const [ret, setRet] = useState(null);
  const [claim, setClaim] = useState(null);
  const [confirmAck, setConfirmAck] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [paying, setPaying] = useState(false);
  const cardEnabled = useCardPaymentsEnabled();
  const [payNotice, setPayNotice] = useState(null);
  const [paidVia, setPaidVia] = useState(null);

  // The rider's reason / our rejection live in order_returns, the payment
  // claim in order_return_claims. Re-read whenever the return moves on.
  useEffect(() => {
    if (!orderId || (!returnStatus && !isReturned)) {
      setRet(null);
      setClaim(null);
      return;
    }
    let cancelled = false;
    fetchLatestReturn(orderId).then((row) => {
      if (!cancelled) setRet(row);
    });
    if (isReturned) {
      fetchReturnClaim(orderId).then((row) => {
        if (!cancelled) setClaim(row);
      });
    } else {
      setClaim(null);
    }
    return () => {
      cancelled = true;
    };
  }, [orderId, returnStatus, isReturned]);

  // How a cancelled trip's payment goes back depends on how it was paid.
  const needsPaidVia = isTripCancelled(order, ret) && !!order?.customer_paid_at;
  useEffect(() => {
    if (!orderId || !needsPaidVia) {
      setPaidVia(null);
      return;
    }
    let cancelled = false;
    fetchOrderPaymentProvider(orderId).then((provider) => {
      if (!cancelled) setPaidVia(provider);
    });
    return () => {
      cancelled = true;
    };
  }, [orderId, needsPaidVia]);

  if (!order || (!returnStatus && !isReturned)) return null;

  const reason = returnReasonText(ret);
  const price = naira(order.price_kobo);
  const wasRejected = returnStatus === 'rejected';
  // Already paid to NodeLink (card in the app, or POS at the node): nothing
  // is collected at the handover, the return closes as 'prepaid' (0096).
  const alreadyPaid = !!order.customer_paid_at;
  // The rider recorded that the sender paid them in cash up front (portal
  // 0108): the sender is not asked to pay again for the return.
  const paidRiderInCash = !alreadyPaid && order.cash_received_from === 'sender';
  // The rider cancelled the trip himself (portal 0113): the sender pays
  // nothing, and gets back whatever they already paid.
  const tripCancelled = isTripCancelled(order, ret);
  const cancelledMoneyNote = paidRiderInCash
    ? `The rider gives you back the ${price} you paid in cash.`
    : !alreadyPaid
      ? 'You will not be charged.'
      : paidVia === 'pos'
        ? 'Your payment at the NodeLink point will be refunded.'
        : paidVia === 'paystack'
          ? 'Your card payment will be refunded.'
          : 'Your payment will be refunded.';
  // A cancelled trip closes as 'rider_cancelled' even when the sender
  // rejected the package; `status_reason` says it stayed at the pickup point.
  const heldAtPickup = /held at the pickup point/i.test(order.status_reason || '');

  // Pay NodeLink for a won claim (Paystack, purpose 'return_claim').
  async function handlePayClaim() {
    setPaying(true);
    setPayNotice(null);
    const res = await payByCard({ purpose: 'return_claim', orderId });
    setPaying(false);
    if (res.outcome === 'paid') {
      setClaim((c) => (c ? { ...c, paid_at: c.paid_at || new Date().toISOString() } : c));
      return;
    }
    setPayNotice(res.message);
  }

  async function handleAcknowledge() {
    setConfirmAck(false);
    setBusy(true);
    setError(null);
    const res = await acknowledgeReturn(orderId);
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    onChanged?.({
      status: 'returned',
      return_status: null,
      return_settlement: tripCancelled
        ? 'rider_cancelled'
        : wasRejected
          ? 'none'
          : alreadyPaid
            ? 'prepaid'
            : 'cash_trip',
    });
  }

  async function handleReject(text) {
    setBusy(true);
    setError(null);
    const res = await rejectReturn(orderId, text);
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setRejectOpen(false);
    onChanged?.({ return_status: 'rejected' });
  }

  if (isReturned) {
    const paymentDue = claim?.status === 'won' && !claim.paid_at;
    return (
      <View style={styles.card}>
        <View style={styles.headerRow}>
          <Ionicons name="return-up-back" size={18} color={colors.orange} />
          <Text style={styles.title}>Package returned</Text>
        </View>
        <Text style={styles.body}>
          {order.return_settlement === 'rider_cancelled'
            ? heldAtPickup
              ? `Your rider cancelled the trip. The package was not accepted back and is held at the pickup point. ${cancelledMoneyNote}`
              : `Your rider cancelled the trip and you have the package back. ${cancelledMoneyNote}`
            : order.return_settlement === 'cash_trip'
            ? `You have the package back. The return trip was paid to the rider in cash (${price}).`
            : order.return_settlement === 'prepaid'
              ? 'You have the package back. The order was already paid, so nothing more was due.'
              : order.return_settlement === 'none'
              ? 'The package was not accepted back and is held at the pickup point.'
              : 'This order was returned to the sender.'}
        </Text>
        {reason ? (
          <Text style={styles.reason}>
            {tripCancelled ? "Rider's reason" : 'Why it was returned'}: {reason}
          </Text>
        ) : null}

        {paymentDue ? (
          <View style={styles.dueBox}>
            <Text style={styles.dueTitle}>Payment due to NodeLink: {naira(claim.amount_kobo)}</Text>
            <Text style={styles.dueBody}>
              {cardEnabled
                ? 'NodeLink reviewed this return and the delivery fee is owed. Pay by card here (a card charge is added), or on the POS at the node.'
                : 'NodeLink reviewed this return and the delivery fee is owed. Pay it on the POS at the node.'}
            </Text>
            {claim.decision_note ? <Text style={styles.dueBody}>Note: {claim.decision_note}</Text> : null}
            {payNotice ? <Text style={styles.error}>{payNotice}</Text> : null}
            {/* No in-app card payment while it is switched off (portal 0120). */}
            {cardEnabled ? (
              <Button label="Pay now" loading={paying} disabled={paying} onPress={handlePayClaim} style={styles.action} />
            ) : null}
          </View>
        ) : null}

        {onSendAgain ? (
          <Button
            label="Send again"
            icon="refresh"
            variant="secondary"
            onPress={() => onSendAgain(order)}
            style={styles.action}
          />
        ) : null}
      </View>
    );
  }

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <Ionicons
          name={wasRejected ? 'alert-circle' : 'return-up-back'}
          size={18}
          color={colors.orange}
        />
        <Text style={styles.title}>
          {wasRejected
            ? 'You rejected the returned package'
            : tripCancelled
              ? 'Your rider cancelled this trip'
              : 'Your package is being returned'}
        </Text>
      </View>

      {wasRejected ? (
        <>
          <Text style={styles.body}>
            NodeLink support will contact you. The rider is taking the package to the pickup point.
          </Text>
          {ret?.rejection_reason ? <Text style={styles.reason}>Your reason: {ret.rejection_reason}</Text> : null}
        </>
      ) : (
        <>
          <Text style={styles.body}>
            {tripCancelled
              ? 'Your rider cancelled this trip and is bringing the package back. Check it when it arrives, then confirm below.'
              : 'The rider could not complete the delivery and is bringing the package back to the pickup point. Check it when it arrives, then confirm below.'}
          </Text>
          {reason ? <Text style={styles.reason}>Rider's reason: {reason}</Text> : null}
          <View style={styles.cashBox}>
            <Ionicons
              name={tripCancelled || alreadyPaid || paidRiderInCash ? 'checkmark-circle-outline' : 'cash-outline'}
              size={16}
              color={colors.charcoal}
            />
            <Text style={styles.cashText}>
              {tripCancelled
                ? `You will not pay for this delivery. ${paidRiderInCash || alreadyPaid ? cancelledMoneyNote : 'Pay the rider nothing when you receive it.'}`
                : alreadyPaid
                ? 'Already paid. You pay the rider nothing when you receive it.'
                : paidRiderInCash
                  ? `Your rider confirmed you already paid ${price} in cash. You pay nothing more when you receive it.`
                  : `You pay the rider ${price} in cash when you receive it.`}
            </Text>
          </View>
        </>
      )}

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <Button
        label={wasRejected ? 'It is sorted — I have the package' : 'I have received it'}
        loading={busy && !rejectOpen}
        disabled={busy}
        onPress={() => setConfirmAck(true)}
        style={styles.action}
      />
      {!wasRejected ? (
        <Button
          label="Reject the package"
          variant="ghost"
          disabled={busy}
          onPress={() => {
            setError(null);
            setRejectOpen(true);
          }}
        />
      ) : null}

      <ConfirmModal
        visible={confirmAck}
        tone="info"
        title="Confirm you have the package"
        message={
          wasRejected
            ? 'This closes the order as returned.'
            : tripCancelled
              ? `This closes the order as returned. You pay the rider nothing. ${cancelledMoneyNote}`
              : alreadyPaid
              ? 'This closes the order as returned. It is already paid, so you pay the rider nothing.'
              : `This closes the order as returned. You pay the rider ${price} in cash.`
        }
        confirmLabel="I have received it"
        cancelLabel="Not yet"
        onConfirm={handleAcknowledge}
        onCancel={() => setConfirmAck(false)}
      />
      <ReasonModal
        visible={rejectOpen}
        title="Reject the returned package?"
        message="Use this if the package came back opened, damaged or incomplete. NodeLink support will contact you."
        placeholder="e.g. The package was opened"
        required
        confirmLabel="Reject package"
        loading={busy}
        error={rejectOpen ? error : null}
        onConfirm={handleReject}
        onCancel={() => setRejectOpen(false)}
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
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { color: colors.charcoal, fontSize: 15, fontWeight: '800', flex: 1 },
  body: { color: '#475569', fontSize: 13, lineHeight: 19, marginTop: 6 },
  reason: { color: colors.charcoal, fontSize: 13, fontWeight: '600', lineHeight: 19, marginTop: 8 },
  cashBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.white,
    borderRadius: radius.md,
    padding: 10,
    marginTop: 10,
  },
  cashText: { color: colors.charcoal, fontSize: 13, fontWeight: '700', flex: 1 },
  dueBox: { backgroundColor: colors.white, borderRadius: radius.md, padding: 10, marginTop: 10 },
  dueTitle: { color: colors.charcoal, fontSize: 14, fontWeight: '800' },
  dueBody: { color: '#475569', fontSize: 13, lineHeight: 19, marginTop: 4 },
  error: { color: colors.danger, fontSize: 13, fontWeight: '600', marginTop: 10 },
  action: { marginTop: 12 },
});
