import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TextInput,
  Pressable,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Alert,
  ImageBackground,
  Keyboard,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, spacing, radius, typography } from '../lib/theme';
import { session } from '../lib/session';
import {
  getOrderChatThread,
  fetchChatMessages,
  sendChatMessage,
  markChatRead,
  subscribeToOrderChat,
} from '../lib/orderChat';
import { activeCallManager } from '../lib/activeCallManager';

const QUICK_REPLIES = [
  "I'm on my way with your package! 🛵",
  "I've arrived at the pickup node 📦",
  "I'm outside your delivery address 📍",
  "Traffic delay, will be there shortly ⏳",
  "Please come out for handoff 🔔",
];

function dedupeMessages(list) {
  const seen = new Set();
  const result = [];
  for (const item of list) {
    if (!item) continue;
    const key = item.id || ('temp-' + item.created_at);
    if (!seen.has(key)) {
      seen.add(key);
      result.push(item);
    }
  }
  return result;
}

export default function OrderChatScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams();
  const orderId = params?.orderId || params?.order_id;
  const initialThreadId = params?.threadId || params?.thread_id;
  const customerName = params?.customerName || params?.customer_name || 'Customer';
  const orderRef = params?.orderRef || params?.order_ref || (orderId ? '#' + orderId.slice(0, 8).toUpperCase() : '');

  const [riderSession, setRiderSession] = useState(null);
  const [thread, setThread] = useState(initialThreadId ? { id: initialThreadId } : null);
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const flatListRef = useRef(null);

  // 1. Initial Load: Get thread & messages
  useEffect(() => {
    let isMounted = true;

    async function init() {
      try {
        setLoading(true);
        const sess = await session.get();
        if (isMounted) setRiderSession(sess);

        let activeThread = thread;
        if (!activeThread?.id && orderId) {
          activeThread = await getOrderChatThread({
            orderId,
            riderId: sess?.riderId,
          });
          if (isMounted) setThread(activeThread);
        }

        if (activeThread?.id) {
          const fetched = await fetchChatMessages(activeThread.id);
          if (isMounted) {
            setMessages(dedupeMessages(fetched || []));
            markChatRead(activeThread.id);
          }
        }
      } catch (err) {
        console.warn('[OrderChat] Init error:', err.message);
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    init();

    return () => {
      isMounted = false;
    };
  }, [orderId]);

  // 2. Realtime Subscription + 3s Background Polling fallback
  useEffect(() => {
    if (!thread?.id) return;

    // Realtime Postgres changes
    const sub = subscribeToOrderChat({
      threadId: thread.id,
      onNewMessage: (newMsg) => {
        setMessages((prev) => {
          // Remove any temporary optimistic message that has matching text
          const withoutDuplicate = prev.filter(
            (m) => m.id !== newMsg.id && !(m.pending && m.body === newMsg.body)
          );
          return dedupeMessages([...withoutDuplicate, newMsg]);
        });
        if (newMsg.sender_role === 'customer') {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          markChatRead(thread.id);
        }
      },
      onMessageUpdate: (upMsg) => {
        setMessages((prev) =>
          dedupeMessages(prev.map((m) => (m.id === upMsg.id ? { ...m, ...upMsg } : m)))
        );
      },
    });

    // 3-second polling fallback so messages are guaranteed never missed
    const pollTimer = setInterval(async () => {
      try {
        const fresh = await fetchChatMessages(thread.id);
        if (fresh && fresh.length > 0) {
          setMessages((prev) => {
            const hasPending = prev.some((m) => m.pending);
            if (hasPending) {
              // Keep pending messages while updating confirmed ones
              const pendingOnes = prev.filter((m) => m.pending);
              return dedupeMessages([...fresh, ...pendingOnes]);
            }
            if (fresh.length !== prev.length || fresh[fresh.length - 1]?.id !== prev[prev.length - 1]?.id) {
              return dedupeMessages(fresh);
            }
            return prev;
          });
        }
      } catch (_) {}
    }, 3000);

    return () => {
      sub.unsubscribe();
      clearInterval(pollTimer);
    };
  }, [thread?.id]);

  // Auto scroll to bottom when messages update or keyboard opens
  useEffect(() => {
    if (messages.length > 0) {
      setTimeout(() => {
        flatListRef.current?.scrollToEnd({ animated: true });
      }, 100);
    }
  }, [messages.length]);

  useEffect(() => {
    const showSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      () => {
        setTimeout(() => {
          flatListRef.current?.scrollToEnd({ animated: true });
        }, 100);
      }
    );
    return () => {
      showSub.remove();
    };
  }, []);

  // Handle Send Message
  const handleSend = async (textToSend) => {
    const content = (textToSend || inputText).trim();
    if (!content || sending || !thread?.id) return;

    setInputText('');
    setSending(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});

    // Optimistic message
    const tempId = 'temp-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
    const optimisticMsg = {
      id: tempId,
      thread_id: thread.id,
      sender_role: 'rider',
      sender_id: riderSession?.riderId,
      body: content,
      created_at: new Date().toISOString(),
      pending: true,
    };

    setMessages((prev) => dedupeMessages([...prev, optimisticMsg]));

    try {
      const sent = await sendChatMessage({
        threadId: thread.id,
        riderId: riderSession?.riderId,
        text: content,
      });

      if (sent) {
        setMessages((prev) => {
          const replaced = prev.map((m) => (m.id === tempId ? sent : m));
          return dedupeMessages(replaced);
        });
      }
    } catch (err) {
      Alert.alert('Message failed', err?.message || 'Could not send message. Please retry.');
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
    } finally {
      setSending(false);
    }
  };

  // Header Call Customer button
  const handleCallFromChat = async () => {
    if (!orderId) {
      Alert.alert('Voice Call', 'Order information is missing.');
      return;
    }
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      await activeCallManager.startOutboundCall({
        orderId,
        orderRef,
        customerName,
      });
    } catch (err) {
      Alert.alert('Call Error', err?.message || 'Unable to place call.');
    }
  };

  const renderItem = ({ item }) => {
    const isRider = item.sender_role === 'rider';
    const timeStr = item.created_at
      ? new Date(item.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : '';

    return (
      <View
        style={[
          styles.messageRow,
          isRider ? styles.messageRowRider : styles.messageRowCustomer,
        ]}
      >
        <View
          style={[
            styles.bubble,
            isRider ? styles.bubbleRider : styles.bubbleCustomer,
          ]}
        >
          <Text style={[styles.bubbleText, isRider ? styles.bubbleTextRider : styles.bubbleTextCustomer]}>
            {item.body}
          </Text>
          <View style={styles.bubbleFooter}>
            <Text
              style={[
                styles.bubbleTime,
                isRider ? styles.bubbleTimeRider : styles.bubbleTimeCustomer,
              ]}
            >
              {timeStr}
            </Text>
            {isRider ? (
              <Ionicons
                name={item.pending ? 'time-outline' : item.read_at ? 'checkmark-done' : 'checkmark'}
                size={13}
                color={item.read_at ? '#22C55E' : 'rgba(255,255,255,0.65)'}
                style={{ marginLeft: 3 }}
              />
            ) : null}
          </View>
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      {/* Header */}
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          style={styles.backButton}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Ionicons name="arrow-back" size={24} color={colors.charcoal} />
        </Pressable>

        <View style={styles.headerInfo}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {customerName}
          </Text>
          <Text style={styles.headerSubtitle}>
            {orderRef ? `Order ${orderRef} • Assigned` : 'Active Delivery'}
          </Text>
        </View>

        {/* Voice Call shortcut */}
        <Pressable
          onPress={handleCallFromChat}
          style={styles.callButton}
          accessibilityRole="button"
          accessibilityLabel="Call customer"
        >
          <Ionicons name="call" size={18} color={colors.white} />
        </Pressable>
      </View>

      {/* Main Container with KeyboardAvoidingView */}
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 20}
      >
        <ImageBackground
          source={require('../assets/chat_bg.png')}
          resizeMode="repeat"
          style={styles.chatBackground}
        >
          {loading ? (
            <View style={styles.centerContainer}>
              <ActivityIndicator size="large" color={colors.green} />
              <Text style={styles.loadingText}>Connecting to order chat...</Text>
            </View>
          ) : messages.length === 0 ? (
            <View style={styles.emptyContainer}>
              <View style={styles.emptyIconCircle}>
                <Ionicons name="chatbubbles-outline" size={36} color={colors.green} />
              </View>
              <Text style={styles.emptyTitle}>Chat with your customer</Text>
              <Text style={styles.emptySubtitle}>
                Send updates, ask for directions, or confirm delivery details.
              </Text>
            </View>
          ) : (
            <FlatList
              ref={flatListRef}
              data={messages}
              keyExtractor={(item, index) => (item?.id ? String(item.id) : `msg-${index}`)}
              renderItem={renderItem}
              contentContainerStyle={styles.listContent}
              onContentSizeChange={() => flatListRef.current?.scrollToEnd({ animated: true })}
              showsVerticalScrollIndicator={false}
            />
          )}

          {/* Quick Replies Carousel */}
          <View style={styles.quickRepliesContainer}>
            <FlatList
              horizontal
              showsHorizontalScrollIndicator={false}
              data={QUICK_REPLIES}
              keyExtractor={(item, index) => `quick-${index}`}
              contentContainerStyle={styles.quickRepliesList}
              renderItem={({ item }) => (
                <Pressable
                  style={styles.quickReplyChip}
                  onPress={() => handleSend(item)}
                  accessibilityRole="button"
                >
                  <Text style={styles.quickReplyText}>{item}</Text>
                </Pressable>
              )}
            />
          </View>

          {/* Input Bar */}
          <View style={[styles.inputBar, { paddingBottom: Math.max(insets.bottom, 10) }]}>
            <TextInput
              style={styles.input}
              value={inputText}
              onChangeText={setInputText}
              placeholder="Type a message to customer..."
              placeholderTextColor="#94A3B8"
              multiline
              maxLength={500}
            />
            <Pressable
              style={[
                styles.sendButton,
                (!inputText.trim() || sending) && styles.sendButtonDisabled,
              ]}
              onPress={() => handleSend()}
              disabled={!inputText.trim() || sending}
              accessibilityRole="button"
              accessibilityLabel="Send message"
            >
              {sending ? (
                <ActivityIndicator size="small" color={colors.white} />
              ) : (
                <Ionicons name="send" size={18} color={colors.white} />
              )}
            </Pressable>
          </View>
        </ImageBackground>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.white,
  },
  flex: {
    flex: 1,
  },
  chatBackground: {
    flex: 1,
    backgroundColor: '#ece7de',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.white,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    zIndex: 10,
  },
  backButton: {
    padding: spacing.xs,
    marginRight: spacing.sm,
  },
  headerInfo: {
    flex: 1,
  },
  headerTitle: {
    ...typography.headline,
    fontSize: 16,
    color: colors.charcoal,
    fontWeight: '700',
  },
  headerSubtitle: {
    ...typography.caption,
    color: colors.muted,
    marginTop: 1,
  },
  callButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  loadingText: {
    ...typography.body,
    color: colors.muted,
  },
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  emptyIconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.softGreen,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  emptyTitle: {
    ...typography.headline,
    fontSize: 18,
    color: colors.charcoal,
    fontWeight: '700',
    marginBottom: spacing.xs,
  },
  emptySubtitle: {
    ...typography.body,
    color: colors.muted,
    textAlign: 'center',
    lineHeight: 20,
  },
  listContent: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    gap: 4,
  },
  messageRow: {
    flexDirection: 'row',
    marginBottom: 6,
  },
  messageRowRider: {
    justifyContent: 'flex-end',
  },
  messageRowCustomer: {
    justifyContent: 'flex-start',
  },
  bubble: {
    maxWidth: '82%',
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 2,
    elevation: 1,
  },
  bubbleRider: {
    backgroundColor: '#0F172A', // Crisp premium dark slate for rider
    borderBottomRightRadius: 3,
  },
  bubbleCustomer: {
    backgroundColor: colors.white,
    borderBottomLeftRadius: 3,
  },
  bubbleText: {
    ...typography.body,
    fontSize: 15,
    lineHeight: 21,
  },
  bubbleTextRider: {
    color: colors.white,
  },
  bubbleTextCustomer: {
    color: colors.charcoal,
  },
  bubbleFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    marginTop: 4,
  },
  bubbleTime: {
    fontSize: 11,
  },
  bubbleTimeRider: {
    color: 'rgba(255, 255, 255, 0.65)',
  },
  bubbleTimeCustomer: {
    color: colors.muted,
  },
  quickRepliesContainer: {
    backgroundColor: 'rgba(248, 250, 252, 0.94)',
    paddingVertical: 7,
    borderTopWidth: 1,
    borderTopColor: 'rgba(226, 232, 240, 0.8)',
  },
  quickRepliesList: {
    paddingHorizontal: spacing.md,
    gap: 8,
  },
  quickReplyChip: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 7,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 1,
    elevation: 1,
  },
  quickReplyText: {
    ...typography.caption,
    color: colors.charcoal,
    fontWeight: '500',
  },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingTop: 8,
    backgroundColor: colors.white,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    gap: spacing.sm,
  },
  input: {
    flex: 1,
    minHeight: 40,
    maxHeight: 100,
    backgroundColor: '#F1F5F9',
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 8,
    ...typography.body,
    color: colors.charcoal,
  },
  sendButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendButtonDisabled: {
    backgroundColor: '#94A3B8',
    opacity: 0.6,
  },
});
