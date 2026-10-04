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
  rejectReturn,
  returnReasonText,
} from '../lib/orderReturns';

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

  if (!order || (!returnStatus && !isReturned)) return null;

  const reason = returnReasonText(ret);
  const price = naira(order.price_kobo);
  const wasRejected = returnStatus === 'rejected';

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
      return_settlement: wasRejected ? 'none' : 'cash_trip',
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
          {order.return_settlement === 'cash_trip'
            ? `You have the package back. The return trip was paid to the rider in cash (${price}).`
            : order.return_settlement === 'none'
              ? 'The package was not accepted back and is held at the pickup point.'
              : 'This order was returned to the sender.'}
        </Text>
        {reason ? <Text style={styles.reason}>Why it was returned: {reason}</Text> : null}

        {paymentDue ? (
          <View style={styles.dueBox}>
            <Text style={styles.dueTitle}>Payment due to NodeLink: {naira(claim.amount_kobo)}</Text>
            <Text style={styles.dueBody}>
              NodeLink reviewed this return and the delivery fee is owed. Our team will contact you to arrange
              payment.
            </Text>
            {claim.decision_note ? <Text style={styles.dueBody}>Note: {claim.decision_note}</Text> : null}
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
          {wasRejected ? 'You rejected the returned package' : 'Your package is being returned'}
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
            The rider could not complete the delivery and is bringing the package back to the pickup point. Check
            it when it arrives, then confirm below.
          </Text>
          {reason ? <Text style={styles.reason}>Rider's reason: {reason}</Text> : null}
          <View style={styles.cashBox}>
            <Ionicons name="cash-outline" size={16} color={colors.charcoal} />
            <Text style={styles.cashText}>You pay the rider {price} in cash when you receive it.</Text>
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
