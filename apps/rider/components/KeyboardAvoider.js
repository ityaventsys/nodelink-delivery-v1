import { useEffect, useRef, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, View } from 'react-native';

/**
 * Keeps its children above the on-screen keyboard.
 *
 * Android is edge-to-edge (SDK 54), so the window no longer shrinks when the
 * keyboard opens and `adjustResize` does nothing: a field near the bottom of a
 * form ends up typed into blind. On Android this pads the bottom by however
 * much the keyboard actually overlaps this view, measured on screen so a header
 * above it needs no offset. A ScrollView inside shrinks with it and brings the
 * focused field into view. iOS keeps the stock KeyboardAvoidingView.
 */
export default function KeyboardAvoider({ style, children, ...viewProps }) {
  const ref = useRef(null);
  const [overlap, setOverlap] = useState(0);

  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    const show = Keyboard.addListener('keyboardDidShow', (e) => {
      const keyboardTop = e?.endCoordinates?.screenY;
      if (keyboardTop == null || !ref.current) return;
      ref.current.measureInWindow((_x, y, _width, height) => {
        setOverlap(Math.max(0, Math.round(y + height - keyboardTop)));
      });
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => setOverlap(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  if (Platform.OS !== 'android') {
    return (
      <KeyboardAvoidingView style={style} behavior="padding" {...viewProps}>
        {children}
      </KeyboardAvoidingView>
    );
  }

  return (
    <View ref={ref} style={[style, { paddingBottom: overlap }]} collapsable={false} {...viewProps}>
      {children}
    </View>
  );
}
