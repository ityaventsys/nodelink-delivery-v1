import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, CALL_PHASE } from '@nodelink/shared';
import Icon from './Icon';
import ChatBackground from './ChatBackground';

// Full-screen call UI, rendered above the router by <CallProvider>. Every
// phase of one call lives here — there's no separate route. Audio-only, so
// there's nothing to show but status, a timer, and the controls.

// Same doodle wallpaper as the chat screen (ChatBackground.js), re-tinted:
// a deep forest green rather than the old flat colors.charcoal — lighter
// than that, but still much darker than chat's near-white canvas, so the
// existing white text/icon controls below stay readable without any other
// change. White ink (vs. chat's brand green) since green-on-dark-green at
// chat's low opacity would barely register.
const CALL_BG = '#1F3D2C';
const CALL_INK_OPACITY = 0.07;

function fmt(ms) {
  const t = Math.max(0, Math.round((ms || 0) / 1000));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

const PEER_FALLBACK = 'Your rider';

// "Bajaj Boxer · ABC-123 DE" from the order_assigned_rider row, skipping any
// missing pieces.
function bikeLine(r) {
  if (!r) return null;
  const bike = [r.bike_make, r.bike_model].filter(Boolean).join(' ');
  return [bike, r.plate_number].filter(Boolean).join(' · ') || null;
}

function RoundButton({ onPress, icon, tint, bg, label, size = 64 }) {
  return (
    <View style={styles.rbWrap}>
      <Pressable
        onPress={onPress}
        style={[styles.rb, { width: size, height: size, borderRadius: size / 2, backgroundColor: bg }]}
        hitSlop={8}
      >
        <Icon name={icon} size={size * 0.42} color={tint} />
      </Pressable>
      {label ? <Text style={styles.rbLabel}>{label}</Text> : null}
    </View>
  );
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

  if (phase === CALL_PHASE.IDLE) return null;

  const peerName = riderInfo?.name || PEER_FALLBACK;
  const peerBike = bikeLine(riderInfo);

  const isIncoming = phase === CALL_PHASE.INCOMING_RINGING;
  const isOutgoing = phase === CALL_PHASE.OUTGOING_RINGING;
  const isConnecting = phase === CALL_PHASE.CONNECTING;
  const isActive = phase === CALL_PHASE.ACTIVE;
  const isEnded = phase === CALL_PHASE.ENDED;

  let status = '';
  if (isIncoming) status = 'Incoming call';
  else if (isOutgoing) status = 'Calling…';
  else if (isConnecting) status = 'Connecting…';
  else if (isActive) status = fmt(elapsedMs);
  else if (isEnded) status = endLabel || 'Call ended';

  return (
    <View style={[styles.fill, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 28 }]}>
      <ChatBackground
        baseColor={CALL_BG}
        inkColor={colors.white}
        inkOpacity={CALL_INK_OPACITY}
        patternId="nl-doodles-call"
      />
      <View style={styles.header}>
        <Text style={styles.name}>{peerName}</Text>
        <Text style={[styles.status, isActive && styles.statusActive]}>{status}</Text>
        {peerBike ? <Text style={styles.bike}>{peerBike}</Text> : null}
      </View>

      <View style={styles.avatar}>
        <Icon name="phone" size={44} color={colors.white} />
      </View>

      <View style={styles.controls}>
        {isActive ? (
          <View style={styles.toggleRow}>
            <RoundButton
              onPress={toggleMute}
              icon={muted ? 'mic-off' : 'mic'}
              tint={muted ? colors.charcoal : colors.white}
              bg={muted ? colors.white : 'rgba(255,255,255,0.18)'}
              label={muted ? 'Unmute' : 'Mute'}
              size={56}
            />
            <RoundButton
              onPress={toggleSpeaker}
              icon="speaker"
              tint={speaker ? colors.charcoal : colors.white}
              bg={speaker ? colors.white : 'rgba(255,255,255,0.18)'}
              label="Speaker"
              size={56}
            />
          </View>
        ) : null}

        {isIncoming ? (
          <View style={styles.answerRow}>
            <RoundButton onPress={decline} icon="phone-off" tint={colors.white} bg={colors.orange} label="Decline" />
            <RoundButton onPress={accept} icon="phone" tint={colors.white} bg={colors.green} label="Accept" />
          </View>
        ) : isEnded ? null : (
          <RoundButton
            onPress={() => hangup()}
            icon="phone-off"
            tint={colors.white}
            bg={colors.orange}
            label={isOutgoing ? 'Cancel' : 'End'}
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: CALL_BG,
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 1000,
    elevation: 1000,
  },
  header: { alignItems: 'center', gap: 8 },
  name: { color: colors.white, fontSize: 26, fontWeight: '700' },
  status: { color: 'rgba(255,255,255,0.7)', fontSize: 16 },
  bike: { color: 'rgba(255,255,255,0.55)', fontSize: 13 },
  statusActive: { color: colors.white, fontVariant: ['tabular-nums'], fontSize: 18, fontWeight: '600' },
  avatar: {
    width: 132,
    height: 132,
    borderRadius: 66,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  controls: { alignItems: 'center', gap: 28, width: '100%' },
  toggleRow: { flexDirection: 'row', gap: 48, justifyContent: 'center' },
  answerRow: { flexDirection: 'row', gap: 64, justifyContent: 'center' },
  rbWrap: { alignItems: 'center', gap: 8 },
  rb: { alignItems: 'center', justifyContent: 'center' },
  rbLabel: { color: 'rgba(255,255,255,0.8)', fontSize: 13 },
});
