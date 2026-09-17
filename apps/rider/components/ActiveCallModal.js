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
import { colors, spacing, radius } from '../lib/theme';
import { activeCallManager } from '../lib/activeCallManager';
import {
  postOngoingCallNotification,
  dismissOngoingCallNotification,
} from '../lib/notifications';

const { width } = Dimensions.get('window');

function formatDuration(totalSeconds) {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function ActiveCallModal() {
  const [callState, setCallState] = useState(activeCallManager.getState());
  const [isMinimized, setIsMinimized] = useState(false);

  // Animation refs for ringing pulse
  const pulse1 = useRef(new Animated.Value(1)).current;
  const pulse2 = useRef(new Animated.Value(1)).current;
  const pulse3 = useRef(new Animated.Value(1)).current;

  // 9-Bar Dynamic Audio Waveform values - more sophisticated pattern
  const waves = [
    useRef(new Animated.Value(0.25)).current,
    useRef(new Animated.Value(0.55)).current,
    useRef(new Animated.Value(0.35)).current,
    useRef(new Animated.Value(0.85)).current,
    useRef(new Animated.Value(1.0)).current,
    useRef(new Animated.Value(0.75)).current,
    useRef(new Animated.Value(0.65)).current,
    useRef(new Animated.Value(0.45)).current,
    useRef(new Animated.Value(0.35)).current,
  ];

  useEffect(() => {
    const unsubscribe = activeCallManager.subscribe((state) => {
      setCallState({ ...state });
      if (!state.visible) {
        setIsMinimized(false);
      }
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
              toValue: 1.5,
              duration: 1700,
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

      const loop1 = createPulse(pulse1, 0);
      const loop2 = createPulse(pulse2, 420);
      const loop3 = createPulse(pulse3, 840);

      loop1.start();
      loop2.start();
      loop3.start();

      return () => {
        loop1.stop();
        loop2.stop();
        loop3.stop();
      };
    } else {
      pulse1.setValue(1);
      pulse2.setValue(1);
      pulse3.setValue(1);
    }
  }, [callState.status]);

  // 9-Bar Audio Equalizer animation when connected - more dynamic patterns
  useEffect(() => {
    if (callState.status === 'connected' || callState.status === 'accepted') {
      const durations = [280, 420, 350, 480, 380, 450, 320, 400, 360];
      const maxHeights = [0.7, 0.95, 0.6, 1.0, 0.85, 0.9, 0.75, 0.8, 0.65];
      const minHeights = [0.15, 0.25, 0.1, 0.2, 0.15, 0.25, 0.1, 0.15, 0.1];

      const anims = waves.map((w, idx) => {
        return Animated.loop(
          Animated.sequence([
            Animated.timing(w, {
              toValue: maxHeights[idx],
              duration: durations[idx],
              useNativeDriver: true,
            }),
            Animated.timing(w, {
              toValue: minHeights[idx],
              duration: durations[idx],
              useNativeDriver: true,
            }),
          ])
        );
      });

      anims.forEach((a) => a.start());

      return () => {
        anims.forEach((a) => a.stop());
      };
    }
  }, [callState.status]);

  // Post & sync ongoing call notification pinned in Android notification shade
  useEffect(() => {
    if (callState.visible && (callState.status === 'connected' || callState.status === 'accepted')) {
      postOngoingCallNotification({
        callId: callState.callId,
        callerName: callState.customerName || 'Customer',
        durationText: formatDuration(callState.durationSeconds || 0),
      }).catch(() => {});
    } else {
      dismissOngoingCallNotification().catch(() => {});
    }
  }, [callState.visible, callState.status, callState.durationSeconds, callState.customerName, callState.callId]);

  useEffect(() => {
    return () => {
      dismissOngoingCallNotification().catch(() => {});
    };
  }, []);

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
    statusBadgeBg = 'rgba(56, 189, 248, 0.16)';
    statusBadgeColor = '#38BDF8';
  } else if (isConnected) {
    statusText = `Connected • ${formatDuration(durationSeconds)}`;
    statusBadgeBg = 'rgba(16, 185, 129, 0.18)';
    statusBadgeColor = '#34D399';
  } else if (status === 'declined') {
    statusText = 'Call Declined';
    statusBadgeBg = 'rgba(239, 68, 68, 0.18)';
    statusBadgeColor = '#F87171';
  } else if (status === 'ended') {
    statusText = 'Call Ended';
    statusBadgeBg = 'rgba(239, 68, 68, 0.18)';
    statusBadgeColor = '#F87171';
  } else if (status === 'failed') {
    statusText = errorMessage || 'Call Failed';
    statusBadgeBg = 'rgba(239, 68, 68, 0.18)';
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

  // If minimized, display a floating dynamic pill bar
  if (isMinimized) {
    return (
      <View style={styles.minimizedContainer} pointerEvents="box-none">
        <Pressable
          style={styles.minimizedPill}
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
            setIsMinimized(false);
          }}
          accessibilityRole="button"
          accessibilityLabel="Maximize call"
        >
          <View style={styles.minimizedLiveDot} />
          <Ionicons name="call" size={15} color="#34D399" />
          <View style={styles.minimizedMeta}>
            <Text style={styles.minimizedName} numberOfLines={1}>
              {customerName}
            </Text>
            <Text style={styles.minimizedTimer}>
              {isConnected ? formatDuration(durationSeconds) : 'Ringing...'}
            </Text>
          </View>
          <Pressable
            style={styles.minimizedEndBtn}
            onPress={(e) => {
              e.stopPropagation();
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
              activeCallManager.endCurrentCall();
            }}
            accessibilityRole="button"
            accessibilityLabel="End call"
          >
            <Ionicons name="call" size={16} color="#FFFFFF" style={styles.endCallIcon} />
          </Pressable>
        </Pressable>
      </View>
    );
  }

  return (
    <Modal
      visible={callState.visible}
      animationType="slide"
      transparent={false}
      onRequestClose={() => activeCallManager.endCurrentCall()}
    >
      <StatusBar barStyle="light-content" backgroundColor="#060B14" />
      <SafeAreaView style={styles.container}>
        {/* Background Ambient Atmosphere */}
        <View style={styles.glowTop} />
        <View style={styles.glowBottom} />

        {/* Top Header Navigation Bar */}
        <View style={styles.topBar}>
          <Pressable
            style={styles.minimizeBtn}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
              setIsMinimized(true);
            }}
            accessibilityRole="button"
            accessibilityLabel="Minimize call to view app"
            hitSlop={12}
          >
            <Ionicons name="chevron-down" size={26} color="#E2E8F0" />
          </Pressable>

          <View style={styles.securityPill}>
            <Ionicons name="shield-checkmark" size={12} color="#34D399" />
            <Text style={styles.securityText}>End-to-End HD Voice</Text>
          </View>

          {/* Connection Quality Indicator */}
          <View style={styles.qualityPill}>
            <Ionicons name="wifi" size={12} color="#34D399" />
            <Text style={styles.qualityText}>HD Quality</Text>
          </View>

          {orderRef ? (
            <View style={styles.orderRefPill}>
              <Ionicons name="cube-outline" size={13} color="#94A3B8" />
              <Text style={styles.orderRefText}>#{orderRef}</Text>
            </View>
          ) : (
            <View style={{ width: 40 }} />
          )}
        </View>

        {/* Center Caller Stage */}
        <View style={styles.centerArea}>
          {/* Animated Avatar with Concentric Pulse Rings */}
          <View style={styles.avatarContainer}>
            {isRinging ? (
              <>
                <Animated.View
                  style={[
                    styles.pulseRing,
                    {
                      transform: [{ scale: pulse1 }],
                      opacity: pulse1.interpolate({
                        inputRange: [1, 1.5],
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
                        inputRange: [1, 1.5],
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
                        inputRange: [1, 1.5],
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

          {/* 9-Bar Dynamic Audio Equalizer Visualizer */}
          {isConnected ? (
            <View style={styles.waveformRow}>
              {waves.map((w, idx) => (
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
                <Ionicons name="call" size={36} color="#FFFFFF" style={styles.endCallIcon} />
              </Pressable>
              <Text style={[styles.controlLabel, { color: '#F87171', fontWeight: '700' }]}>
                End Call
              </Text>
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
    backgroundColor: '#060B14',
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
    backgroundColor: 'rgba(11, 91, 79, 0.28)',
    opacity: 0.8,
  },
  glowBottom: {
    position: 'absolute',
    bottom: -100,
    alignSelf: 'center',
    width: width * 1.1,
    height: 260,
    borderRadius: 130,
    backgroundColor: 'rgba(15, 23, 42, 0.7)',
    opacity: 0.8,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    marginTop: spacing.sm,
    zIndex: 10,
  },
  minimizeBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  securityPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.07)',
    paddingHorizontal: 12,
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
  qualityPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(52, 211, 153, 0.12)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.25)',
  },
  qualityText: {
    fontSize: 11,
    color: '#34D399',
    fontWeight: '600',
    letterSpacing: 0.2,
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
    width: 175,
    height: 175,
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
    width: 122,
    height: 122,
    borderRadius: 61,
    backgroundColor: '#121E31',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.45,
    shadowRadius: 18,
    elevation: 8,
  },
  avatarCircleConnected: {
    borderColor: '#34D399',
    shadowColor: '#10B981',
    shadowOpacity: 0.35,
  },
  avatarInitials: {
    fontSize: 40,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 1,
  },
  callerName: {
    fontSize: 28,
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
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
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
    height: 32,
    marginTop: spacing.lg,
  },
  waveBar: {
    width: 4,
    height: 28,
    borderRadius: 2,
    backgroundColor: '#34D399',
  },
  bottomControls: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xl + 12,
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
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.18)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 12,
    elevation: 6,
  },
  controlBtnMuted: {
    backgroundColor: 'rgba(239, 68, 68, 0.25)',
    borderColor: '#EF4444',
    shadowColor: '#EF4444',
    shadowOpacity: 0.4,
  },
  controlBtnSpeakerActive: {
    backgroundColor: 'rgba(16, 185, 129, 0.28)',
    borderColor: '#34D399',
    shadowColor: '#10B981',
    shadowOpacity: 0.4,
  },
  controlBtnPressed: {
    opacity: 0.8,
    transform: [{ scale: 0.92 }],
  },
  controlLabel: {
    fontSize: 13,
    color: '#CBD5E1',
    fontWeight: '600',
    letterSpacing: 0.2,
  },
  endCallBtn: {
    width: 82,
    height: 82,
    borderRadius: 41,
    backgroundColor: '#DC2626',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#EF4444',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.6,
    shadowRadius: 20,
    elevation: 12,
    borderWidth: 2,
    borderColor: '#B91C1C',
  },
  endCallBtnPressed: {
    backgroundColor: '#B91C1C',
    transform: [{ scale: 0.93 }],
  },
  endCallIcon: {
    transform: [{ rotate: '135deg' }],
  },

  // Minimized Floating Island Styles
  minimizedContainer: {
    position: 'absolute',
    top: 50,
    right: spacing.md,
    zIndex: 9999,
  },
  minimizedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#0A1322',
    borderWidth: 1.5,
    borderColor: '#34D399',
    borderRadius: 24,
    paddingLeft: 12,
    paddingRight: 6,
    paddingVertical: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4,
    shadowRadius: 10,
    elevation: 10,
  },
  minimizedLiveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#34D399',
  },
  minimizedMeta: {
    marginRight: 6,
  },
  minimizedName: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
    maxWidth: 100,
  },
  minimizedTimer: {
    fontSize: 10,
    color: '#34D399',
    fontWeight: '600',
  },
  minimizedEndBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
