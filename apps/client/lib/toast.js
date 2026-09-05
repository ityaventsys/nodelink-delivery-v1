import { createContext, useCallback, useContext, useRef, useState } from 'react';
import { Animated, Text, StyleSheet, Platform } from 'react-native';
import { colors, radius } from '@nodelink/shared';

// App-wide toast for transient validation/info messages — e.g. "check the
// privacy box first" — as opposed to inline error text under a specific
// field, which stays inline (a toast for every field error would be noisy).
// Use this for "you tried to do X but Y needs to happen first" nudges;
// keep persistent/blocking errors (failed network calls, etc.) as inline
// text near what they're about, same as before.
//
// No new native dependency — plain Animated API, consistent with how the
// splash bounce/glow was built. Mount <ToastProvider> once, high in the
// tree (see app/_layout.js), then any screen calls useToast().showToast().

const ToastContext = createContext(null);
const AUTO_DISMISS_MS = 2800;
const ANIM_MS = 200;

export function ToastProvider({ children }) {
  const [message, setMessage] = useState(null);
  const [tone, setTone] = useState('default'); // 'default' | 'error'
  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(20)).current;
  const timerRef = useRef(null);

  const hide = useCallback(() => {
    Animated.parallel([
      Animated.timing(opacity, { toValue: 0, duration: ANIM_MS, useNativeDriver: true }),
      Animated.timing(translateY, { toValue: 20, duration: ANIM_MS, useNativeDriver: true }),
    ]).start(() => setMessage(null));
  }, [opacity, translateY]);

  const showToast = useCallback(
    (text, options = {}) => {
      if (timerRef.current) clearTimeout(timerRef.current);
      setTone(options.tone === 'error' ? 'error' : 'default');
      setMessage(text);
      opacity.setValue(0);
      translateY.setValue(20);
      Animated.parallel([
        Animated.timing(opacity, { toValue: 1, duration: ANIM_MS, useNativeDriver: true }),
        Animated.timing(translateY, { toValue: 0, duration: ANIM_MS, useNativeDriver: true }),
      ]).start();
      timerRef.current = setTimeout(hide, options.duration ?? AUTO_DISMISS_MS);
    },
    [opacity, translateY, hide]
  );

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      {message ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.wrap,
            tone === 'error' ? styles.wrapError : styles.wrapDefault,
            { opacity, transform: [{ translateY }] },
          ]}
        >
          <Text style={styles.text}>{message}</Text>
        </Animated.View>
      ) : null}
    </ToastContext.Provider>
  );
}

/**
 * @returns {{ showToast: (text: string, options?: { tone?: 'default'|'error', duration?: number }) => void }}
 */
export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider> — see app/_layout.js');
  return ctx;
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 24,
    right: 24,
    bottom: Platform.OS === 'ios' ? 48 : 32,
    borderRadius: radius.md,
    paddingVertical: 14,
    paddingHorizontal: 18,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  wrapDefault: { backgroundColor: colors.charcoal },
  wrapError: { backgroundColor: colors.orange },
  text: { color: colors.white, fontSize: 14, fontWeight: '600', textAlign: 'center' },
});
