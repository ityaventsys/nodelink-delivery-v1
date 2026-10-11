import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TextInput, StyleSheet, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Button } from './Button';
import { fetchReturnAndClaim, fileReturnClaim } from '../lib/returns';
import { formatKobo } from '../lib/payments';

// Claim for payment on a return the sender REJECTED (portal 0095). An
// accepted return is paid in cash at the handover, so this renders nothing
// for it. One claim per order, from the rejection until 48h after the node
// agent confirmed the package; an admin decides it.

const MIN_CHARS = 10;
const MAX_CHARS = 2000;

/**
 * @param {{ orderId: string, onFiled?: (claim: object) => void }} props
 */
export function ReturnClaimCard({ orderId, onFiled }) {
  const [loading, setLoading] = useState(true);
  const [ret, setRet] = useState(null);
  const [claim, setClaim] = useState(null);
  const [writing, setWriting] = useState(false);
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!orderId) return;
    try {
      const res = await fetchReturnAndClaim(orderId);
      setRet(res.ret);
      setClaim(res.claim);
    } catch (_) {
      // leave what we have
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    setLoading(true);
    load();
  }, [load]);

  const handleSubmit = async () => {
    const text = message.trim();
    if (text.length < MIN_CHARS) {
      setError(`Explain your claim in at least ${MIN_CHARS} characters.`);
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const filed = await fileReturnClaim(orderId, text);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setClaim(filed);
      setWriting(false);
      setMessage('');
      if (onFiled) onFiled(filed);
    } catch (err) {
      if (err?.hint === 'claim_exists') load();
      setError(err?.message || 'Could not file the claim.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.card}>
        <ActivityIndicator size="small" color="#64748B" />
      </View>
    );
  }

  // Only a rejected return can be claimed for, and never the rider's own
  // trip cancel (portal 0113).
  if (!claim && (!ret?.rejected_at || ret.reason_code === 'rider_cancelled')) return null;

  if (claim) {
    const won = claim.status === 'won';
    const lost = claim.status === 'lost';
    return (
      <View style={[styles.card, won && styles.cardWon, lost && styles.cardLost]}>
        <View style={styles.headerRow}>
          <Ionicons
            name={won ? 'checkmark-circle' : lost ? 'close-circle' : 'time'}
            size={16}
            color={won ? '#059669' : lost ? '#DC2626' : '#B45309'}
          />
          <Text style={styles.title}>
            {won ? 'Claim approved' : lost ? 'Claim not approved' : 'Claim under review'}
          </Text>
        </View>
        <Text style={styles.body}>
          {won
            ? `NodeLink will pay you ${formatKobo(claim.rider_amount_kobo || 0)} for this order. It is paid out like an online order.`
            : lost
            ? 'No payment is due for this order.'
            : 'An admin is reviewing your claim. You will be notified of the decision.'}
        </Text>
        {claim.decision_note ? <Text style={styles.note}>Admin note: {claim.decision_note}</Text> : null}
      </View>
    );
  }

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <Ionicons name="document-text" size={16} color="#B45309" />
        <Text style={styles.title}>Claim payment for this return</Text>
      </View>
      <Text style={styles.body}>
        The sender rejected the package, so no cash was paid. Tell NodeLink what happened and an admin will decide.
        You have 48 hours after the node agent confirms the package.
      </Text>
      {ret?.rejection_reason ? <Text style={styles.note}>Sender's reason: {ret.rejection_reason}</Text> : null}

      {writing ? (
        <>
          <TextInput
            value={message}
            onChangeText={(t) => {
              setMessage(t);
              if (error) setError('');
            }}
            placeholder="e.g. The package was sealed when I collected it. The receiver never answered 4 calls."
            placeholderTextColor="#94A3B8"
            style={styles.input}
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
              Submit Claim
            </Button>
          </View>
        </>
      ) : (
        <>
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <Button onPress={() => setWriting(true)} variant="secondary" size="md" block style={{ marginTop: 10 }}>
            File a Claim
          </Button>
        </>
      )}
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
  },
  cardWon: { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' },
  cardLost: { backgroundColor: '#FEF2F2', borderColor: '#FECACA' },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { fontSize: 13, fontWeight: '800', color: '#0F172A' },
  body: { fontSize: 12, color: '#475569', lineHeight: 17, marginTop: 4 },
  note: { fontSize: 12, color: '#334155', fontWeight: '600', marginTop: 6 },
  input: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 10,
    minHeight: 84,
    fontSize: 13,
    color: '#0F172A',
    textAlignVertical: 'top',
    marginTop: 10,
  },
  error: { fontSize: 12, color: '#DC2626', fontWeight: '600', marginTop: 6 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 10 },
});
