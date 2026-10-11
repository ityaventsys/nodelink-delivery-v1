import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  StatusBar,
  TextInput,
  View,
} from 'react-native';

// Gap left between the focused field and the top of the keyboard.
const FIELD_CLEARANCE = 72;

/**
 * Keeps its children above the on-screen keyboard.
 *
 * Android is edge-to-edge (SDK 54), so the window no longer shrinks when the
 * keyboard opens and `adjustResize` does nothing: a field near the bottom of a
 * form ends up typed into blind. On Android this pads the bottom by however
 * much the keyboard actually overlaps this view, measured on screen so a header
 * above it needs no offset. A ScrollView inside shrinks with it and brings the
 * focused field into view. iOS keeps the stock KeyboardAvoidingView.
 *
 * The two measurements don't share an origin: the keyboard's `screenY` counts
 * from the top of the screen, while `measureInWindow` counts from below the
 * status bar. The status bar height is added back so the padding isn't short
 * by that much, which left the last field half under the keyboard.
 *
 * Pass the inner ScrollView's ref as `scrollRef` to also have the focused field
 * scrolled clear of the keyboard: Android only brings it flush with the
 * keyboard's edge, and not at all when it sits in the newly padded area.
 */
export default function KeyboardAvoider({ style, children, scrollRef, ...viewProps }) {
  const ref = useRef(null);
  const keyboardTopRef = useRef(null);
  const [overlap, setOverlap] = useState(0);

  const revealFocusedField = useCallback(() => {
    const scroll = scrollRef?.current;
    const input = TextInput.State.currentlyFocusedInput();
    const keyboardTop = keyboardTopRef.current;
    if (!scroll || !input || keyboardTop == null) return;
    const statusBar = StatusBar.currentHeight || 0;
    input.measureInWindow((_x, y, _width, height) => {
      // Already clear of the keyboard: leave the scroll position alone.
      if (y + statusBar + height + FIELD_CLEARANCE <= keyboardTop) return;
      scroll.measureInWindow((_sx, scrollY) => {
        scroll.scrollResponderScrollNativeHandleToKeyboard(
          input,
          scrollY + statusBar + FIELD_CLEARANCE,
          true
        );
      });
    });
  }, [scrollRef]);

  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    const show = Keyboard.addListener('keyboardDidShow', (e) => {
      const keyboardTop = e?.endCoordinates?.screenY;
      if (keyboardTop == null || !ref.current) return;
      keyboardTopRef.current = keyboardTop;
      ref.current.measureInWindow((_x, y, _width, height) => {
        const bottom = y + (StatusBar.currentHeight || 0) + height;
        setOverlap(Math.max(0, Math.round(bottom - keyboardTop)));
      });
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => {
      keyboardTopRef.current = null;
      setOverlap(0);
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  // Runs once the padding has been laid out, so the ScrollView has already
  // shrunk and has room to scroll.
  useEffect(() => {
    if (overlap <= 0) return undefined;
    const frame = requestAnimationFrame(revealFocusedField);
    return () => cancelAnimationFrame(frame);
  }, [overlap, revealFocusedField]);

  if (Platform.OS !== 'android') {
    return (
      <KeyboardAvoidingView style={style} behavior="padding" {...viewProps}>
        {children}
      </KeyboardAvoidingView>
    );
  }

  return (
    <View
      ref={ref}
      style={[style, { paddingBottom: overlap }]}
      collapsable={false}
      // Moving to another field while the keyboard is already open fires no
      // keyboard event, so the focus change itself has to trigger the scroll.
      onFocus={() => requestAnimationFrame(revealFocusedField)}
      {...viewProps}
    >
      {children}
    </View>
  );
}
