import React, { useEffect, useState } from 'react';
import { View, Text, TextInput, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Button } from './Button';
import { formatNaira } from '../lib/payments';
import {
  SHORTFALL_NOTE_MIN_CHARS,
  SHORTFALL_WINDOW_MS,
  fetchAmountToCollect,
  reportCashShortfall,
} from '../lib/cashShortfall';

// Report for a delivered cash order the rider was not paid in full for
// (portal 0108), and where that report stands. One per order, within 24 hours
// of delivery; an admin decides it.

const MAX_CHARS = 1000;

/** True while a delivered trip can still be reported. */
export function canReportShortfall(trip) {
  const deliveredAt = new Date(trip?.delivered_at || trip?.created_at || 0).getTime();
  return Date.now() - deliveredAt < SHORTFALL_WINDOW_MS;
}

/**
 * Renders nothing once the 24 hours have passed with no report.
 * @param {{
 *   trip: object,                        a delivered cash trip
 *   report?: object|null,                its `order_cash_shortfalls` row, if any
 *   onReported?: (report: object) => void,
 * }} props
 */
export function CashShortfallCard({ trip, report, onReported }) {
  const [writing, setWriting] = useState(false);
  const [received, setReceived] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  // Measured against the cash to collect, not the price (portal 0159): a
  // customer discount means the rider was owed less. Read when the form opens.
  const [collectKobo, setCollectKobo] = useState(null);
  useEffect(() => {
    if (!writing || collectKobo != null) return undefined;
    let cancelled = false;
    fetchAmountToCollect(trip?.order_id).then((kobo) => {
      if (!cancelled && kobo != null && kobo > 0) setCollectKobo(kobo);
    });
    return () => {
      cancelled = true;
    };
  }, [writing, collectKobo, trip?.order_id]);
  const priceKobo = collectKobo ?? Math.round(Number(trip?.price_kobo) || 0);

  const handleSubmit = async () => {
    const text = note.trim();
    const naira = Number(received);
    if (received.trim() === '' || !Number.isInteger(naira) || naira < 0 || naira * 100 >= priceKobo) {
      setError(`Enter what you received in whole naira, from 0 up to less than ${formatNaira(priceKobo)}.`);
      return;
    }
    if (text.length < SHORTFALL_NOTE_MIN_CHARS) {
      setError(`Explain what happened in at least ${SHORTFALL_NOTE_MIN_CHARS} characters.`);
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const filed = await reportCashShortfall(trip.order_id, naira * 100, text);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setWriting(false);
      setReceived('');
      setNote('');
      if (onReported) onReported(filed);
    } catch (err) {
      setError(err?.message || 'Could not send the report.');
      // Someone else's view of this order is ahead of ours: reload it.
      if (err?.hint === 'report_exists' && onReported) onReported(null);
    } finally {
      setSubmitting(false);
    }
  };

  if (report) {
    const upheld = report.status === 'upheld';
    const rejected = report.status === 'rejected';
    return (
      <View style={[styles.card, upheld && styles.cardUpheld, rejected && styles.cardRejected]}>
        <View style={styles.headerRow}>
          <Ionicons
            name={upheld ? 'checkmark-circle' : rejected ? 'close-circle' : 'time'}
            size={16}
            color={upheld ? '#059669' : rejected ? '#DC2626' : '#B45309'}
          />
          <Text style={styles.title}>
            {upheld
              ? 'Shortfall report accepted'
              : rejected
              ? 'Shortfall report not accepted'
              : 'Shortfall report under review'}
          </Text>
        </View>
        <Text style={styles.body}>
          {upheld
            ? `${formatNaira(report.rider_amount_kobo || 0)} was credited against your cash balance.`
            : rejected
            ? `The ${formatNaira(report.held_commission_kobo || 0)} commission held during the review is back on your cash debt.`
            : `You reported ${formatNaira(report.shortfall_kobo || 0)} unpaid. NodeLink's ${formatNaira(
                report.held_commission_kobo || 0
              )} commission on it is off your cash debt while an admin reviews it.`}
        </Text>
        {report.decision_note ? <Text style={styles.note}>Admin note: {report.decision_note}</Text> : null}
      </View>
    );
  }

  if (!canReportShortfall(trip)) return null;

  if (!writing) {
    return (
      <Button onPress={() => setWriting(true)} variant="secondary" size="md" block style={styles.openBtn}>
        Not paid in full? Report it
      </Button>
    );
  }

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <Ionicons name="alert-circle" size={16} color="#B45309" />
        <Text style={styles.title}>Report a cash shortfall</Text>
      </View>
      <Text style={styles.body}>
        You had to collect {formatNaira(priceKobo)}. Say how much you were actually paid and what happened. An admin will
        decide, and the sender is told. You can report once, within 24 hours of delivery.
      </Text>

      <Text style={styles.fieldLabel}>Amount you received (₦)</Text>
      <TextInput
        value={received}
        onChangeText={(t) => {
          setReceived(t.replace(/[^\d]/g, ''));
          if (error) setError('');
        }}
        placeholder="0"
        placeholderTextColor="#94A3B8"
        keyboardType="number-pad"
        style={styles.amountInput}
        maxLength={9}
        editable={!submitting}
      />

      <Text style={styles.fieldLabel}>What happened</Text>
      <TextInput
        value={note}
        onChangeText={(t) => {
          setNote(t);
          if (error) setError('');
        }}
        placeholder="e.g. The receiver took the parcel and said the sender should pay."
        placeholderTextColor="#94A3B8"
        style={styles.noteInput}
        multiline
        maxLength={MAX_CHARS}
        editable={!submitting}
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <View style={styles.actions}>
        <Button
          onPress={() => {
            setWriting(false);
            setError('');
          }}
          variant="secondary"
          size="md"
          style={{ flex: 1 }}
          disabled={submitting}
        >
          Cancel
        </Button>
        <Button
          onPress={handleSubmit}
          loading={submitting}
          disabled={submitting}
          variant="primary"
          size="md"
          style={{ flex: 1.4 }}
        >
          Send Report
        </Button>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 12,
    padding: 12,
    marginTop: 10,
  },
  cardUpheld: { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' },
  cardRejected: { backgroundColor: '#FEF2F2', borderColor: '#FECACA' },
  openBtn: { marginTop: 10 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { fontSize: 13, fontWeight: '800', color: '#0F172A' },
  body: { fontSize: 12, color: '#475569', lineHeight: 17, marginTop: 4 },
  note: { fontSize: 12, color: '#334155', fontWeight: '600', marginTop: 6 },
  fieldLabel: { fontSize: 12, fontWeight: '700', color: '#334155', marginTop: 10 },
  amountInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
    marginTop: 4,
  },
  noteInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 10,
    minHeight: 84,
    fontSize: 13,
    color: '#0F172A',
    textAlignVertical: 'top',
    marginTop: 4,
  },
  error: { fontSize: 12, color: '#DC2626', fontWeight: '600', marginTop: 6 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 10 },
});
