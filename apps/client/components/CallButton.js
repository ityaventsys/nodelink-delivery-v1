import { Pressable, Text, StyleSheet } from 'react-native';
import { colors, radius, CALL_PHASE, isActiveDelivery } from '@nodelink/shared';
import Icon from './Icon';
import { useCall } from '../lib/callContext';
import { useToast } from '../lib/toast';

// "Call your rider" — on the live order tracking screen. Shown only while the
// order is in a state where a rider is actually on it (spec §4.1); the
// call_ring RPC rejects otherwise, but a dead button shouldn't be there.
export function canCallOnOrder(order) {
  return Boolean(order?.assigned_rider_id) && isActiveDelivery(order?.status);
}

export default function CallButton({ order }) {
  const { startCall, phase } = useCall();
  const { showToast } = useToast();

  if (!canCallOnOrder(order)) return null;

  const busy = phase !== CALL_PHASE.IDLE;

  async function onPress() {
    if (busy) return;
    const { ok, error } = await startCall(order);
    if (!ok) showToast(error || 'Could not start the call.', { tone: 'error' });
  }

  return (
    <Pressable style={[styles.btn, busy && styles.btnOff]} onPress={onPress} disabled={busy}>
      <Icon name="phone" size={18} color={colors.white} />
      <Text style={styles.text}>Call your rider</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: colors.green,
    borderRadius: radius.md,
    paddingVertical: 15,
    marginTop: 12,
  },
  btnOff: { opacity: 0.5 },
  text: { color: colors.white, fontSize: 15, fontWeight: '700' },
});
