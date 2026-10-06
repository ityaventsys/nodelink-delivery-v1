import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  Pressable,
  Modal,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  Alert,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, spacing, radius, typography } from '../lib/theme';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { DisciplineBlockCard, appealStatusText } from '../components/DisciplineCard';
import {
  useDiscipline,
  refreshDiscipline,
  appealSanction,
  stepText,
  formatLagosDate,
  formatLagosDateTime,
} from '../lib/discipline';

const APPEAL_MIN = 10;
const APPEAL_MAX = 2000;

const STATUS_CHIPS = {
  in_force: { label: 'In force', fg: '#EF4444', bg: '#FEECEC' },
  recorded: { label: 'On record', fg: colors.blue, bg: colors.softBlue },
  served: { label: 'Served', fg: '#64748B', bg: '#F1F5F9' },
  lifted: { label: 'Lifted early', fg: colors.green, bg: colors.softGreen },
  overturned: { label: 'Overturned', fg: colors.green, bg: colors.softGreen },
};

function StatusChip({ status }) {
  const chip = STATUS_CHIPS[status] || STATUS_CHIPS.served;
  return (
    <View style={[styles.chip, { backgroundColor: chip.bg }]}>
      <Text style={[styles.chipText, { color: chip.fg }]}>{chip.label}</Text>
    </View>
  );
}

function SanctionRow({ sanction, expanded, onToggle, onAppeal }) {
  const ladder = Array.isArray(sanction.ladder) ? sanction.ladder : [];
  // An overturned sanction no longer counts as a strike.
  const counts = sanction.status !== 'overturned' && sanction.counts_until;

  return (
    <View style={styles.row}>
      <Pressable
        onPress={onToggle}
        style={({ pressed }) => [styles.rowHead, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={`${sanction.offence_title || 'Sanction'}, ${stepText(sanction.step)}`}
      >
        <View style={{ flex: 1 }}>
          <Text style={styles.rowTitle}>{sanction.offence_title || 'Conduct notice'}</Text>
          <Text style={styles.rowMeta}>
            {stepText(sanction.step)} · {formatLagosDate(sanction.starts_at)}
          </Text>
          {counts ? (
            <Text style={styles.rowCounts}>
              Counts towards your record until {formatLagosDate(sanction.counts_until)}
            </Text>
          ) : null}
        </View>
        <View style={styles.rowRight}>
          <StatusChip status={sanction.status} />
          <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={16} color="#94A3B8" />
        </View>
      </Pressable>

      {expanded ? (
        <View style={styles.detail}>
          {sanction.reason ? <Text style={styles.reason}>{sanction.reason}</Text> : null}

          {sanction.order_reference ? (
            <Text style={styles.detailLine}>Order: {sanction.order_reference}</Text>
          ) : null}
          {sanction.status === 'in_force' ? (
            <Text style={styles.detailLine}>
              {sanction.ends_at ? `Ends ${formatLagosDateTime(sanction.ends_at)}` : 'No end date set'}
            </Text>
          ) : null}

          {ladder.length > 0 ? (
            <>
              <Text style={styles.detailLabel}>STEPS FOR THIS OFFENCE</Text>
              <View style={styles.ladder}>
                {ladder.map((step, i) => {
                  const current = i + 1 === sanction.strike_number;
                  return (
                    <View key={`${step}-${i}`} style={[styles.ladderStep, current && styles.ladderStepCurrent]}>
                      <Text style={[styles.ladderText, current && styles.ladderTextCurrent]}>
                        {i + 1}. {stepText(step)}
                      </Text>
                    </View>
                  );
                })}
              </View>
              {sanction.next_step && sanction.status !== 'overturned' ? (
                <Text style={styles.detailLine}>
                  If it happens again before {formatLagosDate(sanction.counts_until)}: {stepText(sanction.next_step)}
                </Text>
              ) : null}
            </>
          ) : null}

          {sanction.appeal ? (
            <View style={styles.appealBox}>
              <Text style={styles.appealTitle}>{appealStatusText(sanction.appeal) || 'Appeal'}</Text>
              {sanction.appeal.message ? (
                <Text style={styles.appealBody}>You wrote: {sanction.appeal.message}</Text>
              ) : null}
              {sanction.appeal.decision_note ? (
                <Text style={styles.appealBody}>Decision: {sanction.appeal.decision_note}</Text>
              ) : null}
            </View>
          ) : null}

          {sanction.can_appeal ? (
            <>
              <Button onPress={() => onAppeal(sanction)} variant="primary" size="md" block style={styles.appealBtn}>
                Appeal
              </Button>
              {sanction.appeal_deadline ? (
                <Text style={styles.deadline}>
                  Appeal by {formatLagosDateTime(sanction.appeal_deadline)}
                </Text>
              ) : null}
            </>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

export default function DisciplineScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams();
  const { data, loaded } = useDiscipline();
  const [refreshing, setRefreshing] = useState(false);
  const [expandedId, setExpandedId] = useState(null);
  const [appealTarget, setAppealTarget] = useState(null);
  const [appealText, setAppealText] = useState('');
  const [appealError, setAppealError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const openedFromParam = useRef(false);

  const sanctions = Array.isArray(data?.sanctions) ? data.sanctions : [];
  const strikeWindowDays = data?.strike_window_days ?? 90;

  useEffect(() => {
    refreshDiscipline({ force: true }).catch(() => {});
  }, []);

  const openAppeal = useCallback((sanction) => {
    setAppealTarget(sanction);
    setAppealText('');
    setAppealError('');
  }, []);

  // Arriving from the block card's Appeal button: open the form straight away.
  useEffect(() => {
    if (openedFromParam.current || !params?.appeal) return;
    const target = sanctions.find((s) => String(s.id) === String(params.appeal));
    if (!target) return;
    openedFromParam.current = true;
    setExpandedId(target.id);
    if (target.can_appeal) openAppeal(target);
  }, [params?.appeal, sanctions, openAppeal]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await refreshDiscipline({ force: true }).catch(() => {});
    setRefreshing(false);
  };

  const handleSubmitAppeal = async () => {
    if (submitting || !appealTarget) return;
    const text = appealText.trim();
    if (text.length < APPEAL_MIN) {
      setAppealError(`Explain what happened (at least ${APPEAL_MIN} characters).`);
      return;
    }
    setSubmitting(true);
    setAppealError('');
    try {
      await appealSanction(appealTarget.id, text);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setAppealTarget(null);
      Alert.alert(
        'Appeal sent',
        'An admin will review it. The appeal does not pause the suspension.'
      );
    } catch (err) {
      setAppealError(err?.message || 'Could not send your appeal. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(main)'))}
          hitSlop={12}
          style={styles.backBtn}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Ionicons name="chevron-back" size={22} color={colors.charcoal} />
        </Pressable>
        <View style={styles.headerTitles}>
          <Text style={styles.headerTitle}>My Record</Text>
          <Text style={styles.headerSub}>Warnings, suspensions & appeals</Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={colors.green} />}
      >
        <DisciplineBlockCard showHistory={false} onAppeal={openAppeal} style={styles.blockCard} />

        <View style={styles.explainer}>
          <Ionicons name="information-circle-outline" size={18} color={colors.blue} />
          <Text style={styles.explainerText}>
            Strikes expire after {strikeWindowDays} days. Declining an offer is free — only ignoring
            offers while online, or cancelling after accepting, counts.
          </Text>
        </View>

        {sanctions.length === 0 ? (
          <EmptyState
            icon="ribbon-outline"
            iconColor={colors.green}
            title={loaded ? 'Your record is clean' : 'Loading your record…'}
            body={loaded ? 'No warnings or suspensions in the last 12 months.' : undefined}
          />
        ) : (
          sanctions.map((sanction) => (
            <SanctionRow
              key={sanction.id}
              sanction={sanction}
              expanded={expandedId === sanction.id}
              onToggle={() => {
                Haptics.selectionAsync().catch(() => {});
                setExpandedId((prev) => (prev === sanction.id ? null : sanction.id));
              }}
              onAppeal={openAppeal}
            />
          ))
        )}
      </ScrollView>

      <Modal
        visible={Boolean(appealTarget)}
        transparent
        animationType="slide"
        onRequestClose={() => !submitting && setAppealTarget(null)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={[styles.sheet, { paddingBottom: 32 + insets.bottom }]}>
            <Text style={styles.sheetTitle}>Appeal</Text>
            <Text style={styles.sheetSub}>
              {appealTarget?.offence_title || 'Sanction'} · {stepText(appealTarget?.step)}
            </Text>
            <TextInput
              value={appealText}
              onChangeText={(t) => {
                setAppealText(t);
                if (appealError) setAppealError('');
              }}
              placeholder="Tell us what happened. Include anything we can check: the time, the order, the network, the road."
              placeholderTextColor="#94A3B8"
              multiline
              maxLength={APPEAL_MAX}
              textAlignVertical="top"
              editable={!submitting}
              style={styles.input}
            />
            <Text style={styles.counter}>
              {appealText.trim().length}/{APPEAL_MAX}
            </Text>
            {appealError ? <Text style={styles.error}>{appealError}</Text> : null}
            <Text style={styles.sheetNote}>
              You can appeal once. The appeal does not pause the suspension.
            </Text>
            <View style={styles.sheetActions}>
              <Button
                onPress={() => setAppealTarget(null)}
                variant="ghost"
                size="md"
                disabled={submitting}
                style={{ flex: 1 }}
              >
                Cancel
              </Button>
              <Button
                onPress={handleSubmitAppeal}
                variant="primary"
                size="md"
                loading={submitting}
                disabled={submitting}
                style={{ flex: 1 }}
              >
                Send appeal
              </Button>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: colors.white,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  backBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.sm,
  },
  headerTitles: { flex: 1 },
  headerTitle: { ...typography.titleSm, color: colors.charcoal },
  headerSub: { ...typography.caption, color: colors.muted, fontSize: 12 },

  content: { padding: spacing.md, paddingBottom: spacing.xl, gap: spacing.sm + 4 },
  blockCard: { alignSelf: 'center' },
  explainer: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: colors.softBlue,
    borderRadius: radius.md,
    padding: 12,
  },
  explainerText: { flex: 1, fontSize: 13, color: '#334155', lineHeight: 18 },

  row: {
    backgroundColor: colors.white,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
  },
  rowHead: { flexDirection: 'row', alignItems: 'center', padding: 14, gap: 10 },
  rowRight: { alignItems: 'flex-end', gap: 6 },
  rowTitle: { fontSize: 15, fontWeight: '700', color: '#0F172A' },
  rowMeta: { fontSize: 13, color: '#475569', marginTop: 2 },
  rowCounts: { fontSize: 12, color: '#64748B', marginTop: 4 },
  pressed: { opacity: 0.85 },
  chip: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  chipText: { fontSize: 11, fontWeight: '800' },

  detail: {
    paddingHorizontal: 14,
    paddingBottom: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#E2E8F0',
  },
  reason: { fontSize: 14, color: '#334155', lineHeight: 20, marginTop: 12 },
  detailLine: { fontSize: 13, color: '#475569', marginTop: 8 },
  detailLabel: { ...typography.label, fontSize: 11, color: '#64748B', marginTop: 14 },
  ladder: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  ladderStep: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: 'transparent',
  },
  ladderStepCurrent: { backgroundColor: '#FEECEC', borderColor: '#EF4444' },
  ladderText: { fontSize: 12, fontWeight: '600', color: '#475569' },
  ladderTextCurrent: { color: '#EF4444', fontWeight: '800' },
  appealBox: { backgroundColor: '#F8FAFC', borderRadius: 12, padding: 12, marginTop: 14 },
  appealTitle: { fontSize: 13, fontWeight: '700', color: '#0F172A' },
  appealBody: { fontSize: 13, color: '#475569', lineHeight: 18, marginTop: 6 },
  appealBtn: { marginTop: 14 },
  deadline: { fontSize: 12, color: '#64748B', textAlign: 'center', marginTop: 6 },

  modalOverlay: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.5)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: 32,
  },
  sheetTitle: { ...typography.titleSm, color: '#0F172A' },
  sheetSub: { fontSize: 13, color: '#64748B', marginTop: 2 },
  input: {
    minHeight: 130,
    maxHeight: 220,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 14,
    padding: 12,
    fontSize: 15,
    color: '#0F172A',
    marginTop: 14,
  },
  counter: { fontSize: 11, color: '#94A3B8', textAlign: 'right', marginTop: 4 },
  error: { fontSize: 13, color: '#EF4444', fontWeight: '600', marginTop: 6 },
  sheetNote: { fontSize: 12, color: '#64748B', marginTop: 8 },
  sheetActions: { flexDirection: 'row', gap: 10, marginTop: 16 },
});
