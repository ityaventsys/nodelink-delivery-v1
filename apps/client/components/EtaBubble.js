import { Platform, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

const GREEN = '#008751';
const DARK = '#0F172A';

/**
 * Ride-hailing style label drawn above a map pin (the pickup while the
 * courier is heading there, the drop-off after pickup): a coloured block
 * with the minutes left, then the place name and what happens there.
 *
 *   ┌──────┬──────────────────────┐
 *   │  6   │ Lekki Phase 1 Gate   │
 *   │ min  │ Pickup · ≈ 14:32     │
 *   └──────┴──────────────────────┘
 *              ▼
 *
 * Pure view — lives inside a react-native-maps <Marker>, which keeps
 * tracksViewChanges on so it follows each location update. No shadows: on
 * Android the marker is drawn to a bitmap and a shadow gets clipped, so the
 * card uses a border instead.
 *
 * @param {{
 *   minutes?: number|null,  // shown big in the block; null → `icon` instead
 *   plus?: boolean,         // "6+" when the courier has other stops first
 *   icon?: string,          // Ionicons name for the block when there are no minutes
 *   place?: string|null,    // place name, one line
 *   caption?: string|null,  // e.g. "Pickup · ≈ 14:32"
 *   tone?: 'dark'|'green',
 * }} props
 */
export default function EtaBubble({ minutes, plus = false, icon = 'checkmark', place, caption, tone = 'dark' }) {
  const accent = tone === 'green' ? GREEN : DARK;
  const hasMinutes = Number.isFinite(minutes);
  const big = hasMinutes ? (minutes >= 100 ? '99+' : `${minutes}${plus ? '+' : ''}`) : null;

  return (
    <View style={styles.wrap} pointerEvents="none">
      <View style={styles.card}>
        <View style={[styles.block, { backgroundColor: accent }]}>
          {hasMinutes ? (
            <>
              <Text style={styles.minutes} numberOfLines={1}>
                {big}
              </Text>
              <Text style={styles.unit}>min</Text>
            </>
          ) : (
            <Ionicons name={icon} size={20} color="#FFFFFF" />
          )}
        </View>
        <View style={styles.body}>
          <Text style={styles.place} numberOfLines={1}>
            {place || (tone === 'green' ? 'Courier is here' : 'On the way')}
          </Text>
          {caption ? (
            <Text style={[styles.caption, tone === 'green' && { color: GREEN }]} numberOfLines={1}>
              {caption}
            </Text>
          ) : null}
        </View>
      </View>
      <View style={styles.tail} />
      <View style={[styles.tailInner]} />
    </View>
  );
}

/** "Near Lekki Phase 1 Gate, Lekki, Lagos" → "Lekki Phase 1 Gate". */
export function shortPlaceName(label) {
  if (!label) return null;
  let s = String(label).trim();
  s = s.replace(/^near\s+/i, '');
  const first = s.split(',')[0].trim();
  const name = first.length >= 3 ? first : s;
  return name.length > 30 ? `${name.slice(0, 29).trimEnd()}…` : name;
}

const BORDER = '#E2E8F0';

const styles = StyleSheet.create({
  wrap: { alignItems: 'center' },
  card: {
    flexDirection: 'row',
    alignItems: 'stretch',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: BORDER,
    overflow: 'hidden',
    maxWidth: 230,
    ...Platform.select({
      ios: { shadowColor: DARK, shadowOpacity: 0.18, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } },
      default: {},
    }),
  },
  block: {
    width: 46,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
  },
  minutes: { color: '#FFFFFF', fontSize: 18, fontWeight: '900', lineHeight: 20, letterSpacing: -0.3 },
  unit: { color: 'rgba(255,255,255,0.85)', fontSize: 10, fontWeight: '700', marginTop: -1 },
  body: {
    flexShrink: 1,
    justifyContent: 'center',
    paddingLeft: 9,
    paddingRight: 11,
    paddingVertical: 6,
  },
  place: { color: DARK, fontSize: 13, fontWeight: '800' },
  caption: { color: '#64748B', fontSize: 11, fontWeight: '600', marginTop: 1 },
  // Pointer: a border-coloured triangle with a white one on top, so the
  // card's outline carries on round the point.
  tail: {
    width: 0,
    height: 0,
    borderLeftWidth: 8,
    borderRightWidth: 8,
    borderTopWidth: 8,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderTopColor: BORDER,
  },
  tailInner: {
    position: 'absolute',
    bottom: 1.5,
    width: 0,
    height: 0,
    borderLeftWidth: 7,
    borderRightWidth: 7,
    borderTopWidth: 7,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderTopColor: '#FFFFFF',
  },
});
