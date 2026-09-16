import React, { useEffect, useState, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  Alert,
  Pressable,
  Animated,
  StatusBar,
  SafeAreaView,
  Dimensions,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, spacing, radius } from '../lib/theme';
import { session } from '../lib/session';
import { supabase } from '../lib/supabaseClient';
import { ensureRiderSession } from '../lib/authSession';
import { subscribeToIncomingCalls, subscribeToCall, declineCall, cancelCall } from '../lib/calls';
import { activeCallManager } from '../lib/activeCallManager';
import { callSoundManager } from '../lib/callSoundManager';
import {
  postIncomingCallNotification,
  dismissIncomingCallNotification,
} from '../lib/notifications';

const { width } = Dimensions.get('window');

export function IncomingCallModal() {
  const [incomingCall, setIncomingCall] = useState(null);
  const [visible, setVisible] = useState(false);
  const [answering, setAnswering] = useState(false);
  const [declining, setDeclining] = useState(false);

  // Pulse animation refs
  const pulse1 = useRef(new Animated.Value(1)).current;
  const pulse2 = useRef(new Animated.Value(1)).current;
  const pulse3 = useRef(new Animated.Value(1)).current;
  const acceptBtnPulse = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    let unsubscribe = null;
    let isMounted = true;

    async function setupSub() {
      await ensureRiderSession().catch(() => {});
      const sess = await session.get();
      if (!isMounted || !sess?.riderId) return;

      if (unsubscribe) unsubscribe();
      unsubscribe = subscribeToIncomingCalls(sess.riderId, (call) => {
        if (!call || call.status !== 'ringing') return;

        // If the rider is already managing this call via ActiveCallModal, don't show incoming popup
        const activeState = activeCallManager.getState();
        if (activeState.visible && activeState.callId === call.id) {
          return;
        }

        // If rider is ALREADY on an active call, reject new call as busy so it does not collide
        if (activeCallManager.isCallActive() && activeState.callId !== call.id) {
          console.info('[IncomingCallModal] Rider is busy on another call. Declining incoming call:', call.id);
          declineCall(call.id, 'busy').catch(() => {});
          return;
        }

        // Register incoming call in activeCallManager so outbound calls are blocked
        activeCallManager.setIncomingCall(call, 'Customer');

        // Incoming call from customer
        setIncomingCall(call);
        setVisible(true);
        callSoundManager.playRingtone().catch(() => {});
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});

        // Post high-priority heads-up call notification (displays over other apps and on lock screen)
        postIncomingCallNotification({
          callId: call.id,
          orderId: call.order_id,
          callerName: 'Customer',
          orderRef: call.order_id ? call.order_id.slice(0, 8).toUpperCase() : undefined,
        }).catch((err) => {
          console.warn('[IncomingCallModal] postIncomingCallNotification failed:', err?.message || err);
        });
      });
    }

    setupSub();

    const { data: authSub } = supabase.auth.onAuthStateChange(() => {
      setupSub();
    });

    return () => {
      isMounted = false;
      if (unsubscribe) unsubscribe();
      authSub?.subscription?.unsubscribe();
      activeCallManager.clearIncomingCall();
      callSoundManager.stopAll().catch(() => {});
      dismissIncomingCallNotification().catch(() => {});
    };
  }, []);

  // Auto-dismiss if incoming call is canceled or ended by caller while ringing
  useEffect(() => {
    if (!incomingCall?.id || !visible) return;
    const unsub = subscribeToCall(incomingCall.id, {
      onCallUpdate: (updated) => {
        if (updated?.status && updated.status !== 'ringing') {
          setVisible(false);
          dismissIncomingCallNotification(incomingCall.id).catch(() => {});
          activeCallManager.clearIncomingCall();
          setIncomingCall(null);
          callSoundManager.stopAll().catch(() => {});
        }
      },
    });
    return () => {
      unsub();
    };
  }, [incomingCall?.id, visible]);

  // Continuous Concentric Pulse Animations while Ringing
  useEffect(() => {
    if (visible) {
      const createRingPulse = (anim, delay) => {
        return Animated.loop(
          Animated.sequence([
            Animated.delay(delay),
            Animated.timing(anim, {
              toValue: 1.55,
              duration: 1800,
              useNativeDriver: true,
            }),
            Animated.timing(anim, {
              toValue: 1,
              duration: 0,
              useNativeDriver: true,
            }),
          ])
        );
      };

      const p1 = createRingPulse(pulse1, 0);
      const p2 = createRingPulse(pulse2, 450);
      const p3 = createRingPulse(pulse3, 900);

      const btnLoop = Animated.loop(
        Animated.sequence([
          Animated.timing(acceptBtnPulse, {
            toValue: 1.08,
            duration: 700,
            useNativeDriver: true,
          }),
          Animated.timing(acceptBtnPulse, {
            toValue: 1,
            duration: 700,
            useNativeDriver: true,
          }),
        ])
      );

      p1.start();
      p2.start();
      p3.start();
      btnLoop.start();

      return () => {
        p1.stop();
        p2.stop();
        p3.stop();
        btnLoop.stop();
      };
    } else {
      pulse1.setValue(1);
      pulse2.setValue(1);
      pulse3.setValue(1);
      acceptBtnPulse.setValue(1);
    }
  }, [visible]);

  if (!incomingCall || !visible) return null;

  const handleAccept = async () => {
    if (answering || declining) return;
    setAnswering(true);
    callSoundManager.stopAll().catch(() => {});
    if (incomingCall?.id) {
      dismissIncomingCallNotification(incomingCall.id).catch(() => {});
    }

    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
      const callToAnswer = incomingCall;
      activeCallManager.clearIncomingCall();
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
    activeCallManager.clearIncomingCall();
    if (incomingCall?.id) {
      dismissIncomingCallNotification(incomingCall.id).catch(() => {});
    }

    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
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
    <Modal
      visible={visible}
      animationType="fade"
      transparent={false}
      onRequestClose={handleDecline}
    >
      <StatusBar barStyle="light-content" backgroundColor="#060B14" />
      <SafeAreaView style={styles.container}>
        {/* Ambient Dark Atmospheric Glows */}
        <View style={styles.glowTop} />
        <View style={styles.glowBottom} />

        {/* Top Header Information */}
        <View style={styles.header}>
          <View style={styles.securityPill}>
            <View style={styles.liveGreenDot} />
            <Ionicons name="shield-checkmark" size={13} color="#34D399" />
            <Text style={styles.securityText}>NodeLink Secure Voice • Encrypted</Text>
          </View>
          <Text style={styles.incomingBadge}>INCOMING DELIVERY CALL</Text>
          {incomingCall.order_id ? (
            <View style={styles.orderRefPill}>
              <Ionicons name="cube-outline" size={12} color="#94A3B8" />
              <Text style={styles.orderRefText}>#{incomingCall.order_id.slice(0, 8).toUpperCase()}</Text>
            </View>
          ) : null}
        </View>

        {/* Center Caller Stage */}
        <View style={styles.centerStage}>
          {/* Concentric Animated Pulse Avatar */}
          <View style={styles.avatarWrap}>
            <Animated.View
              style={[
                styles.pulseRing,
                {
                  transform: [{ scale: pulse1 }],
                  opacity: pulse1.interpolate({
                    inputRange: [1, 1.55],
                    outputRange: [0.45, 0],
                  }),
                },
              ]}
            />
            <Animated.View
              style={[
                styles.pulseRing,
                {
                  transform: [{ scale: pulse2 }],
                  opacity: pulse2.interpolate({
                    inputRange: [1, 1.55],
                    outputRange: [0.35, 0],
                  }),
                },
              ]}
            />
            <Animated.View
              style={[
                styles.pulseRing,
                {
                  transform: [{ scale: pulse3 }],
                  opacity: pulse3.interpolate({
                    inputRange: [1, 1.55],
                    outputRange: [0.25, 0],
                  }),
                },
              ]}
            />

            <View style={styles.avatarCircle}>
              <Text style={styles.avatarInitials}>C</Text>
            </View>
          </View>

          {/* Caller Details */}
          <Text style={styles.callerTitle}>Customer</Text>
          <Text style={styles.callerSubtitle}>Active Delivery Handoff</Text>

          {/* Free Call Pill */}
          <View style={styles.callTypePill}>
            <Ionicons name="cellular" size={13} color="#38BDF8" />
            <Text style={styles.callTypePillText}>Free In-App HD Audio</Text>
          </View>
        </View>

        {/* Bottom Call Action Dock */}
        <View style={styles.actionDock}>
          <View style={styles.actionRow}>
            {/* Decline Button */}
            <View style={styles.actionBtnWrap}>
              <Pressable
                onPress={handleDecline}
                disabled={declining || answering}
                style={({ pressed }) => [
                  styles.declineBtn,
                  pressed && styles.btnPressed,
                ]}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel="Decline Call"
              >
                {declining ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Ionicons
                    name="call"
                    size={32}
                    color="#FFFFFF"
                    style={styles.hangupIcon}
                  />
                )}
              </Pressable>
              <Text style={styles.declineLabel}>Decline</Text>
            </View>

            {/* Accept Button */}
            <View style={styles.actionBtnWrap}>
              <Animated.View style={{ transform: [{ scale: acceptBtnPulse }] }}>
                <Pressable
                  onPress={handleAccept}
                  disabled={declining || answering}
                  style={({ pressed }) => [
                    styles.acceptBtn,
                    pressed && styles.btnPressed,
                  ]}
                  hitSlop={12}
                  accessibilityRole="button"
                  accessibilityLabel="Accept Call"
                >
                  {answering ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Ionicons name="call" size={34} color="#FFFFFF" />
                  )}
                </Pressable>
              </Animated.View>
              <Text style={styles.acceptLabel}>Accept</Text>
            </View>
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#060B14',
    justifyContent: 'space-between',
    position: 'relative',
    overflow: 'hidden',
  },
  glowTop: {
    position: 'absolute',
    top: -100,
    alignSelf: 'center',
    width: width * 1.2,
    height: 280,
    borderRadius: 140,
    backgroundColor: 'rgba(11, 91, 79, 0.28)',
    opacity: 0.8,
  },
  glowBottom: {
    position: 'absolute',
    bottom: -80,
    alignSelf: 'center',
    width: width * 1.1,
    height: 240,
    borderRadius: 120,
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
    opacity: 0.6,
  },
  header: {
    alignItems: 'center',
    marginTop: spacing.lg,
    gap: 8,
    zIndex: 10,
  },
  securityPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.07)',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
  },
  liveGreenDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#34D399',
  },
  securityText: {
    fontSize: 12,
    color: '#E2E8F0',
    fontWeight: '600',
    letterSpacing: 0.2,
  },
  incomingBadge: {
    fontSize: 13,
    color: '#38BDF8',
    fontWeight: '700',
    letterSpacing: 1.2,
    marginTop: 4,
  },
  orderRefPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    marginTop: 4,
  },
  orderRefText: {
    fontSize: 12,
    color: '#94A3B8',
    fontWeight: '600',
  },
  centerStage: {
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
    paddingHorizontal: spacing.xl,
    zIndex: 10,
  },
  avatarWrap: {
    width: 180,
    height: 180,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.lg,
    position: 'relative',
  },
  pulseRing: {
    position: 'absolute',
    width: 150,
    height: 150,
    borderRadius: 75,
    backgroundColor: '#00A884',
  },
  avatarCircle: {
    width: 124,
    height: 124,
    borderRadius: 62,
    backgroundColor: '#111D30',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: 'rgba(52, 211, 153, 0.5)',
    shadowColor: '#10B981',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 18,
    elevation: 8,
  },
  avatarInitials: {
    fontSize: 48,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 2,
  },
  callerTitle: {
    fontSize: 30,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -0.5,
    textAlign: 'center',
    marginBottom: 4,
  },
  callerSubtitle: {
    fontSize: 15,
    color: '#94A3B8',
    fontWeight: '500',
    marginBottom: spacing.md,
  },
  callTypePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(56, 189, 248, 0.12)',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.2)',
  },
  callTypePillText: {
    fontSize: 12,
    color: '#38BDF8',
    fontWeight: '600',
  },
  actionDock: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xl + 20,
    zIndex: 10,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    width: '100%',
    paddingHorizontal: spacing.md,
  },
  actionBtnWrap: {
    alignItems: 'center',
    gap: 12,
  },
  declineBtn: {
    width: 74,
    height: 74,
    borderRadius: 37,
    backgroundColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#EF4444',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.45,
    shadowRadius: 16,
    elevation: 8,
  },
  acceptBtn: {
    width: 78,
    height: 78,
    borderRadius: 39,
    backgroundColor: '#10B981',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#10B981',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.5,
    shadowRadius: 18,
    elevation: 10,
  },
  btnPressed: {
    opacity: 0.8,
    transform: [{ scale: 0.94 }],
  },
  hangupIcon: {
    transform: [{ rotate: '135deg' }],
  },
  declineLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: '#F87171',
    letterSpacing: 0.2,
  },
  acceptLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: '#34D399',
    letterSpacing: 0.2,
  },
});
