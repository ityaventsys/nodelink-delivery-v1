import React, { useEffect, useState } from 'react';
import { View, Text, TextInput, StyleSheet, Modal, Pressable, ScrollView, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { colors, spacing } from '../lib/theme';
import { Button } from './Button';
import KeyboardAvoider from './KeyboardAvoider';
import { formatNaira } from '../lib/payments';
import { previewTripCancel, cancelTrip } from '../lib/returns';

// The rider cancels a trip he has started (portal 0113). His own choice, so
// he is charged NodeLink's commission and must accept that before confirming.
// "Return to sender" stays the route for a problem on the receiver's side.

const BLOCKED_MESSAGES = {
  not_started: 'This trip has not started, so it cannot be cancelled this way.',
  return_exists: 'A return is already under way for this order.',
};

/**
 * @param {{
 *   visible: boolean,
 *   order: object,
 *   coords?: { latitude: number, longitude: number } | null,
 *   onClose: () => void,
 *   onCancelled: (row: object) => void,
 * }} props
 */
export function CancelTripSheet({ visible, order, coords, onClose, onCancelled }) {
  const insets = useSafeAreaInsets();
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [reason, setReason] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const loadPreview = () => {
    if (!order?.id) return;
    setLoading(true);
    setLoadError('');
    previewTripCancel(order.id)
      .then((row) => {
        if (row) setPreview(row);
        else setLoadError('Could not load the cancellation charge.');
      })
      .catch((err) => setLoadError(err?.message || 'Could not load the cancellation charge.'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (!visible) return;
    setPreview(null);
    setReason('');
    setAccepted(false);
    setError('');
    setSubmitting(false);
    loadPreview();
  }, [visible, order?.id]);

  const blocked = preview && preview.allowed === false;
  const canConfirm = !!preview && !blocked && accepted && reason.trim().length > 0 && !submitting;

  const handleConfirm = async () => {
    if (!canConfirm) return;
    setSubmitting(true);
    setError('');
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      const row = await cancelTrip(order.id, { reason, coords });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      onCancelled(row);
    } catch (err) {
      setError(err?.message || 'Could not cancel the trip.');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoider style={styles.overlay}>
        <View style={[styles.sheet, { paddingBottom: 36 + insets.bottom }]}>
          <View style={styles.header}>
            <View style={styles.iconWrap}>
              <Ionicons name="close-circle-outline" size={22} color="#DC2626" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>Cancel this trip?</Text>
              <Text style={styles.sub}>You will not be paid for this trip.</Text>
            </View>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} style={styles.body}>
            {loading ? (
              <ActivityIndicator size="small" color="#64748B" style={styles.loader} />
            ) : loadError ? (
              <View style={styles.alert}>
                <Ionicons name="alert-circle" size={16} color={colors.danger} />
                <Text style={styles.alertText}>{loadError}</Text>
                <Pressable onPress={loadPreview} hitSlop={8}>
                  <Text style={styles.retry}>Retry</Text>
                </Pressable>
              </View>
            ) : blocked ? (
              <View style={styles.alert}>
                <Ionicons name="alert-circle" size={16} color={colors.danger} />
                <Text style={styles.alertText}>
                  {BLOCKED_MESSAGES[preview.blocked_reason] || 'This trip cannot be cancelled.'}
                </Text>
              </View>
            ) : preview ? (
              <>
                <View style={styles.chargeBox}>
                  <Text style={styles.chargeLabel}>NODELINK COMMISSION YOU WILL BE CHARGED</Text>
                  <Text style={styles.chargeAmount}>{formatNaira(preview.commission_kobo)}</Text>
                  <Text style={styles.chargeBody}>
                    It is added to what you owe NodeLink, which becomes{' '}
                    {formatNaira(preview.cash_debt_after_kobo)}. You must take the package back to the sender.
                  </Text>
                </View>

                {Number(preview.refund_sender_kobo) > 0 ? (
                  <View style={styles.warnBox}>
                    <Ionicons name="cash-outline" size={16} color="#92400E" />
                    <Text style={styles.warnText}>
                      Give the sender back the {formatNaira(preview.refund_sender_kobo)} they paid you.
                    </Text>
                  </View>
                ) : null}

                {preview.will_suspend ? (
                  <View style={[styles.warnBox, styles.warnBoxDanger]}>
                    <Ionicons name="warning-outline" size={16} color="#B91C1C" />
                    <Text style={[styles.warnText, styles.warnTextDanger]}>
                      This takes you to your cash limit. You will not get new jobs until you pay NodeLink.
                    </Text>
                  </View>
                ) : null}

                <Text style={styles.fieldLabel}>WHY ARE YOU CANCELLING? (REQUIRED):</Text>
                <TextInput
                  value={reason}
                  onChangeText={(t) => {
                    setReason(t);
                    setError('');
                  }}
                  placeholder="e.g. My bike broke down"
                  placeholderTextColor="#94A3B8"
                  style={styles.input}
                  multiline
                  maxLength={300}
                />

                <Pressable
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setAccepted((v) => !v);
                    setError('');
                  }}
                  style={styles.checkRow}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: accepted }}
                >
                  <Ionicons
                    name={accepted ? 'checkbox' : 'square-outline'}
                    size={22}
                    color={accepted ? '#DC2626' : '#94A3B8'}
                  />
                  <Text style={styles.checkText}>
                    I accept to pay the commission of {formatNaira(preview.commission_kobo)}
                  </Text>
                </Pressable>

                <Text style={styles.finalNote}>This cannot be undone.</Text>
              </>
            ) : null}

            {error ? (
              <View style={styles.alert}>
                <Ionicons name="alert-circle" size={16} color={colors.danger} />
                <Text style={styles.alertText}>{error}</Text>
              </View>
            ) : null}
          </ScrollView>

          <View style={styles.actions}>
            <Button onPress={onClose} variant="secondary" size="md" style={{ flex: 1 }} disabled={submitting}>
              Keep Delivering
            </Button>
            <Button
              onPress={handleConfirm}
              loading={submitting}
              disabled={!canConfirm}
              variant="danger"
              size="md"
              style={{ flex: 1 }}
            >
              Cancel Trip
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
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  iconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 17, fontWeight: '800', color: colors.charcoal },
  sub: { fontSize: 12, color: colors.muted, marginTop: 1 },
  body: { flexGrow: 0 },
  loader: { marginVertical: 24 },
  chargeBox: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
  },
  chargeLabel: { fontSize: 10, fontWeight: '800', color: '#991B1B', letterSpacing: 0.4 },
  chargeAmount: { fontSize: 24, fontWeight: '800', color: '#991B1B', marginTop: 2 },
  chargeBody: { fontSize: 12, color: '#475569', lineHeight: 17, marginTop: 4 },
  warnBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 12,
    padding: 10,
    marginBottom: 10,
  },
  warnBoxDanger: { backgroundColor: '#FEF2F2', borderColor: '#FECACA' },
  warnText: { flex: 1, fontSize: 12.5, fontWeight: '700', color: '#92400E', lineHeight: 17 },
  warnTextDanger: { color: '#B91C1C' },
  fieldLabel: { fontSize: 10, fontWeight: '800', color: colors.muted, letterSpacing: 0.4, marginBottom: 6, marginTop: 4 },
  input: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    fontSize: 12.5,
    color: colors.charcoal,
    minHeight: 50,
    textAlignVertical: 'top',
  },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12 },
  checkText: { flex: 1, fontSize: 13, fontWeight: '700', color: colors.charcoal },
  finalNote: { fontSize: 12, color: '#EF4444', fontWeight: '700', marginTop: 8 },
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
  retry: { fontSize: 12.5, fontWeight: '800', color: colors.danger },
  actions: { flexDirection: 'row', gap: 10, marginTop: 14 },
});
