import { View, Text, Pressable, Modal, StyleSheet } from 'react-native';
import { colors, radius } from '@nodelink/shared';
import { DELIVERY_OPTIONS } from '../lib/deliveryOptions';
import Icon from './Icon';

/**
 * Bottom sheet for picking `draft.deliveryOption` — opened from Pickup's
 * "Confirm pickup" (first choice) and reopened from Dropoff via a "Change"
 * link (same component, same list, no duplicated option data). Picking a
 * row is the only way to close it other than the backdrop/X — there's no
 * separate "confirm" step, matching how the old inline chip picker worked.
 * Each row states both the timing promise (`option.hint`) and the
 * weight/vehicle constraint (`option.detail`) explicitly — see
 * DELIVERY_OPTIONS' comment in lib/deliveryOptions.js for why.
 * `option.enabled === false` (currently just STANDARD) still renders the
 * row — dimmed, with a "Coming soon" tag instead of the selected-dot slot —
 * rather than hiding it, so the customer knows it exists; tapping it is a
 * no-op.
 */
export default function DeliveryOptionSheet({ visible, selected, onSelect, onClose }) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={() => {}}>
          <View style={styles.header}>
            <Text style={styles.title}>Delivery option</Text>
            <Pressable onPress={onClose} hitSlop={10}>
              <Icon name="close" size={20} color={colors.muted} />
            </Pressable>
          </View>

          {DELIVERY_OPTIONS.map((option) => {
            const active = selected === option.value;
            const disabled = option.enabled === false;
            return (
              <Pressable
                key={option.value}
                style={[styles.row, active && styles.rowActive, disabled && styles.rowDisabled]}
                onPress={() => {
                  if (disabled) return;
                  onSelect(option.value);
                }}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[styles.rowLabel, active && styles.rowLabelActive]}>{option.label}</Text>
                  <Text style={styles.rowHint}>{option.hint}</Text>
                  {option.detail ? <Text style={styles.rowDetail}>{option.detail}</Text> : null}
                </View>
                {disabled ? (
                  <Text style={styles.comingSoon}>Coming soon</Text>
                ) : active ? (
                  <View style={styles.dot} />
                ) : null}
              </Pressable>
            );
          })}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.35)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.white,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingTop: 8,
    paddingBottom: 28,
    paddingHorizontal: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
  },
  title: { color: colors.charcoal, fontSize: 16, fontWeight: '700' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.border,
    marginBottom: 10,
  },
  rowActive: { borderColor: colors.green, backgroundColor: 'rgba(0,135,81,0.06)' },
  rowDisabled: { opacity: 0.5 },
  rowLabel: { color: colors.charcoal, fontSize: 16, fontWeight: '600' },
  rowLabelActive: { color: colors.green },
  rowHint: { color: colors.muted, fontSize: 13, marginTop: 2 },
  rowDetail: { color: colors.muted, fontSize: 12, marginTop: 3, fontStyle: 'italic' },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.green },
  comingSoon: { color: colors.muted, fontSize: 11, fontWeight: '700' },
});
