import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius } from '../lib/theme';
import { supabase } from '../lib/supabaseClient';

// "Ask NodeLink to come here" (portal 0178). Shown where a customer picked a
// place no service node covers. The server counts the demand; once 3
// customers ask within 1 km in 30 days the node agent proposes a node, and
// each asker gets an `order_node_opened` push when one reaches them.

const HINTS = {
  not_signed_in: 'Sign in first to send a request.',
  bad_location: 'That place isn’t in Nigeria. Pick another spot.',
  too_many: 'You’ve sent enough requests today. Try again tomorrow.',
};

/**
 * @param {{
 *   latitude: number, longitude: number, label?: string|null,
 *   onCovered?: (reply: { node_id: string, node_name: string }) => void,
 *   style?: object,
 * }} props
 */
export default function NodeRequestButton({ latitude, longitude, label, onCovered, style }) {
  const [state, setState] = useState('idle'); // idle | sending | noted
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  // A new spot is a new request.
  useEffect(() => {
    setState('idle');
    setMessage('');
    setError('');
  }, [latitude, longitude]);

  if (latitude == null || longitude == null) return null;

  const send = async () => {
    setState('sending');
    setError('');
    const { data, error: rpcError } = await supabase.rpc('request_service_node', {
      p_lat: latitude,
      p_lng: longitude,
      p_label: label ? String(label).slice(0, 300) : null,
      p_note: null,
    });
    if (rpcError) {
      setState('idle');
      setError(HINTS[rpcError.hint] || 'Could not send your request. Check your connection and try again.');
      return;
    }
    if (data?.status === 'covered') {
      // A node opened since this screen checked: carry on with the booking.
      setState('idle');
      onCovered?.(data);
      return;
    }
    setState('noted');
    setMessage(data?.message || 'We’ve noted your request. We’ll let you know when NodeLink picks up here.');
  };

  if (state === 'noted') {
    return (
      <View style={[styles.noted, style]}>
        <Ionicons name="checkmark-circle" size={16} color={colors.green} />
        <Text style={styles.notedText}>{message}</Text>
      </View>
    );
  }

  return (
    <View style={style}>
      <Pressable
        onPress={send}
        disabled={state === 'sending'}
        style={({ pressed }) => [styles.button, pressed && { opacity: 0.85 }]}
        accessibilityRole="button"
      >
        {state === 'sending' ? (
          <ActivityIndicator size="small" color={colors.green} />
        ) : (
          <>
            <Ionicons name="megaphone-outline" size={16} color={colors.green} />
            <Text style={styles.buttonText}>Ask NodeLink to come here</Text>
          </>
        )}
      </Pressable>
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 11,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.green,
    backgroundColor: colors.softGreen,
  },
  buttonText: { color: colors.green, fontWeight: '700', fontSize: 14 },
  noted: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 10,
    borderRadius: radius.md,
    backgroundColor: '#F0FDF4',
  },
  notedText: { flex: 1, color: '#166534', fontSize: 13, fontWeight: '600', lineHeight: 18 },
  error: { color: '#DC2626', fontSize: 12, fontWeight: '600', marginTop: 6 },
});
