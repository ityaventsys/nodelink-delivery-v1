import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius } from '../lib/theme';
import { fetchCashShortfall } from '../lib/orderCashShortfall';

// What the sender sees when the rider reports being paid short on a delivered
// cash order (portal 0108), shown on the Track screen. Renders nothing for an
// order with no report, or one NodeLink did not accept.

function naira(kobo) {
  if (kobo == null) return '—';
  return '₦' + Math.round(kobo / 100).toLocaleString('en-NG');
}

/** @param {{ order: object }} props */
export default function CashShortfallPanel({ order }) {
  const orderId = order?.id;
  const applies = order?.status === 'delivered' && order?.payment_method === 'cash';
  const [report, setReport] = useState(null);

  // Re-read when the order row changes: the report and its decision arrive
  // with a push, and the screen reloads its orders when it regains focus.
  useEffect(() => {
    if (!orderId || !applies) {
      setReport(null);
      return undefined;
    }
    let cancelled = false;
    fetchCashShortfall(orderId).then((row) => {
      if (!cancelled) setReport(row);
    });
    return () => {
      cancelled = true;
    };
  }, [orderId, applies, order?.updated_at]);

  if (!applies || !report || report.status === 'rejected') return null;

  const upheld = report.status === 'upheld';
  const paid = upheld && !!report.paid_at;

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <Ionicons
          name={paid ? 'checkmark-circle' : upheld ? 'alert-circle' : 'time'}
          size={18}
          color={paid ? colors.green : colors.orange}
        />
        <Text style={styles.title}>
          {paid
            ? 'Delivery fee settled'
            : upheld
              ? `Payment due to NodeLink: ${naira(report.amount_kobo)}`
              : 'The rider reported an unpaid delivery fee'}
        </Text>
      </View>
      <Text style={styles.body}>
        {paid
          ? `NodeLink has recorded your payment of ${naira(report.amount_kobo)} for this order. Nothing more is due.`
          : upheld
            ? 'NodeLink reviewed the rider\'s report and this part of the delivery fee is owed. It is paid to NodeLink directly, not in the app. Contact NodeLink support to pay it.'
            : `The rider says ${naira(report.shortfall_kobo)} of the ${naira(
                report.expected_kobo
              )} delivery fee was not paid. NodeLink is reviewing it. If that is not right, contact support.`}
      </Text>
      {upheld && report.decision_note ? <Text style={styles.note}>Note: {report.decision_note}</Text> : null}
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
  body: { fontSize: 13, color: '#475569', lineHeight: 19, marginTop: 6 },
  note: { fontSize: 13, color: '#334155', fontWeight: '600', marginTop: 6 },
});
