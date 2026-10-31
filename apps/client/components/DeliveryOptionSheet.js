import { View, Text, Pressable, Modal, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radius, elevation, typography } from '../lib/theme';
import { DELIVERY_OPTIONS } from '../lib/deliveryOptions';
import Icon from './Icon';

/**
 * Bottom sheet for picking `draft.deliveryOption` — opened from Pickup's
 * "Confirm pickup" (first choice) and reopened from Dropoff via a "Change"
 * link (same component, same list, no duplicated option data).
 *
 * `availability` (optional) is draft.routeOptions — quote_delivery_options()
 * keyed by option. Only Dropoff has it (it needs the dropoff point); an
 * option it marks unavailable is shown disabled with the server's reason.
 */
export default function DeliveryOptionSheet({ visible, selected, onSelect, onClose, availability }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={[styles.sheet, { paddingBottom: 36 + insets.bottom }]} onPress={(e) => e.stopPropagation()}>
          <View style={styles.handle} />
          <View style={styles.header}>
            <View>
              <Text style={styles.title}>Delivery speed</Text>
              <Text style={styles.subtitle}>Choose how quickly you need it delivered</Text>
            </View>
            <Pressable onPress={onClose} hitSlop={10} style={styles.closeBtn}>
              <Icon name="close" size={18} color={colors.muted} />
            </Pressable>
          </View>

          <View style={styles.optionsList}>
            {DELIVERY_OPTIONS.map((option) => {
              const active = selected === option.value;
              const comingSoon = option.enabled === false;
              const routeRow = availability?.[option.value];
              const blockedReason = !comingSoon && routeRow && !routeRow.available ? routeRow.reason : null;
              const disabled = comingSoon || routeRow?.available === false;
              return (
                <Pressable
                  key={option.value}
                  style={[
                    styles.row,
                    active && styles.rowActive,
                    disabled && styles.rowDisabled,
                  ]}
                  onPress={() => {
                    if (disabled) return;
                    onSelect(option.value);
                  }}
                >
                  <View style={styles.radioSlot}>
                    <View style={[styles.radioOuter, active && styles.radioOuterActive]}>
                      {active ? <View style={styles.radioInner} /> : null}
                    </View>
                  </View>

                  <View style={{ flex: 1 }}>
                    <View style={styles.titleRow}>
                      <Text style={[styles.rowLabel, active && styles.rowLabelActive]}>
                        {option.label}
                      </Text>
                      {option.value === 'INSTANT' ? (
                        <View style={styles.speedBadge}>
                          <Text style={styles.speedBadgeText}>FASTEST</Text>
                        </View>
                      ) : null}
                    </View>
                    <Text style={styles.rowHint}>{option.hint}</Text>
                    {option.detail ? <Text style={styles.rowDetail}>{option.detail}</Text> : null}
                    {blockedReason ? <Text style={styles.rowBlocked}>{blockedReason}</Text> : null}
                    {/* Standard is always NodeSend (its detail line says so). */}
                    {!disabled && option.value !== 'STANDARD' && routeRow?.required_vehicle_type === 'NODESEND' ? (
                      <Text style={styles.rowDetail}>Long distance — goes by NodeSend</Text>
                    ) : null}
                  </View>

                  {comingSoon ? (
                    <View style={styles.comingSoonBadge}>
                      <Text style={styles.comingSoon}>Coming soon</Text>
                    </View>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: colors.scrim,
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingTop: 12,
    paddingBottom: 36,
    paddingHorizontal: 22,
    borderTopWidth: 1,
    borderColor: colors.borderLight,
    shadowColor: '#0F172A',
    shadowOpacity: 0.08,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: -4 },
    elevation: 6,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.borderStrong,
    alignSelf: 'center',
    marginBottom: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 16,
  },
  title: {
    color: colors.charcoal,
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  subtitle: {
    color: colors.muted,
    fontSize: 13,
    marginTop: 2,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.softGray,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionsList: {
    gap: 12,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderRadius: radius.xl,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    gap: 12,
  },
  rowActive: {
    borderColor: colors.green,
    backgroundColor: '#F0FDF4',
  },
  rowDisabled: {
    opacity: 0.5,
  },
  radioSlot: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOuterActive: {
    borderColor: colors.green,
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.green,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rowLabel: {
    color: colors.charcoal,
    fontSize: 16,
    fontWeight: '700',
  },
  rowLabelActive: {
    color: colors.green,
  },
  rowHint: {
    color: colors.muted,
    fontSize: 13,
    marginTop: 2,
    lineHeight: 18,
  },
  rowDetail: {
    color: colors.subtle,
    fontSize: 11,
    marginTop: 3,
    fontWeight: '600',
  },
  rowBlocked: {
    color: colors.orange,
    fontSize: 12,
    marginTop: 4,
    lineHeight: 16,
    fontWeight: '600',
  },
  speedBadge: {
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#86EFAC',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.full,
  },
  speedBadgeText: {
    color: '#16A34A',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  comingSoonBadge: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.full,
  },
  comingSoon: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: '700',
  },
});
