import React, { useCallback, useEffect, useState } from 'react';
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
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, spacing, radius, typography, icons, elevation } from '../lib/theme';
import { Button } from '../components/Button';
import { StatusPill } from '../components/StatusPill';
import { EmptyState } from '../components/EmptyState';
import { JobCardSkeleton } from '../components/Skeleton';
import { session } from '../lib/session';
import { getState } from '../lib/riderState';
import {
  fetchRiderTickets,
  createSupportTicket,
  TICKET_CATEGORIES,
} from '../lib/tickets';

const STATUS_VARIANTS = {
  open: 'orange',
  in_progress: 'blue',
  resolved: 'green',
  closed: 'muted',
};

export default function SupportTicketsScreen() {
  const params = useLocalSearchParams();
  const [riderSession, setRiderSession] = useState(null);
  const [tickets, setTickets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // New ticket modal
  const [modalVisible, setModalVisible] = useState(params?.openModal === 'true');
  const [selectedCategory, setSelectedCategory] = useState(
    params?.initialCategory || TICKET_CATEGORIES[0].key
  );
  const [attachedOrderId, setAttachedOrderId] = useState(params?.orderId || null);
  const [subject, setSubject] = useState(
    params?.orderId ? `Issue with order #${params.orderId.slice(0, 8)}` : ''
  );
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  const loadTickets = useCallback(async () => {
    try {
      const sess = await session.get();
      setRiderSession(sess);
      if (sess?.riderId) {
        const data = await fetchRiderTickets(sess.riderId);
        setTickets(data);
      }
    } catch (err) {
      console.warn('Could not load tickets:', err.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadTickets();
  }, [loadTickets]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    loadTickets();
  }, [loadTickets]);

  const handleCreateTicket = async () => {
    if (!subject.trim()) {
      setFormError('Please enter a brief subject for your ticket.');
      return;
    }
    if (!description.trim()) {
      setFormError('Please describe the issue in detail.');
      return;
    }

    setSubmitting(true);
    setFormError('');

    try {
      const currentNode = getState().currentNode;
      await createSupportTicket({
        riderId: riderSession?.riderId,
        riderName: riderSession?.name,
        riderPhone: riderSession?.phone,
        nodeId: currentNode?.id || null,
        orderId: attachedOrderId || null,
        category: selectedCategory,
        subject: subject.trim(),
        description: description.trim(),
        priority: selectedCategory === 'payment_delay' || selectedCategory === 'rider_at_large' ? 'urgent' : 'normal',
      });

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setModalVisible(false);
      setSubject('');
      setDescription('');
      loadTickets();
      Alert.alert('Ticket submitted', 'Your support ticket has been logged. Our operations team and Node Agent have been notified.');
    } catch (err) {
      setFormError(err?.message || 'Could not submit support ticket.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      {/* Header */}
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          hitSlop={12}
          style={styles.backBtn}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Ionicons name="chevron-back" size={22} color={colors.charcoal} />
        </Pressable>
        <View style={styles.headerTitles}>
          <Text style={styles.headerTitle}>Support & Safety</Text>
          <Text style={styles.headerSub}>NodeLink Operations & Agent Help</Text>
        </View>
        <Pressable
          onPress={() => setModalVisible(true)}
          style={styles.newTicketBtn}
          accessibilityRole="button"
          accessibilityLabel="New ticket"
        >
          <Ionicons name="add" size={20} color={colors.white} />
        </Pressable>
      </View>

      {/* Tickets List */}
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.green} />
        }
      >
        {loading ? (
          <View>
            <JobCardSkeleton />
            <JobCardSkeleton />
          </View>
        ) : tickets.length === 0 ? (
          <EmptyState
            icon="help-buoy-outline"
            iconColor={colors.muted}
            title="No support tickets"
            body="Have an issue with a delivery, payment, package, or node? Create a ticket and a Node Agent will assist you."
            actionLabel="Open a ticket"
            onAction={() => setModalVisible(true)}
          />
        ) : (
          tickets.map((t) => {
            const catObj = TICKET_CATEGORIES.find((c) => c.key === t.category);
            const dateStr = new Date(t.created_at).toLocaleDateString('en-NG', {
              day: 'numeric',
              month: 'short',
            });

            return (
              <Pressable
                key={t.id}
                onPress={() => router.push({ pathname: '/ticket-detail', params: { ticketId: t.id } })}
                style={styles.ticketCard}
              >
                <View style={styles.ticketTop}>
                  <View style={styles.ticketCategoryBadge}>
                    <Text style={styles.ticketCategoryText}>
                      {catObj?.label || t.category.replace(/_/g, ' ')}
                    </Text>
                  </View>
                  <StatusPill
                    label={t.status.replace(/_/g, ' ')}
                    variant={STATUS_VARIANTS[t.status] || 'muted'}
                  />
                </View>

                <Text style={styles.ticketSubject} numberOfLines={2}>
                  {t.subject}
                </Text>

                {t.description ? (
                  <Text style={styles.ticketDesc} numberOfLines={2}>
                    {t.description}
                  </Text>
                ) : null}

                <View style={styles.ticketFooter}>
                  <Text style={styles.ticketDate}>Opened {dateStr}</Text>
                  <View style={styles.viewThreadRow}>
                    <Text style={styles.viewThreadText}>View conversation</Text>
                    <Ionicons name="chevron-forward" size={14} color={colors.green} />
                  </View>
                </View>
              </Pressable>
            );
          })
        )}
      </ScrollView>

      {/* New Support Ticket Modal */}
      <Modal
        visible={modalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => !submitting && setModalVisible(false)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => !submitting && setModalVisible(false)}>
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={styles.modalAvoid}
          >
            <Pressable style={styles.modalSheet} onPress={(e) => e.stopPropagation()}>
              <View style={styles.modalHandle} />
              <View style={styles.modalHeader}>
                <Ionicons name="help-buoy-outline" size={24} color={colors.green} />
                <View style={styles.modalTitleWrap}>
                  <Text style={styles.modalTitle}>Open Support Ticket</Text>
                  <Text style={styles.modalSubText}>Assigned to operations and node agents</Text>
                </View>
              </View>

              <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 420 }}>
                {/* Category selector */}
                <Text style={styles.fieldLabel}>CATEGORY</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.categoryPills}
                >
                  {TICKET_CATEGORIES.map((c) => {
                    const active = selectedCategory === c.key;
                    return (
                      <Pressable
                        key={c.key}
                        onPress={() => setSelectedCategory(c.key)}
                        style={[styles.catPill, active && styles.catPillActive]}
                      >
                        <Text style={[styles.catPillText, active && styles.catPillTextActive]}>
                          {c.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                <Text style={styles.fieldLabel}>SUBJECT</Text>
                <TextInput
                  style={styles.textInput}
                  placeholder="e.g. Issue with package at pickup..."
                  placeholderTextColor={colors.muted}
                  value={subject}
                  onChangeText={(t) => {
                    setSubject(t);
                    setFormError('');
                  }}
                />

                <Text style={styles.fieldLabel}>DESCRIPTION</Text>
                <TextInput
                  style={styles.textArea}
                  placeholder="Explain what happened so our team can resolve it..."
                  placeholderTextColor={colors.muted}
                  multiline
                  numberOfLines={4}
                  value={description}
                  onChangeText={(t) => {
                    setDescription(t);
                    setFormError('');
                  }}
                />

                {formError ? <Text style={styles.errorText}>{formError}</Text> : null}
              </ScrollView>

              <View style={styles.modalActions}>
                <Button
                  onPress={handleCreateTicket}
                  loading={submitting}
                  disabled={submitting}
                  variant="primary"
                  size="md"
                  block
                >
                  Submit ticket
                </Button>
                <Button
                  onPress={() => setModalVisible(false)}
                  disabled={submitting}
                  variant="ghost"
                  size="md"
                  block
                  style={styles.modalCancel}
                >
                  Cancel
                </Button>
              </View>
            </Pressable>
          </KeyboardAvoidingView>
        </Pressable>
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
  newTicketBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
    ...elevation.sm,
  },
  container: { flex: 1 },
  content: { padding: spacing.lg, paddingBottom: spacing.xl * 2 },
  ticketCard: {
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: spacing.md,
    marginBottom: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    ...elevation.sm,
  },
  ticketTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.xs,
  },
  ticketCategoryBadge: {
    backgroundColor: colors.surface,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.xs,
  },
  ticketCategoryText: {
    ...typography.micro,
    color: colors.charcoal,
    fontWeight: '700',
    fontSize: 10,
    textTransform: 'uppercase',
  },
  ticketSubject: {
    ...typography.bodyStrong,
    color: colors.charcoal,
    fontSize: 15,
    marginTop: 4,
    marginBottom: 4,
  },
  ticketDesc: {
    ...typography.body,
    color: colors.muted,
    fontSize: 13,
    lineHeight: 18,
    marginBottom: spacing.sm,
  },
  ticketFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingTop: spacing.xs,
    marginTop: spacing.xs,
  },
  ticketDate: { ...typography.caption, color: colors.muted, fontSize: 11 },
  viewThreadRow: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  viewThreadText: { ...typography.caption, color: colors.green, fontWeight: '700', fontSize: 12 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalAvoid: { width: '100%' },
  modalSheet: {
    backgroundColor: colors.white,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    padding: spacing.lg,
    paddingBottom: spacing.xl,
    ...elevation.lg,
  },
  modalHandle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    marginBottom: spacing.md,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  modalTitleWrap: { flex: 1 },
  modalTitle: { ...typography.titleSm, color: colors.charcoal },
  modalSubText: { ...typography.caption, color: colors.muted, fontSize: 12 },
  fieldLabel: {
    ...typography.micro,
    color: colors.muted,
    fontWeight: '700',
    marginTop: spacing.sm,
    marginBottom: 6,
  },
  categoryPills: { gap: 6, paddingBottom: 4 },
  catPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  catPillActive: {
    backgroundColor: colors.softGreen,
    borderColor: colors.green,
  },
  catPillText: { ...typography.micro, color: colors.charcoal, fontWeight: '600' },
  catPillTextActive: { color: colors.green, fontWeight: '700' },
  textInput: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    fontSize: 14,
    color: colors.charcoal,
    borderWidth: 1,
    borderColor: colors.border,
  },
  textArea: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    fontSize: 14,
    color: colors.charcoal,
    borderWidth: 1,
    borderColor: colors.border,
    minHeight: 88,
    textAlignVertical: 'top',
  },
  errorText: { color: colors.danger, fontSize: 12, marginTop: spacing.xs },
  modalActions: { marginTop: spacing.md, gap: spacing.xs },
  modalCancel: { marginTop: 2 },
});
