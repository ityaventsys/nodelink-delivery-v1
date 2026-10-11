import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, Pressable, Alert, Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { fetchSupportContacts } from '../lib/support';

/**
 * NodeLink's support lines to call (portal 0115), for screens that are not
 * about one order. Renders nothing until the numbers have loaded.
 *
 * @param {{ title?: string, style?: object }} props
 */
export function SupportLines({ title = 'Need help? Call NodeLink support', style }) {
  const [contacts, setContacts] = useState([]);

  useEffect(() => {
    let active = true;
    fetchSupportContacts().then((rows) => {
      if (active) setContacts(rows);
    });
    return () => {
      active = false;
    };
  }, []);

  if (contacts.length === 0) return null;

  const handleCall = (phone) => {
    Linking.openURL(`tel:${phone}`).catch(() => {
      Alert.alert('Could not start the call', `Dial ${phone} from your phone.`);
    });
  };

  return (
    <View style={[styles.card, style]}>
      <View style={styles.headerRow}>
        <Ionicons name="headset-outline" size={16} color="#0F172A" />
        <Text style={styles.title}>{title}</Text>
      </View>
      <View style={styles.lines}>
        {contacts.map((contact) => (
          <Pressable
            key={`${contact.kind}-${contact.phone}`}
            onPress={() => handleCall(contact.phone)}
            style={({ pressed }) => [styles.line, pressed && styles.linePressed]}
            accessibilityRole="button"
            accessibilityLabel={`Call ${contact.label} on ${contact.phone}`}
          >
            <Ionicons name="call-outline" size={14} color="#15803D" />
            <Text style={styles.lineText}>{contact.phone}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 12,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { flex: 1, fontSize: 12.5, fontWeight: '700', color: '#0F172A' },
  lines: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#BBF7D0',
    borderRadius: 999,
    paddingVertical: 7,
    paddingHorizontal: 12,
  },
  linePressed: { opacity: 0.7 },
  lineText: { fontSize: 13, fontWeight: '700', color: '#15803D' },
});
