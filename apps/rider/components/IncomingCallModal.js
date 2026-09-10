import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, spacing, radius, typography, elevation } from '../lib/theme';
import { Button } from './Button';
import { session } from '../lib/session';
import { subscribeToIncomingCalls, acceptCall, declineCall } from '../lib/calls';
import { activeCallManager } from '../lib/activeCallManager';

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
          if (call && call.status === 'ringing') {
            setIncomingCall(call);
            setVisible(true);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
          }
        });
      }
    });

    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, []);

  if (!incomingCall || !visible) return null;

  const handleAccept = async () => {
    if (answering || declining) return;
    setAnswering(true);
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      const callToAnswer = incomingCall;
      setVisible(false);
      await activeCallManager.acceptIncomingCall(callToAnswer, 'Customer');
    } catch (err) {
      console.warn('[IncomingCall] accept error:', err.message);
      setVisible(false);
    } finally {
      setAnswering(false);
    }
  };

  const handleDecline = async () => {
    if (answering || declining) return;
    setDeclining(true);
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      await declineCall(incomingCall.id);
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
              icon={<Ionicons name="close" size={18} color={colors.white} />}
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
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    justifyContent: 'flex-end',
    padding: spacing.md,
    paddingBottom: spacing.xl,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: spacing.lg,
    ...elevation.lg,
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
  },
  callerMeta: {
    flex: 1,
  },
  incomingLabel: {
    ...typography.micro,
    color: colors.green,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  callerName: {
    ...typography.titleSm,
    color: colors.charcoal,
    marginTop: 2,
  },
  callerSub: {
    ...typography.caption,
    color: colors.muted,
    marginTop: 2,
  },
  actions: {
    gap: spacing.sm,
  },
  declineBtn: {
    marginTop: 2,
  },
});
