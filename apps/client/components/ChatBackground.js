import { StyleSheet } from 'react-native';
import Svg, { Defs, Pattern, Rect, G, Path, Circle } from 'react-native-svg';
import { colors } from '@nodelink/shared';

// WhatsApp-style tiled doodle wallpaper — a sparse scatter of delivery
// motifs (parcel, pin, paper plane, route, scooter, "delivered" tick).
// One <Svg> with a Pattern fill: the tiling happens natively, no per-motif
// React nodes. Sits absolutely behind whatever screen renders it.
//
// Originally chat-only (very-low-contrast brand green over the canvas);
// now also used by CallOverlay.js with darker/lighter props for a call
// screen that's lighter than its old solid charcoal but still noticeably
// darker than chat's near-white canvas — same motifs either way, just
// re-tinted, so both screens read as one visual family.

const TILE = 150;

export default function ChatBackground({
  baseColor = colors.canvas,
  inkColor = colors.green,
  inkOpacity = 0.05,
  patternId = 'nl-doodles',
}) {
  return (
    <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
      <Defs>
        <Pattern id={patternId} width={TILE} height={TILE} patternUnits="userSpaceOnUse">
          <G
            stroke={inkColor}
            strokeOpacity={inkOpacity}
            fill="none"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {/* parcel */}
            <G transform="translate(16 14) rotate(-8)">
              <Path d="M0 7 L15 0 L30 7 L30 24 L15 31 L0 24 Z" />
              <Path d="M0 7 L15 14 L30 7 M15 14 L15 31" />
            </G>

            {/* location pin */}
            <G transform="translate(96 18) rotate(7)">
              <Path d="M11 0 C4.9 0 0 4.5 0 10.5 C0 18 11 27 11 27 C11 27 22 18 22 10.5 C22 4.5 17.1 0 11 0 Z" />
              <Circle cx="11" cy="10.5" r="3.6" />
            </G>

            {/* paper plane */}
            <G transform="translate(20 92) rotate(-5)">
              <Path d="M0 11 L29 0 L18 29 L12 17 Z" />
              <Path d="M12 17 L29 0" />
            </G>

            {/* dashed route */}
            <Path
              d="M78 78 q12 -16 26 -6 q14 10 26 -3"
              strokeDasharray="2.5 6"
            />

            {/* scooter */}
            <G transform="translate(92 104)">
              <Circle cx="6" cy="14" r="6" />
              <Circle cx="30" cy="14" r="6" />
              <Path d="M6 14 L16 14 L21 5 L14 5 M16 14 L30 14 M21 5 L26 5" />
            </G>

            {/* delivered tick */}
            <G transform="translate(52 40) rotate(4)">
              <Circle cx="10" cy="10" r="10" />
              <Path d="M5 10.5 L8.5 14 L15 6.5" />
            </G>
          </G>
        </Pattern>
      </Defs>

      <Rect x="0" y="0" width="100%" height="100%" fill={baseColor} />
      <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${patternId})`} />
    </Svg>
  );
}
