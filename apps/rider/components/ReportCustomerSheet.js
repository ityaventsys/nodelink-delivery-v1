import React, { useEffect, useState } from 'react';
import { View, Text, TextInput, StyleSheet, Modal, Pressable, ScrollView, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { REPORT_REASONS, REPORT_NOTE_MAX, REPORT_THANKS, reportNoteProblem } from '@nodelink/shared';
import { colors, spacing } from '../lib/theme';
import { Button } from './Button';
import KeyboardAvoider from './KeyboardAvoider';
import { reportCustomer } from '../lib/userReports';

// The rider reports the customer on an order, or one message the customer
// sent in the order chat (portal 0118). The customer is never told.

/**
 * @param {{
 *   visible: boolean,
 *   orderId: string,
 *   chatMessageId?: string | null,
 *   onClose: () => void,
 * }} props
 */
export function ReportCustomerSheet({ visible, orderId, chatMessageId = null, onClose }) {
  const insets = useSafeAreaInsets();
  const [reason, setReason] = useState(null);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!visible) return;
    setReason(null);
    setNote('');
    setError('');
    setSubmitting(false);
  }, [visible]);

  const handleSend = async () => {
    if (!reason || submitting || !orderId) return;
    const problem = reportNoteProblem(reason, note);
    if (problem) {
      setError(problem);
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      await reportCustomer(orderId, { reason, note, chatMessageId });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      onClose();
      Alert.alert('Report sent', REPORT_THANKS);
    } catch (err) {
      setError(err?.message || 'Could not send your report. Please try again.');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={submitting ? undefined : onClose}>
      <KeyboardAvoider style={styles.overlay}>
        <View style={[styles.sheet, { paddingBottom: 36 + insets.bottom }]}>
          <View style={styles.header}>
            <View style={styles.iconWrap}>
              <Ionicons name="flag-outline" size={20} color="#DC2626" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>{chatMessageId ? 'Report message' : 'Report customer'}</Text>
              <Text style={styles.sub}>NodeLink support will look into it. The customer won't see who reported them.</Text>
            </View>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} style={styles.body}>
            {REPORT_REASONS.map((r) => {
              const on = reason === r.code;
              return (
                <Pressable
                  key={r.code}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setReason(r.code);
                    setError('');
                  }}
                  disabled={submitting}
                  style={styles.reasonRow}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                >
                  <Ionicons
                    name={on ? 'radio-button-on' : 'radio-button-off'}
                    size={20}
                    color={on ? colors.green : '#94A3B8'}
                  />
                  <Text style={styles.reasonText}>{r.label}</Text>
                </Pressable>
              );
            })}

            <Text style={styles.fieldLabel}>
              {reason === 'other' ? 'WHAT HAPPENED? (REQUIRED):' : 'ANYTHING TO ADD? (OPTIONAL):'}
            </Text>
            <TextInput
              value={note}
              onChangeText={(t) => {
                setNote(t);
                setError('');
              }}
              placeholder="Tell us what happened"
              placeholderTextColor="#94A3B8"
              style={styles.input}
              multiline
              maxLength={REPORT_NOTE_MAX}
              editable={!submitting}
            />

            {error ? (
              <View style={styles.alert}>
                <Ionicons name="alert-circle" size={16} color={colors.danger} />
                <Text style={styles.alertText}>{error}</Text>
              </View>
            ) : null}
          </ScrollView>

          <View style={styles.actions}>
            <Button onPress={onClose} variant="secondary" size="md" style={{ flex: 1 }} disabled={submitting}>
              Cancel
            </Button>
            <Button
              onPress={handleSend}
              loading={submitting}
              disabled={!reason || submitting}
              variant="danger"
              size="md"
              style={{ flex: 1 }}
            >
              Send Report
            </Button>
          </View>
        </View>
      </KeyboardAvoider>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: spacing.lg,
    paddingBottom: 36,
    maxHeight: '92%',
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  iconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 17, fontWeight: '800', color: colors.charcoal },
  sub: { fontSize: 12, color: colors.muted, marginTop: 1, lineHeight: 16 },
  body: { flexGrow: 0 },
  reasonRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9 },
  reasonText: { flex: 1, fontSize: 14, fontWeight: '600', color: colors.charcoal },
  fieldLabel: { fontSize: 10, fontWeight: '800', color: colors.muted, letterSpacing: 0.4, marginBottom: 6, marginTop: 10 },
  input: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    fontSize: 12.5,
    color: colors.charcoal,
    minHeight: 70,
    textAlignVertical: 'top',
  },
  alert: {
    backgroundColor: '#FEF2F2',
    borderRadius: 10,
    padding: 10,
    marginVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  alertText: { flex: 1, fontSize: 12.5, color: colors.danger, lineHeight: 16 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 14 },
});
