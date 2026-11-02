import { memo, useEffect, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius } from '../lib/theme';
import { supabase } from '../lib/supabaseClient';
import { cashToPayKobo } from '../lib/rewards';
import {
  INTERSTATE_ORDER_COLUMNS,
  formatLagosDayTime,
  hostNameFromLabel,
  interstateDeliverBy,
} from '../lib/interstate';

function naira(kobo) {
  if (kobo == null) return '₦ —';
  return '₦' + Math.round(kobo / 100).toLocaleString('en-NG');
}

// The hosts mark each step from their link; nothing pushes them to the app,
// so re-read now and then while the parcel is on its way.
const REFRESH_MS = 60_000;

/**
 * An interstate Standard order (matching_mode 'host'): no rider, it goes
 * sending host → bus → receiving host → receiver. Status runs created →
 * in_transit (loaded) → delivered; the hosts' steps are their own columns
 * (portal 0174). The interstate columns are read here, not in ORDER_COLUMNS
 * (see lib/interstate.js); if that read fails the card still shows.
 *
 * Without first mile, and on orders booked at a host (0169, no pickup node),
 * the order's pickup_label is "<host name>, <host address>".
 */
function InterstateOrderCard({ order }) {
  const [details, setDetails] = useState(null);
  const done = order?.status === 'delivered';

  useEffect(() => {
    if (!order?.id) return undefined;
    let cancelled = false;
    const load = () =>
      supabase
        .from('orders')
        .select(INTERSTATE_ORDER_COLUMNS)
        .eq('id', order.id)
        .maybeSingle()
        .then(({ data, error }) => {
          if (error) console.warn('[InterstateOrderCard] interstate columns:', error.message);
          if (!cancelled && data) setDetails(data);
        });
    load();
    const timer = done ? null : setInterval(load, REFRESH_MS);
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
  }, [order?.id, order?.status, order?.updated_at, done]);

  const d = details ?? {};
  const firstMile = !!d.first_mile;
  const hostName = (!firstMile && hostNameFromLabel(order?.pickup_label)) || 'the sending host';
  const toState = d.dropoff_state || 'the destination state';
  const received = !!d.host_received_at;
  const loaded = !!d.host_loaded_at || order?.status === 'in_transit';
  const arrived = !!d.host_arrived_at;

  let title;
  let line;
  if (done) {
    title = 'Delivered';
    line = null;
  } else if (arrived) {
    title = `At the receiving host in ${toState}`;
    line =
      'They’ll bring it to the receiver. The receiver has a 6-digit PIN by SMS: they give it to the host at the door.';
  } else if (loaded) {
    title = `On the bus to ${toState}`;
    line = d.expected_arrival_at ? `Expected about ${formatLagosDayTime(d.expected_arrival_at)}.` : null;
  } else if (received) {
    title = `At ${hostName}`;
    line = d.next_departure_at ? `Expected to leave ${formatLagosDayTime(d.next_departure_at)}.` : null;
  } else if (details && !d.next_departure_at) {
    title = `${firstMile ? 'The host' : capitalise(hostName)} will call you`;
    line = null;
  } else if (firstMile) {
    title = d.first_mile_due_at
      ? `The host collects it by ${formatLagosDayTime(d.first_mile_due_at)}`
      : 'The host will collect it';
    line = d.next_departure_at ? `Then it leaves ${formatLagosDayTime(d.next_departure_at)}.` : null;
  } else {
    title = `Drop at ${hostName} before the cut-off`;
    line = d.next_departure_at ? `Expected to leave ${formatLagosDayTime(d.next_departure_at)}.` : null;
  }

  // Portal §4: cash to the sending host, at drop-off (or to its driver at
  // collection). Once the host has the parcel it has been paid.
  const payLine =
    !done && !received
      ? firstMile
        ? `Pay ${naira(cashToPayKobo(order))} to the host’s driver when they collect it.`
        : `Pay ${naira(cashToPayKobo(order))} at ${hostName}.`
      : null;

  const deliverBy = !done && details ? interstateDeliverBy({ ...d, created_at: order?.created_at }) : null;

  const steps = [
    { key: 'booked', label: 'Booked', at: order?.created_at, reached: true },
    {
      key: 'received',
      label: firstMile ? 'Collected by the host' : `At ${hostName}`,
      at: d.host_received_at,
      reached: received || loaded || arrived || done,
    },
    {
      key: 'loaded',
      label: d.host_bus_note ? `On the bus (${d.host_bus_note})` : 'On the bus',
      at: d.host_loaded_at,
      reached: loaded || arrived || done,
    },
    { key: 'arrived', label: 'At the receiving host', at: d.host_arrived_at, reached: arrived || done },
    { key: 'delivered', label: 'Delivered', at: d.host_delivered_at, reached: done },
  ];

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.iconWrap}>
          <Ionicons name={done ? 'checkmark' : 'bus'} size={18} color={colors.green} />
        </View>
        <View style={styles.flex}>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.sub}>
            {d.origin_state && d.dropoff_state
              ? `Interstate · ${d.origin_state} → ${d.dropoff_state}`
              : 'Interstate delivery'}
          </Text>
        </View>
      </View>
      {line ? <Text style={styles.body}>{line}</Text> : null}
      {payLine ? <Text style={styles.pay}>{payLine}</Text> : null}

      <View style={styles.timeline}>
        {steps.map((step, i) => (
          <View key={step.key} style={styles.stepRow}>
            <View style={styles.stepRail}>
              <View style={[styles.stepDot, step.reached && styles.stepDotOn]} />
              {i < steps.length - 1 ? (
                <View style={[styles.stepLine, steps[i + 1].reached && styles.stepLineOn]} />
              ) : null}
            </View>
            <View style={styles.stepBody}>
              <Text style={[styles.stepLabel, !step.reached && styles.stepLabelOff]}>{step.label}</Text>
              {step.at ? <Text style={styles.stepTime}>{formatLagosDayTime(step.at)}</Text> : null}
            </View>
          </View>
        ))}
      </View>

      {deliverBy ? (
        <Text style={styles.small}>If it hasn’t arrived by {formatLagosDayTime(deliverBy)}, contact support.</Text>
      ) : null}
    </View>
  );
}

function capitalise(text) {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

export default memo(InterstateOrderCard);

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
  pay: { color: '#B45309', fontSize: 14, fontWeight: '700', lineHeight: 20, marginTop: 8 },
  timeline: { marginTop: 14 },
  stepRow: { flexDirection: 'row', gap: 10 },
  stepRail: { width: 12, alignItems: 'center' },
  stepDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    marginTop: 4,
  },
  stepDotOn: { borderColor: colors.green, backgroundColor: colors.green },
  stepLine: { width: 2, flex: 1, minHeight: 18, backgroundColor: colors.border, marginVertical: 2 },
  stepLineOn: { backgroundColor: colors.green },
  stepLabel: { color: colors.charcoal, fontSize: 14, fontWeight: '700' },
  stepLabelOff: { color: colors.subtle, fontWeight: '600' },
  stepBody: { flex: 1, paddingBottom: 10 },
  stepTime: { color: colors.muted, fontSize: 12, marginTop: 1 },
  small: { color: colors.muted, fontSize: 12, lineHeight: 17, marginTop: 6 },
});
