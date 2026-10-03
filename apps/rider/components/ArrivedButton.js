import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Button } from './Button';
import { requestForegroundLocation } from '../lib/location';
import { hasArrived, markArrivedNow, subscribeArrival } from '../lib/arrivalWatch';

// "I've arrived" for the pickup stage (portal 0087). Arrival is normally
// detected automatically from GPS; this lets the rider ask the server right
// now with a fresh fix. The server still decides — if they're too far it
// says how far, and nothing is sent to the node agent or customer.

function friendlyError(err) {
  const msg = (err?.message || '').toLowerCase();
  if (msg.includes('not assigned to you')) return 'This order is no longer assigned to you.';
  if (msg.includes('not waiting for pickup')) return 'This order is no longer waiting for pickup.';
  if (msg.includes('location is required') || msg.includes('no pickup position')) {
    return "Couldn't check your position. Make sure GPS is on and try again.";
  }
  return "Couldn't reach NodeLink. Check your connection and try again.";
}

/**
 * @param {{ orderId: string, compact?: boolean }} props
 */
export function ArrivedButton({ orderId, compact = false }) {
  const [arrived, setArrived] = useState(() => hasArrived(orderId, 'pickup'));
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    setArrived(hasArrived(orderId, 'pickup'));
    setMessage('');
    return subscribeArrival((t) => {
      if (t.orderId === orderId && t.stage === 'pickup') {
        setArrived(t.arrived);
        if (t.arrived) setMessage('');
      }
    });
  }, [orderId]);

  const handlePress = async () => {
    if (!orderId || checking) return;
    setChecking(true);
    setMessage('');
    try {
      const { position } = await requestForegroundLocation();
      if (!position?.coords) {
        setMessage("Couldn't get your location. Make sure GPS is on and try again.");
        return;
      }
      const row = await markArrivedNow(orderId, position.coords);
      if (row?.arrived) {
        setArrived(true);
      } else if (row) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
        setMessage(
          `You are ${row.distance_m} m from the pickup point. Move within ${row.radius_m} m.`
        );
      }
    } catch (err) {
      setMessage(friendlyError(err));
    } finally {
      setChecking(false);
    }
  };

  if (arrived) {
    return (
      <View style={[styles.arrivedRow, compact && styles.arrivedRowCompact]}>
        <Ionicons name="checkmark-circle" size={compact ? 15 : 17} color="#059669" />
        <Text style={styles.arrivedText} numberOfLines={2}>
          At pickup — the node agent has been alerted that you're here
        </Text>
      </View>
    );
  }

  return (
    <View style={compact ? styles.wrapCompact : styles.wrap}>
      <Button
        onPress={handlePress}
        loading={checking}
        disabled={checking}
        variant="blue"
        size={compact ? 'sm' : 'md'}
        block
        icon={<Ionicons name="location" size={compact ? 15 : 17} color="#FFF" />}
      >
        I've arrived
      </Button>
      {message ? (
        <Text style={styles.message} accessibilityLiveRegion="polite">
          {message}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: 10 },
  wrapCompact: { marginBottom: 8 },
  message: {
    fontSize: 12,
    fontWeight: '600',
    color: '#B45309',
    marginTop: 6,
    textAlign: 'center',
  },
  arrivedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 10,
  },
  arrivedRowCompact: { paddingVertical: 7, marginBottom: 8 },
  arrivedText: { flex: 1, fontSize: 12, fontWeight: '700', color: '#065F46' },
});
