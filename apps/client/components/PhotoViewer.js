import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Image,
  Modal,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

const MIN_SCALE = 1;
const MAX_SCALE = 5;
const DOUBLE_TAP_SCALE = 2.5;
const DOUBLE_TAP_MS = 280;
const TAP_SLOP = 8;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const distance = (touches) => {
  const [a, b] = touches;
  return Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY);
};

/**
 * Full-screen photo with pinch-zoom, pan and double-tap zoom. Built on core
 * PanResponder/Animated only (no gesture-handler/reanimated in this app), so
 * it ships in an OTA.
 */
export default function PhotoViewer({ visible, uri, title, onClose }) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const scale = useRef(new Animated.Value(1)).current;
  const tx = useRef(new Animated.Value(0)).current;
  const ty = useRef(new Animated.Value(0)).current;

  // Live gesture state kept in refs — PanResponder callbacks are created once.
  const g = useRef({
    scale: 1,
    x: 0,
    y: 0,
    startScale: 1,
    startX: 0,
    startY: 0,
    pinchStartDist: 0,
    touches: 0,
    moved: false,
    lastTapAt: 0,
  }).current;
  const size = useRef({ width, height });
  size.current = { width, height };

  const bounds = (s) => ({
    x: ((s - 1) * size.current.width) / 2,
    y: ((s - 1) * size.current.height) / 2,
  });

  const apply = (s, x, y) => {
    const b = bounds(s);
    g.scale = s;
    g.x = clamp(x, -b.x, b.x);
    g.y = clamp(y, -b.y, b.y);
    scale.setValue(g.scale);
    tx.setValue(g.x);
    ty.setValue(g.y);
  };

  const animateTo = (s, x, y) => {
    const b = bounds(s);
    g.scale = s;
    g.x = clamp(x, -b.x, b.x);
    g.y = clamp(y, -b.y, b.y);
    Animated.parallel([
      Animated.spring(scale, { toValue: g.scale, useNativeDriver: true, friction: 7 }),
      Animated.spring(tx, { toValue: g.x, useNativeDriver: true, friction: 7 }),
      Animated.spring(ty, { toValue: g.y, useNativeDriver: true, friction: 7 }),
    ]).start();
  };

  // Re-anchor whenever the number of fingers changes, so lifting one finger
  // of a pinch doesn't make the photo jump.
  const begin = (evt) => {
    const touches = evt.nativeEvent.touches;
    g.touches = touches.length;
    g.startScale = g.scale;
    g.startX = g.x;
    g.startY = g.y;
    g.pinchStartDist = touches.length >= 2 ? distance(touches) : 0;
    g.anchorX = touches[0]?.pageX ?? 0;
    g.anchorY = touches[0]?.pageY ?? 0;
  };

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (evt) => {
          g.moved = false;
          begin(evt);
        },
        onPanResponderMove: (evt) => {
          const touches = evt.nativeEvent.touches;
          if (touches.length !== g.touches) begin(evt);

          if (touches.length >= 2 && g.pinchStartDist > 0) {
            g.moved = true;
            const next = clamp((g.startScale * distance(touches)) / g.pinchStartDist, MIN_SCALE, MAX_SCALE);
            // Keep the point under the fingers roughly in place.
            const ratio = next / g.startScale;
            apply(next, g.startX * ratio, g.startY * ratio);
            return;
          }

          const dx = (touches[0]?.pageX ?? g.anchorX) - g.anchorX;
          const dy = (touches[0]?.pageY ?? g.anchorY) - g.anchorY;
          if (Math.abs(dx) > TAP_SLOP || Math.abs(dy) > TAP_SLOP) g.moved = true;
          if (g.scale > 1) apply(g.scale, g.startX + dx, g.startY + dy);
        },
        onPanResponderRelease: (evt) => {
          if (!g.moved) {
            const now = Date.now();
            if (now - g.lastTapAt < DOUBLE_TAP_MS) {
              g.lastTapAt = 0;
              if (g.scale > 1.05) {
                animateTo(1, 0, 0);
              } else {
                // Zoom towards the tapped point.
                const { pageX, pageY } = evt.nativeEvent;
                const cx = size.current.width / 2 - pageX;
                const cy = size.current.height / 2 - pageY;
                animateTo(DOUBLE_TAP_SCALE, cx * (DOUBLE_TAP_SCALE - 1), cy * (DOUBLE_TAP_SCALE - 1));
              }
            } else {
              g.lastTapAt = now;
            }
            return;
          }
          if (g.scale < 1.05) animateTo(1, 0, 0);
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  useEffect(() => {
    if (!visible) return;
    setLoading(true);
    setFailed(false);
    apply(1, 0, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, uri]);

  return (
    <Modal visible={visible} transparent={false} animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.backdrop}>
        <Animated.View
          style={[styles.stage, { transform: [{ translateX: tx }, { translateY: ty }, { scale }] }]}
          {...responder.panHandlers}
        >
          {uri ? (
            <Image
              source={{ uri }}
              style={{ width, height }}
              resizeMode="contain"
              onLoad={() => setLoading(false)}
              onError={(e) => {
                console.warn('[PhotoViewer] load failed:', e?.nativeEvent?.error);
                setLoading(false);
                setFailed(true);
              }}
            />
          ) : null}
        </Animated.View>

        {loading && !failed ? (
          <View style={styles.center} pointerEvents="none">
            <ActivityIndicator color="#FFFFFF" />
          </View>
        ) : null}
        {failed ? (
          <View style={styles.center} pointerEvents="none">
            <Ionicons name="image-outline" size={36} color="#94A3B8" />
            <Text style={styles.failedText}>Couldn't load the photo.</Text>
          </View>
        ) : null}

        <View style={[styles.topBar, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
          <Text style={styles.title} numberOfLines={1}>
            {title || 'Photo'}
          </Text>
          <Pressable onPress={onClose} hitSlop={12} style={styles.closeBtn} accessibilityLabel="Close photo">
            <Ionicons name="close" size={24} color="#FFFFFF" />
          </Pressable>
        </View>
        {!failed ? (
          <Text style={[styles.hint, { bottom: insets.bottom + 16 }]} pointerEvents="none">
            Pinch or double-tap to zoom
          </Text>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: '#000000',
  },
  stage: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  center: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  failedText: {
    color: '#CBD5E1',
    fontSize: 14,
  },
  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 8,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  title: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  closeBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.15)',
  },
  hint: {
    position: 'absolute',
    alignSelf: 'center',
    color: '#CBD5E1',
    fontSize: 12,
    backgroundColor: 'rgba(0,0,0,0.5)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    overflow: 'hidden',
  },
});
