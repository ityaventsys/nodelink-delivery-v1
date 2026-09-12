import Svg, { Path, Line, Rect, Polygon, Circle } from 'react-native-svg';
import { colors } from '@nodelink/shared';

// Hand-drawn SVG icons — the app has no icon-font dependency (see ProfileIcon,
// StackHeader, and the glyphs in (main)/index.js). react-native-svg is already
// a dependency (ChatBackground uses it). Each icon draws in a 24x24 viewBox;
// stroke icons inherit `color`, filled icons (send/play/pause) fill with it.
//
// Add a new icon by adding a case to `renderPaths`.

function renderPaths(name, color, sw) {
  switch (name) {
    // WhatsApp-style paper plane
    case 'send':
      return <Polygon points="3,21 22,12 3,3 3,10 17,12 3,14" fill={color} stroke="none" />;
    case 'mic':
      return (
        <>
          <Path
            d="M12 2a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"
            stroke={color}
            strokeWidth={sw}
            fill="none"
          />
          <Path d="M19 11a7 7 0 0 1-14 0" stroke={color} strokeWidth={sw} fill="none" />
          <Line x1="12" y1="18" x2="12" y2="22" stroke={color} strokeWidth={sw} />
          <Line x1="8" y1="22" x2="16" y2="22" stroke={color} strokeWidth={sw} />
        </>
      );
    case 'trash':
      return (
        <>
          <Line x1="3" y1="6" x2="21" y2="6" stroke={color} strokeWidth={sw} />
          <Path
            d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"
            stroke={color}
            strokeWidth={sw}
            fill="none"
          />
          <Line x1="10" y1="11" x2="10" y2="17" stroke={color} strokeWidth={sw} />
          <Line x1="14" y1="11" x2="14" y2="17" stroke={color} strokeWidth={sw} />
        </>
      );
    case 'play':
      return <Polygon points="6,4 20,12 6,20" fill={color} stroke="none" />;
    case 'pause':
      return (
        <>
          <Rect x="6" y="4" width="4" height="16" rx="1" fill={color} stroke="none" />
          <Rect x="14" y="4" width="4" height="16" rx="1" fill={color} stroke="none" />
        </>
      );
    case 'refresh':
      return (
        <>
          <Path d="M23 4v6h-6" stroke={color} strokeWidth={sw} fill="none" />
          <Path
            d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"
            stroke={color}
            strokeWidth={sw}
            fill="none"
          />
        </>
      );
    case 'chat':
      return (
        <Path
          d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"
          stroke={color}
          strokeWidth={sw}
          fill="none"
        />
      );
    case 'phone':
      return (
        <Path
          d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"
          stroke={color}
          strokeWidth={sw}
          fill="none"
        />
      );
    case 'phone-off':
      return (
        <>
          <Path
            d="M10.68 13.31a16 16 0 0 0 3.41 2.6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 24 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.42 19.42 0 0 1-3.33-2.67m-2.67-3.34a19.79 19.79 0 0 1-3.07-8.63A2 2 0 0 1 6.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L10.09 9.91"
            stroke={color}
            strokeWidth={sw}
            fill="none"
          />
          <Line x1="1" y1="1" x2="23" y2="23" stroke={color} strokeWidth={sw} />
        </>
      );
    case 'mic-off':
      return (
        <>
          <Line x1="1" y1="1" x2="23" y2="23" stroke={color} strokeWidth={sw} />
          <Path
            d="M9 9v2a3 3 0 0 0 5.12 2.12M15 9.34V5a3 3 0 0 0-5.94-.6"
            stroke={color}
            strokeWidth={sw}
            fill="none"
          />
          <Path d="M17 11a5 5 0 0 1-.54 2.27M19 11a7 7 0 0 1-11.5 5.5" stroke={color} strokeWidth={sw} fill="none" />
          <Line x1="12" y1="18" x2="12" y2="22" stroke={color} strokeWidth={sw} />
          <Line x1="8" y1="22" x2="16" y2="22" stroke={color} strokeWidth={sw} />
        </>
      );
    case 'speaker':
      return (
        <>
          <Polygon points="3,9 3,15 8,15 13,20 13,4 8,9" fill={color} stroke="none" />
          <Path d="M16 8a5 5 0 0 1 0 8M19 5a9 9 0 0 1 0 14" stroke={color} strokeWidth={sw} fill="none" />
        </>
      );
    case 'paperclip':
      return (
        <Path
          d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"
          stroke={color}
          strokeWidth={sw}
          fill="none"
        />
      );
    case 'image':
      return (
        <>
          <Rect x="3" y="3" width="18" height="18" rx="2" stroke={color} strokeWidth={sw} fill="none" />
          <Circle cx="8.5" cy="8.5" r="1.6" stroke={color} strokeWidth={sw} fill="none" />
          <Path d="M21 15l-5-5L5 21" stroke={color} strokeWidth={sw} fill="none" />
        </>
      );
    case 'camera':
      return (
        <>
          <Path
            d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"
            stroke={color}
            strokeWidth={sw}
            fill="none"
          />
          <Circle cx="12" cy="13" r="4" stroke={color} strokeWidth={sw} fill="none" />
        </>
      );
    case 'file':
      return (
        <>
          <Path
            d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"
            stroke={color}
            strokeWidth={sw}
            fill="none"
          />
          <Path d="M14 2v6h6" stroke={color} strokeWidth={sw} fill="none" />
          <Line x1="8" y1="13" x2="16" y2="13" stroke={color} strokeWidth={sw} />
          <Line x1="8" y1="17" x2="16" y2="17" stroke={color} strokeWidth={sw} />
        </>
      );
    case 'star':
      return (
        <Path
          d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.86L12 17.77l-6.18 3.23L7 14.14l-5-4.87 6.91-1.01L12 2z"
          fill={color}
          stroke="none"
        />
      );
    case 'star-outline':
      return (
        <Path
          d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.86L12 17.77l-6.18 3.23L7 14.14l-5-4.87 6.91-1.01L12 2z"
          stroke={color}
          strokeWidth={sw}
          fill="none"
        />
      );
    case 'close':
      return (
        <>
          <Line x1="18" y1="6" x2="6" y2="18" stroke={color} strokeWidth={sw} />
          <Line x1="6" y1="6" x2="18" y2="18" stroke={color} strokeWidth={sw} />
        </>
      );
    case 'download':
      return (
        <>
          <Path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" stroke={color} strokeWidth={sw} fill="none" />
          <Path d="M7 10l5 5 5-5" stroke={color} strokeWidth={sw} fill="none" />
          <Line x1="12" y1="15" x2="12" y2="3" stroke={color} strokeWidth={sw} />
        </>
      );
    default:
      return null;
  }
}

export default function Icon({ name, size = 20, color = colors.charcoal, strokeWidth = 2 }) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {renderPaths(name, color, strokeWidth)}
    </Svg>
  );
}
