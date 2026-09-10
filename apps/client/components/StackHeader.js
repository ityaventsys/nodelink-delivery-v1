import { useState } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '@nodelink/shared';
import ConfirmModal from './ConfirmModal';

// Extra breathing room above the title, on top of the status-bar inset —
// this is what pushes every (main) stack header down from where the OS
// would otherwise sit it. Bump this single value to move all headers.
export const HEADER_TOP_MARGIN = 16;

// Custom header for the (main) stack. Replaces the native header so we can
// control the top spacing (native-stack ignores headerStyle.height). Same
// look as before: canvas background, no shadow, bold charcoal title,
// left-aligned. Chevron to pop one screen. A close (✕) at top-right, with a
// confirm, appears only on screens that are more than one hop from Home —
// where the chevron would land somewhere mid-flow, not on Home.
export default function StackHeader({ navigation, options, back, route }) {
  const insets = useSafeAreaInsets();
  const [confirmHome, setConfirmHome] = useState(false);
  const title = options.title ?? route?.name ?? '';

  const state = navigation.getState?.();
  const index = state?.index ?? 0;
  const firstIsHome = state?.routes?.[0]?.name === 'index';
  // The arrow already goes to Home when we're exactly one screen deep on
  // top of Home — no close button needed there.
  const backGoesHome = index === 1 && firstIsHome;
  const showClose = Boolean(back) && !backGoesHome;

  const goHome = () => {
    setConfirmHome(false);
    navigation.popToTop();
  };

  return (
    <View style={[styles.wrap, { paddingTop: insets.top + HEADER_TOP_MARGIN }]}>
      <View style={styles.row}>
        {back ? (
          <Pressable onPress={navigation.goBack} hitSlop={12} style={styles.backBtn}>
            <Text style={styles.backChevron}>‹</Text>
          </Pressable>
        ) : null}

        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>

        {showClose ? (
          <Pressable onPress={() => setConfirmHome(true)} hitSlop={12} style={styles.closeBtn}>
            <Text style={styles.closeIcon}>✕</Text>
          </Pressable>
        ) : null}
      </View>

      <ConfirmModal
        visible={confirmHome}
        title="Leave this screen?"
        message="This will close what you're doing here and take you back to the Home screen."
        confirmLabel="Okay"
        cancelLabel="Stay"
        onConfirm={goHome}
        onCancel={() => setConfirmHome(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    backgroundColor: colors.canvas,
    paddingBottom: 14,
    paddingHorizontal: 16,
  },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 36 },
  backBtn: { marginLeft: -6, marginRight: 4, paddingHorizontal: 4 },
  backChevron: { color: colors.charcoal, fontSize: 32, lineHeight: 32, fontWeight: '300' },
  title: { color: colors.charcoal, fontSize: 19, fontWeight: '700', flexShrink: 1 },
  closeBtn: { marginLeft: 'auto', paddingLeft: 12, paddingVertical: 2 },
  closeIcon: { color: colors.charcoal, fontSize: 20, lineHeight: 22, fontWeight: '500' },
});
