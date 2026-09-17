import { useState } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, typography } from '../lib/theme';
import ConfirmModal from './ConfirmModal';

export const HEADER_TOP_MARGIN = 12;

export default function StackHeader({ navigation, options, back, route }) {
  const insets = useSafeAreaInsets();
  const [confirmHome, setConfirmHome] = useState(false);
  const title = options.title ?? route?.name ?? '';

  const state = navigation.getState?.();
  const index = state?.index ?? 0;
  const firstIsHome = state?.routes?.[0]?.name === 'index';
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
          <Pressable onPress={navigation.goBack} hitSlop={10} style={styles.backBtn}>
            <Ionicons name="chevron-back" size={20} color={colors.charcoal} />
          </Pressable>
        ) : null}

        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>

        {showClose ? (
          <Pressable onPress={() => setConfirmHome(true)} hitSlop={10} style={styles.closeBtn}>
            <Ionicons name="close" size={16} color={colors.muted} />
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
    backgroundColor: colors.bg,
    paddingBottom: 12,
    paddingHorizontal: 20,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 38 },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  backChevron: {
    color: colors.charcoal,
    fontSize: 26,
    lineHeight: 28,
    fontWeight: '400',
    marginTop: -2,
  },
  title: {
    color: colors.charcoal,
    ...typography.titleSm,
    flexShrink: 1,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 'auto',
  },
  closeIcon: { color: colors.muted, fontSize: 13, fontWeight: '700' },
});
