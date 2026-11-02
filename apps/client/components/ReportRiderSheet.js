import React, { useEffect, useState } from 'react';
import { Modal, View, Text, TextInput, StyleSheet, Pressable, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { REPORT_REASONS, REPORT_NOTE_MAX, REPORT_THANKS, reportNoteProblem } from '@nodelink/shared';
import { colors } from '../lib/theme';
import { reportRider } from '../lib/userReports';
import { useToast } from '../lib/toast';
import Button from './Button';
import KeyboardAvoider from './KeyboardAvoider';

// Report the rider on an order, or one message he sent in the order chat
// (portal 0118). The rider is never told who reported him.
export default function ReportRiderSheet({ visible, orderId, chatMessageId = null, onClose }) {
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();
  const [reason, setReason] = useState(null);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!visible) return;
    setReason(null);
    setNote('');
    setError(null);
    setSending(false);
  }, [visible]);

  async function send() {
    if (!reason || sending) return;
    const problem = reportNoteProblem(reason, note);
    if (problem) {
      setError(problem);
      return;
    }
    setSending(true);
    setError(null);
    const { error: sendErr } = await reportRider(orderId, { reason, note, chatMessageId });
    setSending(false);
    if (sendErr) {
      setError(sendErr);
      return;
    }
    onClose?.();
    showToast(REPORT_THANKS);
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={sending ? undefined : onClose}>
      <KeyboardAvoider style={styles.flex}>
        <Pressable style={styles.backdrop} onPress={sending ? undefined : onClose}>
          <Pressable
            style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}
            onPress={(e) => e.stopPropagation()}
          >
            <Text style={styles.title}>{chatMessageId ? 'Report message' : 'Report rider'}</Text>
            <Text style={styles.message}>
              Tell NodeLink support what happened. The rider won't see who reported them.
            </Text>

            <ScrollView style={styles.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              {REPORT_REASONS.map((r) => {
                const on = reason === r.code;
                return (
                  <Pressable
                    key={r.code}
                    style={styles.reasonRow}
                    onPress={() => {
                      setReason(r.code);
                      setError(null);
                    }}
                    disabled={sending}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: on }}
                  >
                    <Ionicons
                      name={on ? 'radio-button-on' : 'radio-button-off'}
                      size={20}
                      color={on ? colors.green : colors.muted}
                    />
                    <Text style={styles.reasonText}>{r.label}</Text>
                  </Pressable>
                );
              })}

              <Text style={styles.label}>
                {reason === 'other' ? 'What happened? (required)' : 'Anything to add? (optional)'}
              </Text>
              <TextInput
                value={note}
                onChangeText={(t) => {
                  setNote(t);
                  setError(null);
                }}
                placeholder="Tell us what happened"
                placeholderTextColor={colors.muted}
                style={styles.input}
                multiline
                maxLength={REPORT_NOTE_MAX}
                editable={!sending}
              />
              {error ? <Text style={styles.error}>{error}</Text> : null}
            </ScrollView>

            <View style={styles.buttonStack}>
              <Button
                label="Send report"
                variant="accent"
                loading={sending}
                disabled={!reason || sending}
                onPress={send}
              />
              <Button label="Cancel" variant="ghost" disabled={sending} onPress={onClose} />
            </View>
          </Pressable>
        </Pressable>
      </KeyboardAvoider>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 20,
    maxHeight: '90%',
  },
  title: { color: colors.charcoal, fontSize: 20, fontWeight: '800', letterSpacing: -0.3, marginBottom: 6 },
  message: { color: '#475569', fontSize: 13.5, lineHeight: 20, marginBottom: 10 },
  body: { flexGrow: 0 },
  reasonRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  reasonText: { flex: 1, color: colors.charcoal, fontSize: 14.5, fontWeight: '600' },
  label: { color: colors.muted, fontSize: 13, fontWeight: '700', marginTop: 10, marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 12,
    minHeight: 84,
    fontSize: 14,
    color: colors.charcoal,
    textAlignVertical: 'top',
  },
  error: { color: colors.danger, fontSize: 13, fontWeight: '600', marginTop: 8 },
  buttonStack: { gap: 10, marginTop: 14 },
});
