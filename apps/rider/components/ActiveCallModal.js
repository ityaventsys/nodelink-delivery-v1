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
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, radius, typography } from '../lib/theme';
import { activeCallManager } from '../lib/activeCallManager';

function formatDuration(totalSeconds) {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function ActiveCallModal() {
  const [callState, setCallState] = useState(activeCallManager.getState());
  const pulseAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const unsubscribe = activeCallManager.subscribe((state) => {
      setCallState({ ...state });
    });
    return unsubscribe;
  }, []);

  // Pulsing animation when ringing
  useEffect(() => {
    if (callState.status === 'ringing') {
      const pulseLoop = Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, {
            toValue: 1.25,
            duration: 900,
            useNativeDriver: true,
          }),
          Animated.timing(pulseAnim, {
            toValue: 1,
            duration: 900,
            useNativeDriver: true,
          }),
        ])
      );
      pulseLoop.start();
      return () => pulseLoop.stop();
    } else {
      pulseAnim.setValue(1);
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

  let statusText = 'Connecting...';
  let statusColor = colors.muted;

  if (status === 'ringing') {
    statusText = 'Ringing customer...';
    statusColor = '#38BDF8';
  } else if (status === 'connected' || status === 'accepted') {
    statusText = `Connected • ${formatDuration(durationSeconds)}`;
    statusColor = colors.green;
  } else if (status === 'declined') {
    statusText = 'Call Declined';
    statusColor = colors.danger;
  } else if (status === 'ended') {
    statusText = 'Call Ended';
    statusColor = colors.danger;
  } else if (status === 'failed') {
    statusText = errorMessage || 'Call Failed';
    statusColor = colors.danger;
  }

  return (
    <Modal
      visible={callState.visible}
      animationType="slide"
      transparent={false}
      onRequestClose={() => activeCallManager.endCurrentCall()}
    >
      <StatusBar barStyle="light-content" backgroundColor="#0B132B" />
      <SafeAreaView style={styles.container}>
        {/* Top Header Badge */}
        <View style={styles.topBar}>
          <View style={styles.securityBadge}>
            <Ionicons name="shield-checkmark" size={13} color={colors.green} />
            <Text style={styles.securityText}>NodeLink In-App Voice Call</Text>
          </View>
          {orderRef ? (
            <View style={styles.orderRefBadge}>
              <Text style={styles.orderRefText}>Order {orderRef}</Text>
            </View>
          ) : null}
        </View>

        {/* Center Caller Info */}
        <View style={styles.centerArea}>
          {/* Animated Avatar Pulse */}
          <View style={styles.avatarWrap}>
            {status === 'ringing' ? (
              <Animated.View
                style={[
                  styles.pulseRing,
                  {
                    transform: [{ scale: pulseAnim }],
                    opacity: pulseAnim.interpolate({
                      inputRange: [1, 1.25],
                      outputRange: [0.6, 0.1],
                    }),
                  },
                ]}
              />
            ) : null}
            <View style={styles.avatarCircle}>
              <Ionicons name="person" size={54} color={colors.white} />
            </View>
          </View>

          <Text style={styles.callerName}>{customerName || 'Customer'}</Text>
          <Text style={styles.callerRole}>Active Delivery Recipient</Text>

          <View style={styles.statusRow}>
            {status === 'connected' ? (
              <View style={styles.liveDot} />
            ) : null}
            <Text style={[styles.statusLabel, { color: statusColor }]}>
              {statusText}
            </Text>
          </View>
        </View>

        {/* Bottom Call Controls */}
        <View style={styles.bottomControls}>
          <View style={styles.controlsRow}>
            {/* Mute Toggle */}
            <Pressable
              onPress={() => activeCallManager.toggleMute()}
              style={({ pressed }) => [
                styles.controlBtn,
                isMuted && styles.controlBtnActive,
                pressed && styles.controlBtnPressed,
              ]}
              hitSlop={10}
            >
              <Ionicons
                name={isMuted ? 'mic-off' : 'mic'}
                size={26}
                color={isMuted ? colors.danger : colors.white}
              />
              <Text style={styles.controlLabel}>{isMuted ? 'Muted' : 'Mute'}</Text>
            </Pressable>

            {/* Hangup / End Call Button */}
            <Pressable
              onPress={() => activeCallManager.endCurrentCall()}
              style={({ pressed }) => [
                styles.endCallBtn,
                pressed && styles.endCallBtnPressed,
              ]}
              hitSlop={12}
            >
              <Ionicons name="call" size={32} color={colors.white} style={styles.endCallIcon} />
            </Pressable>

            {/* Speaker Toggle */}
            <Pressable
              onPress={() => activeCallManager.toggleSpeaker()}
              style={({ pressed }) => [
                styles.controlBtn,
                isSpeaker && styles.controlBtnActive,
                pressed && styles.controlBtnPressed,
              ]}
              hitSlop={10}
            >
              <Ionicons
                name={isSpeaker ? 'volume-high' : 'volume-medium'}
                size={26}
                color={isSpeaker ? colors.green : colors.white}
              />
              <Text style={styles.controlLabel}>{isSpeaker ? 'Speaker' : 'Earpiece'}</Text>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0B132B',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.lg,
  },
  topBar: {
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: spacing.md,
  },
  securityBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  securityText: {
    ...typography.micro,
    color: '#E2E8F0',
    fontWeight: '600',
    letterSpacing: 0.5,
  },
  orderRefBadge: {
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.sm,
  },
  orderRefText: {
    ...typography.micro,
    color: colors.green,
    fontWeight: '700',
  },
  centerArea: {
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
  },
  avatarWrap: {
    width: 140,
    height: 140,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xl,
  },
  pulseRing: {
    position: 'absolute',
    width: 150,
    height: 150,
    borderRadius: 75,
    backgroundColor: '#38BDF8',
  },
  avatarCircle: {
    width: 110,
    height: 110,
    borderRadius: 55,
    backgroundColor: '#1E293B',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: '#334155',
  },
  callerName: {
    fontSize: 26,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -0.5,
    textAlign: 'center',
  },
  callerRole: {
    fontSize: 14,
    color: '#94A3B8',
    marginTop: 4,
    textAlign: 'center',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: spacing.md,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: radius.full,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.green,
  },
  statusLabel: {
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  bottomControls: {
    marginBottom: spacing.xl,
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    width: '100%',
  },
  controlBtn: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
  },
  controlBtnActive: {
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
    borderColor: '#FFFFFF',
  },
  controlBtnPressed: {
    opacity: 0.8,
  },
  controlLabel: {
    fontSize: 10,
    color: '#CBD5E1',
    fontWeight: '600',
    marginTop: 4,
  },
  endCallBtn: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#EF4444',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.45,
    shadowRadius: 12,
    elevation: 8,
  },
  endCallBtnPressed: {
    backgroundColor: '#DC2626',
    transform: [{ scale: 0.95 }],
  },
  endCallIcon: {
    transform: [{ rotate: '135deg' }],
  },
});
