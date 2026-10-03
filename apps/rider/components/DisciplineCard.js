import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors, elevation } from '../lib/theme';
import { Button } from './Button';
import { formatNaira } from '../lib/payments';
import {
  useDiscipline,
  getBlockSanction,
  getWarningSanction,
  dismissWarning,
  msRemaining,
  formatCountdown,
  formatLagosDateTime,
  stepText,
} from '../lib/discipline';

const RED = '#EF4444';

export function blockTitle(block) {
  switch (block?.kind) {
    case 'suspended':
      return block.ends_at ? `Suspended until ${formatLagosDateTime(block.ends_at)}` : 'Account suspended';
    case 'hold':
      return 'On hold: cash overdue';
    case 'under_review':
      return 'Account suspended while we review an incident';
    case 'deactivated':
      return 'Account deactivated';
    case 'pending_verification':
      return 'Application under review';
    default:
      return 'You cannot take orders right now';
  }
}

const BLOCK_ICONS = {
  suspended: 'time-outline',
  hold: 'cash-outline',
  under_review: 'search-outline',
  deactivated: 'close-circle-outline',
  pending_verification: 'hourglass-outline',
};

// Re-renders the countdown; the minute is the smallest unit shown.
function useCountdown(endsAt) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!endsAt) return undefined;
    const timer = setInterval(() => setTick((n) => n + 1), 15000);
    return () => clearInterval(timer);
  }, [endsAt]);
  return msRemaining(endsAt);
}

const openRemittance = () => router.push({ pathname: '/trips', params: { tab: 'remittances' } });

/**
 * Explains why the rider can't check in or accept: what happened, until when,
 * what happens next time and how to appeal. Takes the place of the check-in
 * button on Home and heads the "My record" screen. Renders nothing for a
 * rider who is free to work.
 *
 * @param {(sanction: Object) => void} [onAppeal] - defaults to opening the appeal form on /discipline
 * @param {boolean} [showHistory] - show the "See history" button (off on the history screen itself)
 */
export function DisciplineBlockCard({ onAppeal, showHistory = true, style }) {
  const { data } = useDiscipline();
  const block = data?.block || null;
  const remaining = useCountdown(block?.ends_at);
  if (!block) return null;

  const sanction = getBlockSanction(data);
  const kind = block.kind;
  const reason = block.reason || sanction?.reason || '';
  const debtKobo = Number(data.cash_debt_kobo) || 0;
  const canAppeal = Boolean(sanction?.can_appeal);

  const handleAppeal = () => {
    if (!sanction) return;
    if (onAppeal) onAppeal(sanction);
    else router.push({ pathname: '/discipline', params: { appeal: sanction.id } });
  };

  return (
    <View style={[styles.card, style]}>
      <View style={styles.titleRow}>
        <View style={styles.iconWrap}>
          <Ionicons name={BLOCK_ICONS[kind] || 'alert-circle-outline'} size={20} color={RED} />
        </View>
        <Text style={styles.title}>{blockTitle(block)}</Text>
      </View>

      {kind === 'suspended' && block.ends_at ? (
        <Text style={styles.countdown}>{formatCountdown(remaining)}</Text>
      ) : null}

      {kind === 'hold' && debtKobo > 0 ? (
        <Text style={styles.amount}>{formatNaira(debtKobo)}</Text>
      ) : null}

      {reason ? <Text style={styles.reason}>{reason}</Text> : null}

      {kind === 'under_review' ? (
        <Text style={styles.note}>The operations team will contact you.</Text>
      ) : null}
      {kind === 'hold' ? (
        <Text style={styles.note}>The hold lifts within a minute of your remittance being cleared.</Text>
      ) : null}
      {kind === 'pending_verification' ? (
        <Text style={styles.note}>You can check in once your application is approved.</Text>
      ) : null}
      {kind === 'suspended' && sanction?.next_step ? (
        <Text style={styles.note}>What happens next time: {stepText(sanction.next_step)}</Text>
      ) : null}
      {kind === 'suspended' || kind === 'hold' || kind === 'under_review' ? (
        <Text style={styles.note}>You can still finish the jobs you have already accepted.</Text>
      ) : null}

      <View style={styles.actions}>
        {kind === 'hold' ? (
          <Button onPress={openRemittance} variant="primary" size="md" block>
            Remit now
          </Button>
        ) : null}
        {kind === 'deactivated' ? (
          <>
            <Button onPress={() => router.push('/trips')} variant="ghost" size="md" block>
              Earnings / payouts
            </Button>
            <Button onPress={openRemittance} variant="ghost" size="md" block>
              Remit cash
            </Button>
          </>
        ) : null}
        {canAppeal ? (
          <Button onPress={handleAppeal} variant={kind === 'hold' ? 'ghost' : 'primary'} size="md" block>
            Appeal
          </Button>
        ) : null}
        {sanction?.appeal ? (
          <Text style={styles.appealState}>{appealStatusText(sanction.appeal)}</Text>
        ) : null}
        {showHistory && kind !== 'pending_verification' ? (
          <Button onPress={() => router.push('/discipline')} variant="ghost" size="md" block>
            See history
          </Button>
        ) : null}
      </View>
    </View>
  );
}

export function appealStatusText(appeal) {
  if (!appeal) return '';
  if (appeal.status === 'pending') return 'Appeal sent — an admin will review it.';
  if (appeal.status === 'overturned') return 'Appeal accepted.';
  if (appeal.status === 'upheld') return 'Appeal decided: the sanction stands.';
  return '';
}

/**
 * Slim Home banner: the dismissible warning notice, or — while a blocked
 * rider is still finishing accepted jobs, when the full card isn't on
 * screen — a reminder of the block. Tap opens "My record".
 */
export function DisciplineBanner({ showBlock = false, style }) {
  const { data, dismissedWarningId } = useDiscipline();
  const block = data?.block || null;
  const warning = getWarningSanction(data);

  let text = '';
  let tone = 'warning';
  let onDismiss = null;

  if (block) {
    if (!showBlock || block.kind === 'pending_verification') return null;
    tone = 'block';
    text = `${blockTitle(block)}. You can finish your current jobs.`;
  } else if (warning && String(warning.id) !== String(dismissedWarningId)) {
    const title = warning.offence_title || 'Conduct notice';
    const next = warning.next_step ? ` Next time: ${stepText(warning.next_step)}.` : '';
    text = `${title}.${next}`;
    onDismiss = () => dismissWarning(warning.id);
  } else {
    return null;
  }

  const fg = tone === 'block' ? RED : colors.orange;

  return (
    <Pressable
      onPress={() => router.push('/discipline')}
      style={({ pressed }) => [styles.banner, { borderColor: `${fg}55` }, pressed && styles.pressed, style]}
      accessibilityRole="button"
      accessibilityLabel="Open my record"
    >
      <Ionicons name={tone === 'block' ? 'alert-circle' : 'warning'} size={16} color={fg} />
      <Text style={styles.bannerText}>
        {tone === 'warning' ? <Text style={[styles.bannerStrong, { color: fg }]}>Warning: </Text> : null}
        {text}
      </Text>
      {onDismiss ? (
        <Pressable onPress={onDismiss} hitSlop={12} accessibilityRole="button" accessibilityLabel="Dismiss warning">
          <Ionicons name="close" size={16} color="#64748B" />
        </Pressable>
      ) : (
        <Ionicons name="chevron-forward" size={14} color="#94A3B8" />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '100%',
    maxWidth: 500,
    backgroundColor: 'rgba(255, 255, 255, 0.98)',
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: '#FECACA',
    ...elevation.lg,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.softDanger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { flex: 1, fontSize: 17, fontWeight: '800', color: '#0F172A', lineHeight: 22 },
  countdown: { fontSize: 26, fontWeight: '800', color: RED, marginTop: 10 },
  amount: { fontSize: 26, fontWeight: '800', color: '#0F172A', marginTop: 10 },
  reason: { fontSize: 14, color: '#334155', lineHeight: 20, marginTop: 10 },
  note: { fontSize: 13, color: '#64748B', lineHeight: 18, marginTop: 8, fontWeight: '500' },
  actions: { marginTop: 14, gap: 8 },
  appealState: { fontSize: 13, color: '#334155', fontWeight: '600', textAlign: 'center' },

  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    alignSelf: 'stretch',
    backgroundColor: 'rgba(255, 255, 255, 0.97)',
    borderRadius: 14,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 12,
    ...elevation.sm,
  },
  bannerText: { flex: 1, fontSize: 13, color: '#0F172A', lineHeight: 18, fontWeight: '500' },
  bannerStrong: { fontWeight: '800' },
  pressed: { opacity: 0.85 },
});
