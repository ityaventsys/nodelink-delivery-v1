import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, spacing, radius, typography, elevation } from '../lib/theme';
import { Button } from './Button';
import { session } from '../lib/session';
import { subscribeToIncomingCalls, declineCall, cancelCall } from '../lib/calls';
import { activeCallManager } from '../lib/activeCallManager';
import { callSoundManager } from '../lib/callSoundManager';

export function IncomingCallModal() {
  const [incomingCall, setIncomingCall] = useState(null);
  const [visible, setVisible] = useState(false);
  const [answering, setAnswering] = useState(false);
  const [declining, setDeclining] = useState(false);

  useEffect(() => {
    let unsubscribe = null;

    session.get().then((sess) => {
      if (sess?.riderId) {
        unsubscribe = subscribeToIncomingCalls(sess.riderId, (call) => {
          if (!call || call.status !== 'ringing') return;

          // If the rider is already managing this call via ActiveCallModal, don't show incoming popup
          const activeState = activeCallManager.getState();
          if (activeState.visible && activeState.callId === call.id) {
            return;
          }

          // Incoming call from customer
          setIncomingCall(call);
          setVisible(true);
          callSoundManager.playRingtone().catch(() => {});
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
        });
      }
    });

    return () => {
      if (unsubscribe) unsubscribe();
      callSoundManager.stopAll().catch(() => {});
    };
  }, []);

  if (!incomingCall || !visible) return null;

  const handleAccept = async () => {
    if (answering || declining) return;
    setAnswering(true);
    callSoundManager.stopAll().catch(() => {});

    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      const callToAnswer = incomingCall;
      setVisible(false);
      await activeCallManager.acceptIncomingCall(callToAnswer, 'Customer');
    } catch (err) {
      console.warn('[IncomingCall] accept error:', err.message);
      setVisible(false);
      Alert.alert('Unable to Answer Call', err.message || 'The call could not be accepted. Please try again.');
    } finally {
      setAnswering(false);
    }
  };

  const handleDecline = async () => {
    if (answering || declining) return;
    setDeclining(true);
    callSoundManager.stopAll().catch(() => {});

    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      // Callee declines, caller cancels
      if (incomingCall.initiator === 'customer') {
        await declineCall(incomingCall.id).catch(() => {});
      } else {
        await cancelCall(incomingCall.id).catch(() => {});
      }
      setVisible(false);
    } catch (err) {
      console.warn('[IncomingCall] decline error:', err.message);
      setVisible(false);
    } finally {
      setDeclining(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={handleDecline}>
      <View style={styles.overlay}>
        <View style={styles.card}>
          <View style={styles.callerRow}>
            <View style={styles.iconWrap}>
              <Ionicons name="call" size={28} color={colors.white} />
            </View>
            <View style={styles.callerMeta}>
              <Text style={styles.incomingLabel}>INCOMING VOICE CALL</Text>
              <Text style={styles.callerName}>Customer on Active Delivery</Text>
              <Text style={styles.callerSub}>Free in-app call via NodeLink</Text>
            </View>
          </View>

          <View style={styles.actions}>
            <Button
              onPress={handleAccept}
              loading={answering}
              disabled={answering || declining}
              variant="primary"
              size="lg"
              block
              icon={<Ionicons name="call" size={18} color={colors.white} />}
            >
              Answer Call
            </Button>

            <Button
              onPress={handleDecline}
              loading={declining}
              disabled={answering || declining}
              variant="danger"
              size="md"
              block
              style={styles.declineBtn}
            >
              Decline
            </Button>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    justifyContent: 'flex-end',
    padding: spacing.md,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: spacing.lg,
    ...elevation.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  callerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.lg,
  },
  iconWrap: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
    ...elevation.md,
  },
  callerMeta: {
    flex: 1,
  },
  incomingLabel: {
    ...typography.label,
    color: colors.green,
    letterSpacing: 0.8,
    marginBottom: 2,
  },
  callerName: {
    ...typography.headline,
    color: colors.charcoal,
    fontSize: 18,
    marginBottom: 2,
  },
  callerSub: {
    ...typography.caption,
    color: colors.muted,
  },
  actions: {
    gap: spacing.sm,
  },
  declineBtn: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: colors.red,
  },
});
