import React, { useEffect, useRef } from 'react';
import { View, Text, Pressable, StyleSheet, Animated, Dimensions, StatusBar } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors, CALL_PHASE } from '@nodelink/shared';

const { width } = Dimensions.get('window');

function fmt(ms) {
  const t = Math.max(0, Math.round((ms || 0) / 1000));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

const PEER_FALLBACK = 'Your Courier';

function bikeLine(r) {
  if (!r) return null;
  const bike = [r.bike_make, r.bike_model].filter(Boolean).join(' ');
  return [bike, r.plate_number].filter(Boolean).join(' · ') || null;
}

function getInitials(name) {
  if (!name) return 'C';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export default function CallOverlay({ call }) {
  const insets = useSafeAreaInsets();
  const {
    phase,
    endLabel,
    elapsedMs,
    muted,
    speaker,
    riderInfo,
    accept,
    decline,
    hangup,
    toggleMute,
    toggleSpeaker,
  } = call;

  // Concentric pulse animations for ringing/connecting
  const pulse1 = useRef(new Animated.Value(1)).current;
  const pulse2 = useRef(new Animated.Value(1)).current;
  const pulse3 = useRef(new Animated.Value(1)).current;

  // 9-Bar Dynamic Audio Waveform values when connected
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

  const isIncoming = phase === CALL_PHASE.INCOMING_RINGING;
  const isOutgoing = phase === CALL_PHASE.OUTGOING_RINGING;
  const isConnecting = phase === CALL_PHASE.CONNECTING;
  const isActive = phase === CALL_PHASE.ACTIVE;
  const isEnded = phase === CALL_PHASE.ENDED;

  const shouldPulse = isIncoming || isOutgoing || isConnecting;

  // Multi-tier Concentric Pulse Animation
  useEffect(() => {
    if (!shouldPulse) {
      pulse1.setValue(1);
      pulse2.setValue(1);
      pulse3.setValue(1);
      return;
    }

    const createPulse = (anim, delay) =>
      Animated.loop(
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

    const anim1 = createPulse(pulse1, 0);
    const anim2 = createPulse(pulse2, 420);
    const anim3 = createPulse(pulse3, 840);

    anim1.start();
    anim2.start();
    anim3.start();

    return () => {
      anim1.stop();
      anim2.stop();
      anim3.stop();
    };
  }, [shouldPulse, pulse1, pulse2, pulse3]);

  // Dynamic Audio Waveform animation when connected
  useEffect(() => {
    if (isActive) {
      const durations = [280, 420, 350, 480, 380, 450, 320, 400, 360];
      const maxHeights = [0.7, 0.95, 0.6, 1.0, 0.85, 0.9, 0.75, 0.8, 0.65];
      const minHeights = [0.15, 0.25, 0.1, 0.2, 0.15, 0.25, 0.1, 0.15, 0.1];

      const anims = waves.map((w, idx) =>
        Animated.loop(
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
        )
      );

      anims.forEach((a) => a.start());

      return () => {
        anims.forEach((a) => a.stop());
      };
    }
  }, [isActive]);

  if (phase === CALL_PHASE.IDLE) return null;

  const peerName = riderInfo?.name || PEER_FALLBACK;
  const peerBike = bikeLine(riderInfo);

  let statusText = '';
  let statusBadgeBg = 'rgba(255, 255, 255, 0.08)';
  let statusBadgeColor = '#CBD5E1';

  if (isIncoming) {
    statusText = 'Incoming call…';
    statusBadgeBg = 'rgba(16, 185, 129, 0.15)';
    statusBadgeColor = '#34D399';
  } else if (isOutgoing) {
    statusText = 'Calling courier…';
    statusBadgeBg = 'rgba(56, 189, 248, 0.15)';
    statusBadgeColor = '#38BDF8';
  } else if (isConnecting) {
    statusText = 'Connecting HD Voice…';
    statusBadgeBg = 'rgba(245, 158, 11, 0.15)';
    statusBadgeColor = '#FBBF24';
  } else if (isActive) {
    statusText = fmt(elapsedMs);
    statusBadgeBg = 'rgba(16, 185, 129, 0.18)';
    statusBadgeColor = '#34D399';
  } else if (isEnded) {
    statusText = endLabel || 'Call ended';
    statusBadgeBg = 'rgba(239, 68, 68, 0.15)';
    statusBadgeColor = '#F87171';
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#060B14" />

      {/* Atmospheric Ambient Glows — clean dark surface */}
      <View style={styles.glowTop} />
      <View style={styles.glowBottom} />

      {/* Top Header Pill Bar */}
      <View style={[styles.topBar, { paddingTop: Math.max(insets.top, 16) }]}>
        <View style={styles.securityPill}>
          <Ionicons name="shield-checkmark" size={12} color="#34D399" />
          <Text style={styles.securityText}>End-to-End HD Voice</Text>
        </View>

        <View style={styles.qualityPill}>
          <Ionicons name="wifi" size={12} color="#34D399" />
          <Text style={styles.qualityText}>HD Quality</Text>
        </View>
      </View>

      {/* Center Caller Stage */}
      <View style={styles.centerArea}>
        <View style={styles.avatarContainer}>
          {shouldPulse && (
            <>
              <Animated.View
                style={[
                  styles.pulseRing,
                  {
                    transform: [{ scale: pulse1 }],
                    opacity: pulse1.interpolate({
                      inputRange: [1, 1.55],
                      outputRange: [0.4, 0],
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
                      outputRange: [0.28, 0],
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
                      outputRange: [0.18, 0],
                    }),
                  },
                ]}
              />
            </>
          )}

          <View style={[styles.avatarCircle, isActive && styles.avatarCircleActive]}>
            <Text style={styles.avatarInitials}>{getInitials(peerName)}</Text>
          </View>
        </View>

        <Text style={styles.callerName} numberOfLines={1}>
          {peerName}
        </Text>

        {peerBike ? (
          <View style={styles.bikePill}>
            <Ionicons name="bicycle" size={13} color="#94A3B8" />
            <Text style={styles.bikeText}>{peerBike}</Text>
          </View>
        ) : (
          <Text style={styles.callerSub}>Assigned Order Courier</Text>
        )}

        {/* Status Pill Badge */}
        <View style={[styles.statusBadge, { backgroundColor: statusBadgeBg }]}>
          {isActive ? (
            <View style={styles.pulsingLiveDot} />
          ) : isOutgoing || isIncoming ? (
            <Ionicons name="radio-outline" size={14} color={statusBadgeColor} />
          ) : null}
          <Text style={[styles.statusBadgeText, { color: statusBadgeColor }]}>
            {statusText}
          </Text>
        </View>

        {/* 9-Bar Dynamic Audio Waveform Equalizer */}
        {isActive ? (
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

      {/* Bottom Controls Island */}
      <View style={[styles.bottomControls, { paddingBottom: Math.max(insets.bottom, 24) + 12 }]}>
        {isIncoming ? (
          /* Incoming Call: Decline and Accept */
          <View style={styles.controlsRow}>
            <View style={styles.controlItem}>
              <Pressable
                onPress={decline}
                style={({ pressed }) => [styles.actionBtn, styles.declineBtn, pressed && styles.btnPressed]}
                hitSlop={10}
              >
                <Ionicons name="call" size={32} color="#FFFFFF" style={styles.declineIcon} />
              </Pressable>
              <Text style={[styles.controlLabel, { color: '#F87171' }]}>Decline</Text>
            </View>

            <View style={styles.controlItem}>
              <Pressable
                onPress={accept}
                style={({ pressed }) => [styles.actionBtn, styles.acceptBtn, pressed && styles.btnPressed]}
                hitSlop={10}
              >
                <Ionicons name="call" size={32} color="#FFFFFF" />
              </Pressable>
              <Text style={[styles.controlLabel, { color: '#34D399' }]}>Accept</Text>
            </View>
          </View>
        ) : isEnded ? (
          <View style={styles.endedBanner}>
            <Text style={styles.endedText}>{endLabel || 'Call Finished'}</Text>
          </View>
        ) : (
          /* Outgoing or Active Call */
          <View style={styles.controlsRow}>
            {/* Mute Button */}
            <View style={styles.controlItem}>
              <Pressable
                onPress={toggleMute}
                style={({ pressed }) => [
                  styles.glassBtn,
                  muted && styles.glassBtnMuted,
                  pressed && styles.btnPressed,
                ]}
                hitSlop={10}
              >
                <Ionicons
                  name={muted ? 'mic-off' : 'mic'}
                  size={24}
                  color={muted ? '#EF4444' : '#FFFFFF'}
                />
              </Pressable>
              <Text style={styles.controlLabel}>{muted ? 'Muted' : 'Mute'}</Text>
            </View>

            {/* End Call / Cancel Button */}
            <View style={styles.controlItem}>
              <Pressable
                onPress={() => hangup()}
                style={({ pressed }) => [
                  styles.endCallBtn,
                  pressed && styles.endCallBtnPressed,
                ]}
                hitSlop={12}
              >
                <Ionicons name="call" size={34} color="#FFFFFF" style={styles.endCallIcon} />
              </Pressable>
              <Text style={[styles.controlLabel, { color: '#F87171', fontWeight: '700' }]}>
                {isOutgoing ? 'Cancel' : 'End Call'}
              </Text>
            </View>

            {/* Speaker Button */}
            <View style={styles.controlItem}>
              <Pressable
                onPress={toggleSpeaker}
                style={({ pressed }) => [
                  styles.glassBtn,
                  speaker && styles.glassBtnSpeaker,
                  pressed && styles.btnPressed,
                ]}
                hitSlop={10}
              >
                <Ionicons
                  name={speaker ? 'volume-high' : 'volume-medium'}
                  size={24}
                  color={speaker ? '#34D399' : '#FFFFFF'}
                />
              </Pressable>
              <Text style={styles.controlLabel}>{speaker ? 'Speaker' : 'Earpiece'}</Text>
            </View>
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#060B14',
    justifyContent: 'space-between',
    zIndex: 9999,
    elevation: 9999,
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
    paddingHorizontal: 20,
    zIndex: 10,
  },
  securityPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.07)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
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
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.25)',
  },
  qualityText: {
    fontSize: 11,
    color: '#34D399',
    fontWeight: '600',
    letterSpacing: 0.2,
  },
  centerArea: {
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
    paddingHorizontal: 24,
    zIndex: 10,
  },
  avatarContainer: {
    width: 175,
    height: 175,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
    position: 'relative',
  },
  pulseRing: {
    position: 'absolute',
    width: 160,
    height: 160,
    borderRadius: 80,
    backgroundColor: '#059669',
  },
  avatarCircle: {
    width: 120,
    height: 120,
    borderRadius: 60,
    backgroundColor: '#121E31',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.45,
    shadowRadius: 18,
    elevation: 8,
  },
  avatarCircleActive: {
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
    fontSize: 26,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -0.4,
    textAlign: 'center',
    marginBottom: 6,
  },
  callerSub: {
    fontSize: 13,
    color: '#94A3B8',
    fontWeight: '500',
    marginBottom: 16,
  },
  bikePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    marginBottom: 16,
  },
  bikeText: {
    fontSize: 12,
    color: '#CBD5E1',
    fontWeight: '600',
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderRadius: 999,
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
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  waveformRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 32,
    marginTop: 20,
  },
  waveBar: {
    width: 4,
    height: 28,
    borderRadius: 2,
    backgroundColor: '#34D399',
  },
  bottomControls: {
    paddingHorizontal: 28,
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
  glassBtn: {
    width: 66,
    height: 66,
    borderRadius: 33,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.18)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 10,
    elevation: 5,
  },
  glassBtnMuted: {
    backgroundColor: 'rgba(239, 68, 68, 0.25)',
    borderColor: '#EF4444',
  },
  glassBtnSpeaker: {
    backgroundColor: 'rgba(16, 185, 129, 0.28)',
    borderColor: '#34D399',
  },
  actionBtn: {
    width: 76,
    height: 76,
    borderRadius: 38,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.5,
    shadowRadius: 16,
    elevation: 8,
  },
  declineBtn: {
    backgroundColor: '#DC2626',
    shadowColor: '#EF4444',
    borderWidth: 2,
    borderColor: '#B91C1C',
  },
  declineIcon: {
    transform: [{ rotate: '135deg' }],
  },
  acceptBtn: {
    backgroundColor: '#059669',
    shadowColor: '#10B981',
    borderWidth: 2,
    borderColor: '#047857',
  },
  endCallBtn: {
    width: 78,
    height: 78,
    borderRadius: 39,
    backgroundColor: '#DC2626',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#EF4444',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.6,
    shadowRadius: 18,
    elevation: 10,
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
  btnPressed: {
    opacity: 0.8,
    transform: [{ scale: 0.92 }],
  },
  controlLabel: {
    fontSize: 12,
    color: '#CBD5E1',
    fontWeight: '600',
    letterSpacing: 0.2,
  },
  endedBanner: {
    alignSelf: 'center',
    backgroundColor: 'rgba(239, 68, 68, 0.2)',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.4)',
  },
  endedText: {
    color: '#F87171',
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
});
