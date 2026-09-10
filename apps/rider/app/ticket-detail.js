import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ActivityIndicator,
  Keyboard,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, spacing, radius, typography, elevation } from '../lib/theme';
import { StatusPill } from '../components/StatusPill';
import { ChatDoodleBackground } from '../components/ChatDoodleBackground';
import { session } from '../lib/session';
import {
  fetchTicketMessages,
  sendTicketMessage,
  subscribeToTicketMessages,
} from '../lib/tickets';
import { supabase } from '../lib/supabaseClient';

export default function TicketDetailScreen() {
  const { ticketId } = useLocalSearchParams();
  const [ticket, setTicket] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [newMessage, setNewMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [androidKeyboardHeight, setAndroidKeyboardHeight] = useState(0);

  const scrollViewRef = useRef(null);

  // Native Android Keyboard height tracking so keyboard NEVER covers text box
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const showSub = Keyboard.addListener('keyboardDidShow', (e) => {
      setAndroidKeyboardHeight(e.endCoordinates.height);
      setTimeout(() => scrollViewRef.current?.scrollToEnd({ animated: true }), 80);
    });
    const hideSub = Keyboard.addListener('keyboardDidHide', () => {
      setAndroidKeyboardHeight(0);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const loadData = useCallback(async () => {
    if (!ticketId) return;
    try {
      // 1. Fetch ticket details
      const { data: ticketData } = await supabase
        .from('support_tickets')
        .select('*')
        .eq('id', ticketId)
        .single();
      setTicket(ticketData);

      // 2. Fetch conversation messages
      const msgs = await fetchTicketMessages(ticketId);
      setMessages(msgs);
    } catch (err) {
      console.warn('Error loading ticket thread:', err.message);
    } finally {
      setLoading(false);
    }
  }, [ticketId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Real-time subscription to incoming support agent messages
  useEffect(() => {
    if (!ticketId) return;
    const unsubscribe = subscribeToTicketMessages(ticketId, (newMsg) => {
      setMessages((prev) => {
        if (prev.some((m) => m.id === newMsg.id)) return prev;
        return [...prev, newMsg];
      });
      setTimeout(() => scrollViewRef.current?.scrollToEnd({ animated: true }), 200);
    });
    return unsubscribe;
  }, [ticketId]);

  const handleSendMessage = async () => {
    if (!newMessage.trim() || sending) return;
    const text = newMessage.trim();
    setNewMessage('');
    setSending(true);

    try {
      const msg = await sendTicketMessage(ticketId, text);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      if (msg) {
        setMessages((prev) => {
          if (prev.some((m) => m.id === msg.id)) return prev;
          return [...prev, msg];
        });
      }
      setTimeout(() => scrollViewRef.current?.scrollToEnd({ animated: true }), 200);
    } catch (err) {
      console.warn('Failed to send ticket message:', err.message);
    } finally {
      setSending(false);
    }
  };

  const uniqueMessages = useMemo(() => {
    const seen = new Set();
    return messages.filter((m) => {
      if (!m?.id) return true;
      if (seen.has(m.id)) return false;
      seen.add(m.id);
      return true;
    });
  }, [messages]);

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={0}
    >
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        {/* Header */}
        <View style={styles.header}>
          <Pressable
            onPress={() => router.back()}
            hitSlop={12}
            style={styles.backBtn}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Ionicons name="chevron-back" size={22} color={colors.charcoal} />
          </Pressable>
          <View style={styles.headerTitles}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {ticket?.subject || 'Ticket Thread'}
            </Text>
            <Text style={styles.headerSub}>
              Status: {ticket?.status ? ticket.status.replace(/_/g, ' ') : 'open'}
            </Text>
          </View>
          {ticket?.status ? (
            <StatusPill
              label={ticket.status.replace(/_/g, ' ')}
              variant={ticket.status === 'resolved' ? 'green' : ticket.status === 'open' ? 'orange' : 'blue'}
            />
          ) : null}
        </View>

        {/* Chat Area containing Doodle Background and ScrollView */}
        <View style={styles.chatArea}>
          <ChatDoodleBackground />

          {/* Messages Thread */}
          <ScrollView
            ref={scrollViewRef}
            style={styles.thread}
            contentContainerStyle={styles.threadContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            onContentSizeChange={() => scrollViewRef.current?.scrollToEnd({ animated: true })}
          >
            {loading ? (
              <ActivityIndicator size="small" color={colors.green} style={{ marginTop: spacing.xl }} />
            ) : uniqueMessages.length === 0 ? (
              <View style={styles.emptyThread}>
                <Text style={styles.emptyThreadText}>No messages in this ticket yet.</Text>
              </View>
            ) : (
              uniqueMessages.map((m, idx) => {
                const isRider = m.sender_type === 'rider';
                const isAgent = m.sender_type === 'agent';
                const timeStr = new Date(m.created_at).toLocaleTimeString('en-NG', {
                  hour: '2-digit',
                  minute: '2-digit',
                });

                return (
                  <View
                    key={m.id ? `msg-${m.id}` : `msg-idx-${idx}`}
                    style={[
                      styles.messageWrap,
                      isRider ? styles.messageWrapRider : styles.messageWrapAgent,
                    ]}
                  >
                    <View
                      style={[
                        styles.bubble,
                        isRider ? styles.bubbleRider : styles.bubbleAgent,
                      ]}
                    >
                      {!isRider ? (
                        <Text style={styles.senderLabel}>
                          {isAgent ? 'Node Agent / Support' : 'System Notice'}
                        </Text>
                      ) : null}
                      <Text
                        style={[
                          styles.messageText,
                          isRider ? styles.messageTextRider : styles.messageTextAgent,
                        ]}
                      >
                        {m.message}
                      </Text>
                      <View style={styles.metaRow}>
                        <Text
                          style={[
                            styles.messageTime,
                            isRider ? styles.messageTimeRider : styles.messageTimeAgent,
                          ]}
                        >
                          {timeStr}
                        </Text>
                        {isRider ? (
                          <Ionicons name="checkmark-done" size={14} color="#53BDEB" />
                        ) : null}
                      </View>
                    </View>
                  </View>
                );
              })
            )}
          </ScrollView>
        </View>

        {/* Input Bar */}
        <View style={styles.inputBar}>
          <Pressable
            style={styles.actionBtn}
            accessibilityLabel="Attach or Voice Note"
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
            }}
          >
            <Ionicons name="attach" size={22} color="#54656F" />
          </Pressable>
          <TextInput
            style={styles.input}
            placeholder="Type a message or drop voice note..."
            placeholderTextColor="#8696A0"
            value={newMessage}
            onChangeText={setNewMessage}
            multiline
            maxLength={500}
            onFocus={() => {
              setTimeout(() => {
                scrollViewRef.current?.scrollToEnd({ animated: true });
              }, 120);
            }}
          />
          {newMessage.trim() ? (
            <Pressable
              onPress={handleSendMessage}
              disabled={sending}
              style={styles.sendBtn}
              accessibilityRole="button"
              accessibilityLabel="Send message"
            >
              {sending ? (
                <ActivityIndicator size="small" color={colors.white} />
              ) : (
                <Ionicons name="send" size={18} color={colors.white} />
              )}
            </Pressable>
          ) : (
            <Pressable
              style={styles.micBtn}
              accessibilityLabel="Voice note"
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
              }}
            >
              <Ionicons name="mic" size={20} color={colors.white} />
            </Pressable>
          )}
        </View>

        {/* Native Android Keyboard Height Spacer */}
        {Platform.OS === 'android' && androidKeyboardHeight > 0 ? (
          <View style={{ height: androidKeyboardHeight }} />
        ) : null}
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  safe: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: colors.white,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    zIndex: 10,
  },
  backBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.sm,
  },
  headerTitles: { flex: 1, marginRight: spacing.sm },
  headerTitle: { ...typography.titleSm, color: colors.charcoal },
  headerSub: { ...typography.caption, color: colors.muted, fontSize: 11, textTransform: 'capitalize' },
  chatArea: {
    flex: 1,
    position: 'relative',
    overflow: 'hidden',
  },
  thread: { flex: 1, backgroundColor: 'transparent' },
  threadContent: { padding: spacing.md, paddingBottom: spacing.lg },
  emptyThread: { alignItems: 'center', marginTop: spacing.xl * 2 },
  emptyThreadText: { ...typography.caption, color: '#8696A0' },
  messageWrap: { marginBottom: 6, maxWidth: '84%' },
  messageWrapRider: { alignSelf: 'flex-end' },
  messageWrapAgent: { alignSelf: 'flex-start' },
  bubble: {
    paddingHorizontal: 11,
    paddingTop: 7,
    paddingBottom: 5,
    borderRadius: 10,
    ...elevation.xs,
  },
  bubbleRider: {
    backgroundColor: '#E7FFDB',
    borderTopRightRadius: 2,
  },
  bubbleAgent: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 2,
  },
  senderLabel: {
    ...typography.micro,
    color: '#075E54',
    fontWeight: '700',
    fontSize: 11,
    marginBottom: 2,
  },
  messageText: { ...typography.body, fontSize: 14.5, lineHeight: 20 },
  messageTextRider: { color: '#111B21' },
  messageTextAgent: { color: '#111B21' },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-end',
    gap: 3,
    marginTop: 2,
  },
  messageTime: {
    fontSize: 10,
    color: '#667781',
  },
  messageTimeRider: { color: '#667781' },
  messageTimeAgent: { color: '#667781' },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: '#F0F2F5',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(0,0,0,0.08)',
  },
  actionBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    flex: 1,
    minHeight: 40,
    maxHeight: 100,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 9,
    fontSize: 14.5,
    color: '#111B21',
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#00A884',
    alignItems: 'center',
    justifyContent: 'center',
    ...elevation.sm,
  },
  micBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#00A884',
    alignItems: 'center',
    justifyContent: 'center',
    ...elevation.sm,
  },
});
