import { View } from 'react-native';
import { colors } from '@nodelink/shared';

// Plain-Views person glyph — the app draws every icon this way (no icon
// library dependency; see the chevron/arrow glyphs in (main)/index.js).
export default function ProfileIcon({ size = 20, color = colors.charcoal }) {
  const headSize = size * 0.42;
  const bodyWidth = size * 0.74;
  const bodyHeight = size * 0.46;

  return (
    <View style={{ width: size, height: size }}>
      <View
        style={{
          position: 'absolute',
          top: size * 0.08,
          left: (size - headSize) / 2,
          width: headSize,
          height: headSize,
          borderRadius: headSize / 2,
          backgroundColor: color,
        }}
      />
      <View
        style={{
          position: 'absolute',
          bottom: 0,
          left: (size - bodyWidth) / 2,
          width: bodyWidth,
          height: bodyHeight,
          borderTopLeftRadius: bodyWidth / 2,
          borderTopRightRadius: bodyWidth / 2,
          backgroundColor: color,
        }}
      />
    </View>
  );
}
