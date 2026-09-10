import React, { useEffect, useState, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  Pressable,
  Animated,
  SafeAreaView,
  StatusBar,
  Dimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, spacing, radius, typography } from '../lib/theme';
import { activeCallManager } from '../lib/activeCallManager';

const { width } = Dimensions.get('window');

function formatDuration(totalSeconds) {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function ActiveCallModal() {
  const [callState, setCallState] = useState(activeCallManager.getState());

  // Animation refs
  const pulseAnim1 = useRef(new Animated.Value(1)).current;
  const pulseAnim2 = useRef(new Animated.Value(1)).current;
  const pulseAnim3 = useRef(new Animated.Value(1)).current;

  // Waveform bar animated values
  const wave1 = useRef(new Animated.Value(0.3)).current;
  const wave2 = useRef(new Animated.Value(0.7)).current;
  const wave3 = useRef(new Animated.Value(0.4)).current;
  const wave4 = useRef(new Animated.Value(0.9)).current;
  const wave5 = useRef(new Animated.Value(0.5)).current;

  useEffect(() => {
    const unsubscribe = activeCallManager.subscribe((state) => {
      setCallState({ ...state });
    });
    return unsubscribe;
  }, []);

  // Multi-tier Concentric Pulse Animation
  useEffect(() => {
    if (callState.status === 'ringing' || callState.status === 'connecting') {
      const createPulse = (anim, delay) => {
        return Animated.loop(
          Animated.sequence([
            Animated.delay(delay),
            Animated.timing(anim, {
              toValue: 1.45,
              duration: 1600,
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

      const loop1 = createPulse(pulseAnim1, 0);
      const loop2 = createPulse(pulseAnim2, 400);
      const loop3 = createPulse(pulseAnim3, 800);

      loop1.start();
      loop2.start();
      loop3.start();

      return () => {
        loop1.stop();
        loop2.stop();
        loop3.stop();
      };
    } else {
      pulseAnim1.setValue(1);
      pulseAnim2.setValue(1);
      pulseAnim3.setValue(1);
    }
  }, [callState.status]);

  // Audio Waveform modulation when connected
  useEffect(() => {
    if (callState.status === 'connected' || callState.status === 'accepted') {
      const animateBar = (anim, minVal, maxVal, dur) => {
        return Animated.loop(
          Animated.sequence([
            Animated.timing(anim, {
              toValue: maxVal,
              duration: dur,
              useNativeDriver: true,
            }),
            Animated.timing(anim, {
              toValue: minVal,
              duration: dur,
              useNativeDriver: true,
            }),
          ])
        );
      };

      const w1 = animateBar(wave1, 0.2, 0.9, 320);
      const w2 = animateBar(wave2, 0.3, 1.0, 420);
      const w3 = animateBar(wave3, 0.2, 0.7, 360);
      const w4 = animateBar(wave4, 0.4, 1.0, 480);
      const w5 = animateBar(wave5, 0.2, 0.8, 390);

      w1.start();
      w2.start();
      w3.start();
      w4.start();
      w5.start();

      return () => {
        w1.stop();
        w2.stop();
        w3.stop();
        w4.stop();
        w5.stop();
      };
    }
  }, [callState.status]);

  if (!callState.visible) return null;

  const {
    status,
    customerName,
    orderRef,
    durationSeconds,
    isMuted,
    isSpeaker,
    errorMessage,
  } = callState;

  const isRinging = status === 'ringing' || status === 'connecting';
  const isConnected = status === 'connected' || status === 'accepted';

  let statusText = 'Connecting...';
  let statusBadgeBg = 'rgba(255, 255, 255, 0.08)';
  let statusBadgeColor = '#94A3B8';

  if (status === 'ringing') {
    statusText = 'Ringing Customer...';
    statusBadgeBg = 'rgba(56, 189, 248, 0.15)';
    statusBadgeColor = '#38BDF8';
  } else if (isConnected) {
    statusText = `Connected • ${formatDuration(durationSeconds)}`;
    statusBadgeBg = 'rgba(16, 185, 129, 0.16)';
    statusBadgeColor = '#34D399';
  } else if (status === 'declined') {
    statusText = 'Call Declined';
    statusBadgeBg = 'rgba(239, 68, 68, 0.16)';
    statusBadgeColor = '#F87171';
  } else if (status === 'ended') {
    statusText = 'Call Ended';
    statusBadgeBg = 'rgba(239, 68, 68, 0.16)';
    statusBadgeColor = '#F87171';
  } else if (status === 'failed') {
    statusText = errorMessage || 'Call Failed';
    statusBadgeBg = 'rgba(239, 68, 68, 0.16)';
    statusBadgeColor = '#F87171';
  }

  const getInitials = (name) => {
    if (!name) return 'C';
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return name.slice(0, 2).toUpperCase();
  };

  return (
    <Modal
      visible={callState.visible}
      animationType="slide"
      transparent={false}
      onRequestClose={() => activeCallManager.endCurrentCall()}
    >
      <StatusBar barStyle="light-content" backgroundColor="#070D18" />
      <SafeAreaView style={styles.container}>
        {/* Background Ambient Glows */}
        <View style={styles.glowTop} />
        <View style={styles.glowBottom} />

        {/* Top Header Information */}
        <View style={styles.topBar}>
          <View style={styles.securityPill}>
            <Ionicons name="lock-closed" size={12} color="#34D399" />
            <Text style={styles.securityText}>End-to-End Encrypted HD Voice</Text>
          </View>

          {orderRef ? (
            <View style={styles.orderRefPill}>
              <Ionicons name="cube-outline" size={13} color="#94A3B8" />
              <Text style={styles.orderRefText}>Order {orderRef}</Text>
            </View>
          ) : null}
        </View>

        {/* Center Caller Profile */}
        <View style={styles.centerArea}>
          {/* Animated Avatar with Concentric Pulse Rings */}
          <View style={styles.avatarContainer}>
            {isRinging ? (
              <>
                <Animated.View
                  style={[
                    styles.pulseRing,
                    {
                      transform: [{ scale: pulseAnim1 }],
                      opacity: pulseAnim1.interpolate({
                        inputRange: [1, 1.45],
                        outputRange: [0.45, 0],
                      }),
                    },
                  ]}
                />
                <Animated.View
                  style={[
                    styles.pulseRing,
                    {
                      transform: [{ scale: pulseAnim2 }],
                      opacity: pulseAnim2.interpolate({
                        inputRange: [1, 1.45],
                        outputRange: [0.35, 0],
                      }),
                    },
                  ]}
                />
                <Animated.View
                  style={[
                    styles.pulseRing,
                    {
                      transform: [{ scale: pulseAnim3 }],
                      opacity: pulseAnim3.interpolate({
                        inputRange: [1, 1.45],
                        outputRange: [0.25, 0],
                      }),
                    },
                  ]}
                />
              </>
            ) : null}

            <View style={[styles.avatarCircle, isConnected && styles.avatarCircleConnected]}>
              <Text style={styles.avatarInitials}>{getInitials(customerName)}</Text>
            </View>
          </View>

          {/* Caller Details */}
          <Text style={styles.callerName} numberOfLines={1}>
            {customerName || 'Customer'}
          </Text>
          <Text style={styles.callerSub}>Active Order Customer</Text>

          {/* Status Badge */}
          <View style={[styles.statusBadge, { backgroundColor: statusBadgeBg }]}>
            {isConnected ? (
              <View style={styles.pulsingLiveDot} />
            ) : isRinging ? (
              <Ionicons name="radio-outline" size={14} color="#38BDF8" />
            ) : null}
            <Text style={[styles.statusBadgeText, { color: statusBadgeColor }]}>
              {statusText}
            </Text>
          </View>

          {/* Live Audio Waveform when Connected */}
          {isConnected ? (
            <View style={styles.waveformRow}>
              {[wave1, wave2, wave3, wave4, wave5].map((w, idx) => (
                <Animated.View
                  key={idx}
                  style={[
                    styles.waveBar,
                    {
                      transform: [{ scaleY: w }],
                    },
                  ]}
                />
              ))}
            </View>
          ) : null}
        </View>

        {/* Bottom Control Island */}
        <View style={styles.bottomControls}>
          <View style={styles.controlsRow}>
            {/* Mute Button */}
            <View style={styles.controlItem}>
              <Pressable
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                  activeCallManager.toggleMute();
                }}
                style={({ pressed }) => [
                  styles.controlBtn,
                  isMuted && styles.controlBtnMuted,
                  pressed && styles.controlBtnPressed,
                ]}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={isMuted ? 'Unmute microphone' : 'Mute microphone'}
              >
                <Ionicons
                  name={isMuted ? 'mic-off' : 'mic'}
                  size={26}
                  color={isMuted ? '#EF4444' : '#FFFFFF'}
                />
              </Pressable>
              <Text style={styles.controlLabel}>{isMuted ? 'Muted' : 'Mute'}</Text>
            </View>

            {/* Prominent Hang Up Button */}
            <View style={styles.controlItem}>
              <Pressable
                onPress={() => {
                  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
                  activeCallManager.endCurrentCall();
                }}
                style={({ pressed }) => [
                  styles.endCallBtn,
                  pressed && styles.endCallBtnPressed,
                ]}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel="End call"
              >
                <Ionicons name="call" size={34} color="#FFFFFF" style={styles.endCallIcon} />
              </Pressable>
              <Text style={[styles.controlLabel, { color: '#F87171' }]}>End Call</Text>
            </View>

            {/* Speaker Button */}
            <View style={styles.controlItem}>
              <Pressable
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                  activeCallManager.toggleSpeaker();
                }}
                style={({ pressed }) => [
                  styles.controlBtn,
                  isSpeaker && styles.controlBtnSpeakerActive,
                  pressed && styles.controlBtnPressed,
                ]}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={isSpeaker ? 'Turn off speaker' : 'Turn on speaker'}
              >
                <Ionicons
                  name={isSpeaker ? 'volume-high' : 'volume-medium'}
                  size={26}
                  color={isSpeaker ? '#34D399' : '#FFFFFF'}
                />
              </Pressable>
              <Text style={styles.controlLabel}>{isSpeaker ? 'Speaker' : 'Earpiece'}</Text>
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
    backgroundColor: '#070D18',
    justifyContent: 'space-between',
    position: 'relative',
    overflow: 'hidden',
  },
  glowTop: {
    position: 'absolute',
    top: -120,
    alignSelf: 'center',
    width: width * 1.2,
    height: 300,
    borderRadius: 150,
    backgroundColor: 'rgba(11, 91, 79, 0.22)',
    opacity: 0.7,
  },
  glowBottom: {
    position: 'absolute',
    bottom: -100,
    alignSelf: 'center',
    width: width * 1.1,
    height: 260,
    borderRadius: 130,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    opacity: 0.8,
  },
  topBar: {
    alignItems: 'center',
    gap: 8,
    marginTop: spacing.md,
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
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  securityText: {
    fontSize: 11,
    color: '#E2E8F0',
    fontWeight: '600',
    letterSpacing: 0.3,
  },
  orderRefPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: radius.full,
  },
  orderRefText: {
    fontSize: 12,
    color: '#94A3B8',
    fontWeight: '600',
  },
  centerArea: {
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
    paddingHorizontal: spacing.xl,
    zIndex: 10,
  },
  avatarContainer: {
    width: 170,
    height: 170,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.lg,
    position: 'relative',
  },
  pulseRing: {
    position: 'absolute',
    width: 160,
    height: 160,
    borderRadius: 80,
    backgroundColor: '#00A884',
  },
  avatarCircle: {
    width: 116,
    height: 116,
    borderRadius: 58,
    backgroundColor: '#131F33',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.4,
    shadowRadius: 16,
    elevation: 8,
  },
  avatarCircleConnected: {
    borderColor: '#00A884',
  },
  avatarInitials: {
    fontSize: 38,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 1,
  },
  callerName: {
    fontSize: 27,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -0.4,
    textAlign: 'center',
    marginBottom: 4,
  },
  callerSub: {
    fontSize: 14,
    color: '#94A3B8',
    fontWeight: '500',
    marginBottom: spacing.md,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  pulsingLiveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#34D399',
  },
  statusBadgeText: {
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  waveformRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 28,
    marginTop: spacing.md,
  },
  waveBar: {
    width: 4,
    height: 24,
    borderRadius: 2,
    backgroundColor: '#34D399',
  },
  bottomControls: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xl + 10,
    zIndex: 10,
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    width: '100%',
  },
  controlItem: {
    alignItems: 'center',
    gap: 8,
  },
  controlBtn: {
    width: 66,
    height: 66,
    borderRadius: 33,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  controlBtnMuted: {
    backgroundColor: 'rgba(239, 68, 68, 0.2)',
    borderColor: '#EF4444',
  },
  controlBtnSpeakerActive: {
    backgroundColor: 'rgba(16, 185, 129, 0.22)',
    borderColor: '#34D399',
  },
  controlBtnPressed: {
    opacity: 0.75,
    transform: [{ scale: 0.95 }],
  },
  controlLabel: {
    fontSize: 12,
    color: '#CBD5E1',
    fontWeight: '600',
  },
  endCallBtn: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: '#DC2626',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#EF4444',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.5,
    shadowRadius: 14,
    elevation: 10,
  },
  endCallBtnPressed: {
    backgroundColor: '#B91C1C',
    transform: [{ scale: 0.93 }],
  },
  endCallIcon: {
    transform: [{ rotate: '135deg' }],
  },
});
