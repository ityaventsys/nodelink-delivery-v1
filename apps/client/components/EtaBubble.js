import { View, Text, StyleSheet } from 'react-native';

/**
 * Speech-bubble label drawn above a map pin (the drop-off flag, or the
 * pickup while the rider is heading there): the rider's live arrival
 * estimate. Pure view — lives inside a react-native-maps <Marker>, which
 * keeps tracksViewChanges on so the text follows each location update.
 */
export default function EtaBubble({ title, subtitle, tone = 'dark' }) {
  const bg = tone === 'green' ? '#008751' : 'rgba(15, 23, 42, 0.92)';
  return (
    <View style={styles.wrap} pointerEvents="none">
      <View style={[styles.bubble, { backgroundColor: bg }]}>
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={styles.subtitle} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      <View style={[styles.tail, { borderTopColor: bg }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center' },
  bubble: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    alignItems: 'center',
    minWidth: 76,
  },
  title: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  subtitle: { color: 'rgba(255, 255, 255, 0.8)', fontSize: 10, fontWeight: '600', marginTop: 1 },
  tail: {
    width: 0,
    height: 0,
    borderLeftWidth: 6,
    borderRightWidth: 6,
    borderTopWidth: 7,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
  },
});
