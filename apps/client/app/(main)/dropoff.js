import { View, StyleSheet } from 'react-native';
import { useRouter, Stack } from 'expo-router';
import { colors, looksLikePhoneNumber } from '@nodelink/shared';
import Field from '../../components/Field';
import Button from '../../components/Button';
import { useOrderDraft } from '../../lib/orderDraft';

export default function DropoffScreen() {
  const router = useRouter();
  const { draft, patch } = useOrderDraft();
  const ready =
    draft.dropoffAddress.trim().length > 3 && looksLikePhoneNumber(draft.receiverPhone);

  return (
    <View style={styles.wrap}>
      <Stack.Screen options={{ title: 'Dropoff' }} />
      <Field
        label="Dropoff address"
        placeholder="Street, area, landmark"
        autoCapitalize="words"
        value={draft.dropoffAddress}
        onChangeText={(dropoffAddress) => patch({ dropoffAddress })}
      />
      <Field
        label="Receiver phone"
        placeholder="0802 000 0000"
        keyboardType="phone-pad"
        value={draft.receiverPhone}
        onChangeText={(receiverPhone) => patch({ receiverPhone })}
      />
      <Button
        label="See price"
        disabled={!ready}
        onPress={() => {
          patch({ quoteKobo: 240000 });
          router.push('/(main)/confirm-price');
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.white, padding: 24 },
});
