import React, { useMemo } from 'react';
import { View, StyleSheet, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

const ICON_LIST = [
  'bicycle-outline',
  'cube-outline',
  'shield-checkmark-outline',
  'chatbubbles-outline',
  'location-outline',
  'paper-plane-outline',
  'time-outline',
  'checkmark-done',
  'flash-outline',
  'headset-outline',
  'map-outline',
  'navigate-outline',
  'car-outline',
  'compass-outline',
  'heart-outline',
  'sparkles-outline',
  'key-outline',
  'call-outline',
  'lock-closed-outline',
  'checkmark-circle-outline',
];

const ROTATIONS = ['-15deg', '12deg', '-8deg', '18deg', '-22deg', '8deg', '0deg', '-12deg', '25deg', '-18deg'];

/**
 * Authentic WhatsApp / Telegram style vector doodle wallpaper matching rider app.
 * Dynamically tiles logistics and chat vectors across the screen.
 */
export default function ChatBackground({
  baseColor = '#EFEAE2',
  inkColor = '#6B7A82',
  inkOpacity = 0.35,
}) {
  const { width, height } = useWindowDimensions();

  const doodles = useMemo(() => {
    const cols = 4;
    const colWidth = width / cols;
    const rowHeight = 72;
    const rows = Math.ceil((height + 100) / rowHeight);
    const items = [];

    let iconIdx = 0;
    let rotIdx = 0;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const iconName = ICON_LIST[iconIdx % ICON_LIST.length];
        const rotate = ROTATIONS[rotIdx % ROTATIONS.length];
        const staggerX = (r % 2 === 1) ? (colWidth * 0.4) : 0;
        const x = c * colWidth + staggerX + 12;
        const y = r * rowHeight + 14;

        if (x < width - 10) {
          items.push({
            id: `${r}-${c}`,
            name: iconName,
            x,
            y,
            rotate,
            size: (r + c) % 3 === 0 ? 22 : 19,
          });
        }

        iconIdx++;
        rotIdx++;
      }
    }
    return items;
  }, [width, height]);

  return (
    <View style={[styles.container, { backgroundColor: baseColor }]} pointerEvents="none">
      {doodles.map((d) => (
        <View
          key={d.id}
          style={[
            styles.doodle,
            {
              left: d.x,
              top: d.y,
              opacity: inkOpacity,
              transform: [{ rotate: d.rotate }],
            },
          ]}
        >
          <Ionicons name={d.name} size={d.size} color={inkColor} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFillObject,
    overflow: 'hidden',
  },
  doodle: {
    position: 'absolute',
  },
});
