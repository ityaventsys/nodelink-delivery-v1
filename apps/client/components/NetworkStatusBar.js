import { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, Easing } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { colors } from '@nodelink/shared';

// Moniepoint-style connectivity bar, pinned to the very bottom of the
// screen, mounted once in app/_layout.js so it's visible over whichever
// screen is on top. Red and persistent while offline; on reconnect it
// flips to green for a beat, then slides away on its own. Never shown at
// all if the connection never actually drops during the session.
const RED = '#E12D39';
const RECONNECTED_VISIBLE_MS = 2000;
const ANIM_MS = 250;
const HIDDEN_OFFSET = 48;

export default function NetworkStatusBar() {
  const [mounted, setMounted] = useState(false);
  const [status, setStatus] = useState('offline'); // 'offline' | 'online'
  const translateY = useRef(new Animated.Value(HIDDEN_OFFSET)).current;
  const wasOfflineRef = useRef(false);
  const hideTimerRef = useRef(null);

  useEffect(() => {
    function slideIn() {
      Animated.timing(translateY, {
        toValue: 0,
        duration: ANIM_MS,
        easing: Easing.out(Easing.ease),
        useNativeDriver: true,
      }).start();
    }

    function slideOut() {
      Animated.timing(translateY, {
        toValue: HIDDEN_OFFSET,
        duration: ANIM_MS,
        easing: Easing.in(Easing.ease),
        useNativeDriver: true,
      }).start(() => setMounted(false));
    }

    function handle(state) {
      const online = state.isConnected && state.isInternetReachable !== false;

      if (!online) {
        wasOfflineRef.current = true;
        if (hideTimerRef.current) {
          clearTimeout(hideTimerRef.current);
          hideTimerRef.current = null;
        }
        setStatus('offline');
        setMounted(true);
        slideIn();
        return;
      }

      // Back online — only show anything if we were actually offline first;
      // a normal launch with a healthy connection stays silent.
      if (wasOfflineRef.current) {
        wasOfflineRef.current = false;
        setStatus('online');
        setMounted(true);
        slideIn();
        hideTimerRef.current = setTimeout(slideOut, RECONNECTED_VISIBLE_MS);
      }
    }

    NetInfo.fetch().then(handle);
    const unsubscribe = NetInfo.addEventListener(handle);
    return () => {
      unsubscribe();
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!mounted) return null;

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.bar,
        { backgroundColor: status === 'offline' ? RED : colors.green },
        { transform: [{ translateY }] },
      ]}
    >
      <Text style={styles.text}>
        {status === 'offline' ? 'No internet connection' : 'Back online'}
      </Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 999,
    elevation: 999,
  },
  text: { color: colors.white, fontSize: 13, fontWeight: '600' },
});
