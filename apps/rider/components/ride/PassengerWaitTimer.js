import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, elevation } from '../../lib/theme';

const FREE_WAIT_SECONDS = 300; // 5 minutes

export default function PassengerWaitTimer({ onNoShowUnlocked, style }) {
  const [secondsRemaining, setSecondsRemaining] = useState(FREE_WAIT_SECONDS);

  useEffect(() => {
    const interval = setInterval(() => {
      setSecondsRemaining((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          if (onNoShowUnlocked) onNoShowUnlocked();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [onNoShowUnlocked]);

  const mins = Math.floor(secondsRemaining / 60);
  const secs = secondsRemaining % 60;
  const timeFormatted = `${mins}:${secs < 10 ? '0' : ''}${secs}`;

  const isExpired = secondsRemaining === 0;
  const isUrgent = secondsRemaining <= 60 && !isExpired;

  return (
    <View
      style={[
        styles.container,
        isUrgent && styles.containerUrgent,
        isExpired && styles.containerExpired,
        style,
      ]}
    >
      <View style={styles.iconBox}>
        <Ionicons
          name={isExpired ? 'alert-circle' : 'time'}
          size={18}
          color={isExpired ? '#DC2626' : isUrgent ? '#D97706' : colors.green}
        />
      </View>

      <View style={styles.textWrap}>
        <Text style={styles.timerTitle}>
          {isExpired
            ? 'Free waiting time expired'
            : isUrgent
            ? 'Free wait time ending soon'
            : 'Free wait time remaining'}
        </Text>
        <Text style={styles.timerSubtitle}>
          {isExpired
            ? 'You can now cancel as a Passenger No-Show without penalty.'
            : 'Wait at pickup spot for passenger.'}
        </Text>
      </View>

      <View
        style={[
          styles.timePill,
          isUrgent && styles.timePillUrgent,
          isExpired && styles.timePillExpired,
        ]}
      >
        <Text
          style={[
            styles.timeText,
            isUrgent && styles.timeTextUrgent,
            isExpired && styles.timeTextExpired,
          ]}
        >
          {timeFormatted}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F0FDF4',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderColor: '#DCFCE7',
  },
  containerUrgent: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  containerExpired: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FCA5A5',
  },
  iconBox: {
    marginRight: 10,
  },
  textWrap: {
    flex: 1,
  },
  timerTitle: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.text,
  },
  timerSubtitle: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 1,
  },
  timePill: {
    backgroundColor: '#DCFCE7',
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: radius.md,
  },
  timePillUrgent: {
    backgroundColor: '#FEF3C7',
  },
  timePillExpired: {
    backgroundColor: '#FEE2E2',
  },
  timeText: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.green,
  },
  timeTextUrgent: {
    color: '#D97706',
  },
  timeTextExpired: {
    color: '#DC2626',
  },
});
