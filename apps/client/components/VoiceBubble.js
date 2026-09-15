import { useCallback, useRef } from 'react';
import { View, Text, Pressable, StyleSheet, ActivityIndicator, Linking } from 'react-native';
import { colors } from '@nodelink/shared';
import Icon from './Icon';
import { signVoiceUrl } from '../lib/chat';
import { useVoicePlayer } from '../lib/voiceNote';

function mmss(ms) {
  const total = Math.max(0, Math.round((ms || 0) / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

// One voice note inside a chat bubble: play/pause, a progress track, the
// duration, and an optional caption. `mine` flips the colours to sit on the
// green outgoing bubble vs. the white incoming one.
export default function VoiceBubble({ msg, mine }) {
  // Cache the signed URL for just under its 1h lifetime; re-mint after that
  // (or immediately, if a play attempt errored).
  const cacheRef = useRef({ url: null, at: 0 });
  const getUrl = useCallback(async () => {
    const cached = cacheRef.current;
    if (cached.url && Date.now() - cached.at < 55 * 60 * 1000) return cached.url;
    const url = await signVoiceUrl(msg.audio_path);
    cacheRef.current = { url, at: Date.now() };
    return url;
  }, [msg.audio_path]);

  const { status, positionMs, durationMs, toggle } = useVoicePlayer(getUrl);

  const total = durationMs || msg.audio_duration_ms || 0;
  const elapsed = status === 'playing' || status === 'paused' ? positionMs : 0;
  const pct = total ? Math.max(0, Math.min(100, (elapsed / total) * 100)) : 0;
  const tint = mine ? colors.white : colors.green;
  const trackBg = mine ? 'rgba(255,255,255,0.3)' : colors.border;
  const isError = status === 'error';

  const icon = isError ? 'refresh' : status === 'playing' ? 'pause' : 'play';

  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        <Pressable onPress={toggle} hitSlop={8} style={[styles.playBtn, { borderColor: tint }]}>
          {status === 'loading' ? (
            <ActivityIndicator size="small" color={tint} />
          ) : (
            <Icon name={icon} size={16} color={tint} />
          )}
        </Pressable>

        <View style={styles.body}>
          <View style={[styles.track, { backgroundColor: trackBg }]}>
            <View style={[styles.fill, { width: `${pct}%`, backgroundColor: tint }]} />
          </View>
          <Text style={[styles.time, mine && styles.timeMine]}>
            {isError ? 'Tap to retry' : mmss(elapsed || total)}
          </Text>
        </View>
      </View>

      {isError ? (
        <Pressable onPress={async () => {
          const url = await signVoiceUrl(msg.audio_path);
          if (url) Linking.openURL(url);
        }}>
          <Text style={[styles.openLink, mine && styles.timeMine]}>Open in browser instead</Text>
        </Pressable>
      ) : null}

      {msg.body ? (
        <Text style={[styles.caption, mine && styles.captionMine]}>{msg.body}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { minWidth: 190 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  playBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { flex: 1, gap: 5 },
  track: { height: 4, borderRadius: 2, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 2 },
  time: { color: colors.muted, fontSize: 11 },
  timeMine: { color: 'rgba(255,255,255,0.85)' },
  openLink: {
    color: colors.blue,
    fontSize: 12,
    fontWeight: '600',
    marginTop: 6,
    textDecorationLine: 'underline',
  },
  caption: { color: colors.charcoal, fontSize: 15, lineHeight: 20, marginTop: 8 },
  captionMine: { color: colors.white },
});
