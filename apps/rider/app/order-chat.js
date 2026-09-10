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
  Keyboard,
  Image,
  Linking,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as DocumentPicker from 'expo-document-picker';
import { Audio } from 'expo-av';
import { colors, spacing, radius, typography, elevation } from '../lib/theme';
import { session } from '../lib/session';
import { ChatDoodleBackground } from '../components/ChatDoodleBackground';
import {
  getOrderChatThread,
  fetchChatMessages,
  sendChatMessage,
  sendChatVoiceNote,
  sendChatAttachment,
  markChatRead,
  subscribeToOrderChat,
} from '../lib/orderChat';
import { getStorageSignedUrl } from '../lib/tickets';
import { activeCallManager } from '../lib/activeCallManager';

const QUICK_REPLIES = [
  "I'm on my way with your package! 🛵",
  "I've arrived at the pickup node 📦",
  "I'm outside your delivery address 📍",
  "Traffic delay, will be there shortly ⏳",
  "Please come out for handoff 🔔",
];

function formatDuration(ms) {
  const total = Math.round((ms || 0) / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function formatBytes(bytes) {
  if (!bytes || bytes < 1) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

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

// Subcomponent: Voice Note Player
function VoiceBubblePlayer({ payload, isRider }) {
  const [sound, setSound] = useState(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [loadingAudio, setLoadingAudio] = useState(false);
  const [positionMs, setPositionMs] = useState(0);
  const [signedUrl, setSignedUrl] = useState(payload?.signedUrl || null);

  useEffect(() => {
    return () => {
      if (sound) {
        sound.unloadAsync().catch(() => {});
      }
    };
  }, [sound]);

  const fetchUrl = async () => {
    if (signedUrl) return signedUrl;
    if (payload?.signedUrl) {
      setSignedUrl(payload.signedUrl);
      return payload.signedUrl;
    }
    try {
      const bucket = payload?.bucket || 'chat-voice';
      const url = await getStorageSignedUrl(bucket, payload?.path);
      if (url) {
        setSignedUrl(url);
        return url;
      }
      return null;
    } catch (_) {
      return null;
    }
  };

  const togglePlay = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    if (isPlaying && sound) {
      await sound.pauseAsync();
      setIsPlaying(false);
      return;
    }

    if (sound) {
      await sound.playAsync();
      setIsPlaying(true);
      return;
    }

    setLoadingAudio(true);
    try {
      const url = await fetchUrl();
      if (!url) {
        Alert.alert('Audio unavailable', 'Unable to retrieve voice note recording.');
        setLoadingAudio(false);
        return;
      }

      await Audio.setAudioModeAsync({
        allowsRecordingIOS: false,
        playsInSilentModeIOS: true,
      });

      const { sound: newSound } = await Audio.Sound.createAsync(
        { uri: url },
        { shouldPlay: true },
        (status) => {
          if (status.isLoaded) {
            setPositionMs(status.positionMillis);
            if (status.didJustFinish) {
              setIsPlaying(false);
              setPositionMs(0);
              newSound.setPositionAsync(0).catch(() => {});
            }
          }
        }
      );

      setSound(newSound);
      setIsPlaying(true);
    } catch (err) {
      console.warn('Playback error:', err.message);
    } finally {
      setLoadingAudio(false);
    }
  };

  const totalDuration = payload?.durationMs || 0;
  const displayTime = isPlaying && positionMs > 0 ? positionMs : totalDuration;
  const progressRatio = totalDuration > 0 ? Math.min(positionMs / totalDuration, 1) : 0;

  return (
    <View style={styles.voiceNoteWrap}>
      <Pressable
        onPress={togglePlay}
        style={[
          styles.voicePlayBtn,
          isRider ? styles.voicePlayBtnRider : styles.voicePlayBtnCustomer,
        ]}
        accessibilityRole="button"
        accessibilityLabel={isPlaying ? 'Pause voice note' : 'Play voice note'}
      >
        {loadingAudio ? (
          <ActivityIndicator size="small" color={isRider ? colors.white : colors.green} />
        ) : (
          <Ionicons
            name={isPlaying ? 'pause' : 'play'}
            size={18}
            color={isRider ? colors.white : colors.green}
          />
        )}
      </Pressable>

      <View style={styles.voiceProgressWrap}>
        <View style={[styles.voiceWaveBar, isRider && styles.voiceWaveBarRider]}>
          <View
            style={[
              styles.voiceWaveFill,
              isRider && styles.voiceWaveFillRider,
              { width: `${Math.round(progressRatio * 100)}%` },
            ]}
          />
        </View>
        <Text style={[styles.voiceDurationText, isRider ? styles.voiceDurationTextRider : styles.voiceDurationTextCustomer]}>
          {formatDuration(displayTime)}
        </Text>
      </View>
    </View>
  );
}

// Subcomponent: File / Image Attachment Bubble
function FileBubbleAttachment({ payload, isRider }) {
  const [signedUrl, setSignedUrl] = useState(payload?.signedUrl || null);
  const [loading, setLoading] = useState(false);

  const isImage = payload?.mime?.startsWith('image/');

  const fetchUrl = async () => {
    if (signedUrl) return signedUrl;
    if (payload?.signedUrl) {
      setSignedUrl(payload.signedUrl);
      return payload.signedUrl;
    }
    try {
      const bucket = payload?.bucket || (isImage ? 'chat-files' : 'rider-documents');
      const url = await getStorageSignedUrl(bucket, payload?.path);
      if (url) {
        setSignedUrl(url);
        return url;
      }
      return null;
    } catch (_) {
      return null;
    }
  };

  useEffect(() => {
    if (isImage) {
      fetchUrl();
    }
  }, [isImage]);

  const handleOpen = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setLoading(true);
    try {
      const url = await fetchUrl();
      if (!url) {
        Alert.alert('File unavailable', 'Could not retrieve file URL.');
        return;
      }
      const canOpen = await Linking.canOpenURL(url);
      if (canOpen) {
        await Linking.openURL(url);
      } else {
        Alert.alert('Cannot open file', 'No application installed to open this link.');
      }
    } catch (err) {
      console.warn('Open file error:', err.message);
    } finally {
      setLoading(false);
    }
  };

  if (isImage) {
    return (
      <Pressable onPress={handleOpen} style={styles.imageAttachWrap}>
        {signedUrl ? (
          <Image source={{ uri: signedUrl }} style={styles.attachImage} resizeMode="cover" />
        ) : (
          <View style={styles.imageLoadingBox}>
            <ActivityIndicator size="small" color={colors.green} />
          </View>
        )}
        <Text style={[styles.attachFileName, isRider && styles.attachFileNameRider]} numberOfLines={1}>
          {payload?.name || 'Photo'}
        </Text>
      </Pressable>
    );
  }

  return (
    <Pressable onPress={handleOpen} style={[styles.fileAttachCard, isRider && styles.fileAttachCardRider]}>
      <View style={[styles.fileIconWrap, isRider && styles.fileIconWrapRider]}>
        {loading ? (
          <ActivityIndicator size="small" color={isRider ? colors.white : colors.green} />
        ) : (
          <Ionicons name="document-text" size={22} color={isRider ? colors.white : colors.green} />
        )}
      </View>
      <View style={styles.fileMeta}>
        <Text style={[styles.attachFileName, isRider && styles.attachFileNameRider]} numberOfLines={1}>
          {payload?.name || 'Document.pdf'}
        </Text>
        <Text style={[styles.attachFileSize, isRider && styles.attachFileSizeRider]}>
          {formatBytes(payload?.sizeBytes)} • Attachment
        </Text>
      </View>
      <Ionicons name="download-outline" size={18} color={isRider ? 'rgba(255,255,255,0.7)' : '#667781'} />
    </Pressable>
  );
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

  // Voice recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recordingDuration, setRecordingDuration] = useState(0);
  const recordingRef = useRef(null);
  const timerRef = useRef(null);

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

    const sub = subscribeToOrderChat({
      threadId: thread.id,
      onNewMessage: (newMsg) => {
        setMessages((prev) => {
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

    const pollTimer = setInterval(async () => {
      try {
        const fresh = await fetchChatMessages(thread.id);
        if (fresh && fresh.length > 0) {
          setMessages((prev) => {
            const hasPending = prev.some((m) => m.pending);
            if (hasPending) {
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

  // Handle Send Text Message
  const handleSend = async (textToSend) => {
    const content = (textToSend || inputText).trim();
    if (!content || sending || !thread?.id) return;

    setInputText('');
    setSending(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});

    const tempId = 'temp-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
    const optimisticMsg = {
      id: tempId,
      thread_id: thread.id,
      sender_role: 'rider',
      sender_id: riderSession?.riderId,
      body: content,
      created_at: new Date().toISOString(),
      pending: true,
      kind: 'text',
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

  // Handle Attach Photo or PDF Document
  const handlePickDocument = async () => {
    if (sending || isRecording || !thread?.id) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});

    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ['image/*', 'application/pdf'],
        copyToCacheDirectory: true,
      });

      if (res.canceled || !res.assets || res.assets.length === 0) return;

      const file = res.assets[0];
      setSending(true);

      const msg = await sendChatAttachment({
        threadId: thread.id,
        riderId: riderSession?.riderId,
        uri: file.uri,
        name: file.name,
        mimeType: file.mimeType || 'application/octet-stream',
        size: file.size,
      });

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      if (msg) {
        setMessages((prev) => dedupeMessages([...prev, msg]));
      }
      setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 200);
    } catch (err) {
      console.warn('Attachment upload failed:', err.message);
      Alert.alert('Upload failed', err?.message || 'Unable to attach file.');
    } finally {
      setSending(false);
    }
  };

  // Voice Note Recording
  const startRecording = async () => {
    if (sending || isRecording || !thread?.id) return;
    try {
      const perm = await Audio.requestPermissionsAsync();
      if (perm.status !== 'granted') {
        Alert.alert('Permission needed', 'Microphone access is required to record voice notes.');
        return;
      }

      await Audio.setAudioModeAsync({
        allowsRecordingIOS: true,
        playsInSilentModeIOS: true,
      });

      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});

      const recording = new Audio.Recording();
      await recording.prepareToRecordAsync(Audio.RecordingOptionsPresets.HIGH_QUALITY);
      await recording.startAsync();

      recordingRef.current = recording;
      setIsRecording(true);
      setRecordingDuration(0);

      const start = Date.now();
      timerRef.current = setInterval(() => {
        setRecordingDuration(Date.now() - start);
      }, 200);
    } catch (err) {
      console.warn('Recording start error:', err.message);
      setIsRecording(false);
    }
  };

  const cancelRecording = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    setIsRecording(false);
    setRecordingDuration(0);

    try {
      if (recordingRef.current) {
        await recordingRef.current.stopAndUnloadAsync();
        recordingRef.current = null;
      }
    } catch (_) {}
  };

  const stopAndSendRecording = async () => {
    if (!recordingRef.current || !thread?.id) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});

    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;

    const duration = recordingDuration;
    setIsRecording(false);
    setRecordingDuration(0);
    setSending(true);

    try {
      await recordingRef.current.stopAndUnloadAsync();
      const uri = recordingRef.current.getURI();
      recordingRef.current = null;

      if (!uri || duration < 800) {
        setSending(false);
        return;
      }

      const msg = await sendChatVoiceNote({
        threadId: thread.id,
        riderId: riderSession?.riderId,
        uri,
        durationMs: duration,
      });

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      if (msg) {
        setMessages((prev) => dedupeMessages([...prev, msg]));
      }
      setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 200);
    } catch (err) {
      console.warn('Voice upload failed:', err.message);
      Alert.alert('Voice upload failed', err?.message || 'Unable to upload voice note.');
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

    const isVoice = item.kind === 'voice' || (item.audio_path && !item.file_path);
    const isFile = item.kind === 'file' || (item.file_path && !item.audio_path);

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
          {isVoice ? (
            <VoiceBubblePlayer
              payload={{
                path: item.audio_path,
                durationMs: item.audio_duration_ms,
                mime: item.audio_mime,
                signedUrl: item.signedUrl,
                bucket: 'chat-voice',
              }}
              isRider={isRider}
            />
          ) : isFile ? (
            <FileBubbleAttachment
              payload={{
                path: item.file_path,
                name: item.file_name,
                mime: item.file_mime,
                sizeBytes: item.file_size_bytes,
                signedUrl: item.signedUrl,
                bucket: 'chat-files',
              }}
              isRider={isRider}
            />
          ) : null}

          {item.body ? (
            <Text style={[styles.bubbleText, isRider ? styles.bubbleTextRider : styles.bubbleTextCustomer]}>
              {item.body}
            </Text>
          ) : null}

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
                color={item.read_at ? '#86EFAC' : 'rgba(255,255,255,0.75)'}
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
        <View style={styles.chatArea}>
          <ChatDoodleBackground />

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

          {/* Input Bar or Active Recording Bar */}
          {isRecording ? (
            <View style={[styles.recordingBar, { paddingBottom: Math.max(insets.bottom, spacing.sm) }]}>
              <Pressable
                style={styles.recordingCancelBtn}
                onPress={cancelRecording}
                accessibilityLabel="Discard recording"
              >
                <Ionicons name="trash-outline" size={22} color={colors.danger} />
              </Pressable>
              <View style={styles.recordingTimerWrap}>
                <View style={styles.recordingPulseDot} />
                <Text style={styles.recordingTimerText}>
                  {formatDuration(recordingDuration)}
                </Text>
              </View>
              <Pressable
                style={styles.recordingSendBtn}
                onPress={stopAndSendRecording}
                accessibilityLabel="Send voice note"
              >
                <Ionicons name="arrow-up" size={20} color={colors.white} />
              </Pressable>
            </View>
          ) : (
            <View style={[styles.inputBar, { paddingBottom: Math.max(insets.bottom, 10) }]}>
              <Pressable
                style={styles.actionBtn}
                accessibilityLabel="Attach photo or document"
                onPress={handlePickDocument}
                disabled={sending}
              >
                <Ionicons name="attach" size={22} color="#54656F" />
              </Pressable>
              <TextInput
                style={styles.input}
                placeholder="Message customer..."
                placeholderTextColor="#8696A0"
                value={inputText}
                onChangeText={setInputText}
                multiline
                maxLength={500}
                onFocus={() => {
                  setTimeout(() => {
                    flatListRef.current?.scrollToEnd({ animated: true });
                  }, 120);
                }}
              />
              {inputText.trim() ? (
                <Pressable
                  style={styles.sendButton}
                  onPress={() => handleSend()}
                  disabled={sending}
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
                  accessibilityLabel="Record voice note"
                  onPress={startRecording}
                  disabled={sending}
                >
                  {sending ? (
                    <ActivityIndicator size="small" color={colors.white} />
                  ) : (
                    <Ionicons name="mic" size={20} color={colors.white} />
                  )}
                </Pressable>
              )}
            </View>
          )}
        </View>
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
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    backgroundColor: colors.white,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#E2E8F0',
    gap: spacing.sm,
    zIndex: 10,
  },
  backButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerInfo: {
    flex: 1,
  },
  headerTitle: {
    ...typography.titleSm,
    color: colors.charcoal,
    fontWeight: '700',
    fontSize: 16,
  },
  headerSubtitle: {
    ...typography.caption,
    color: colors.green,
    fontWeight: '600',
    fontSize: 12,
    marginTop: 1,
  },
  callButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
    ...elevation.sm,
  },
  chatArea: {
    flex: 1,
    position: 'relative',
    overflow: 'hidden',
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  loadingText: {
    ...typography.caption,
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
    backgroundColor: 'rgba(11, 91, 79, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  emptyTitle: {
    ...typography.titleSm,
    color: colors.charcoal,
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
    maxWidth: '84%',
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 6,
    borderRadius: 14,
    ...elevation.xs,
  },
  bubbleRider: {
    backgroundColor: '#0B5B4F', // Brand emerald green
    borderTopRightRadius: 2,
  },
  bubbleCustomer: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 2,
  },
  bubbleText: {
    ...typography.body,
    fontSize: 14.5,
    lineHeight: 20,
  },
  bubbleTextRider: {
    color: '#FFFFFF',
  },
  bubbleTextCustomer: {
    color: '#111B21',
  },
  bubbleFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    marginTop: 3,
  },
  bubbleTime: {
    fontSize: 10,
  },
  bubbleTimeRider: {
    color: 'rgba(255, 255, 255, 0.75)',
  },
  bubbleTimeCustomer: {
    color: '#667781',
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
    ...elevation.xs,
  },
  quickReplyText: {
    ...typography.caption,
    color: colors.charcoal,
    fontWeight: '500',
  },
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
  sendButton: {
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
  recordingBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: '#FFFFFF',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  recordingCancelBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recordingTimerWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  recordingPulseDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.danger,
  },
  recordingTimerText: {
    ...typography.body,
    fontWeight: '700',
    color: colors.charcoal,
  },
  recordingSendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
    ...elevation.sm,
  },
  voiceNoteWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 4,
    minWidth: 180,
  },
  voicePlayBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  voicePlayBtnRider: {
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
  },
  voicePlayBtnCustomer: {
    backgroundColor: 'rgba(0, 168, 132, 0.12)',
  },
  voiceProgressWrap: {
    flex: 1,
    justifyContent: 'center',
  },
  voiceWaveBar: {
    height: 4,
    backgroundColor: 'rgba(0,0,0,0.12)',
    borderRadius: 2,
    overflow: 'hidden',
    marginBottom: 4,
  },
  voiceWaveBarRider: {
    backgroundColor: 'rgba(255,255,255,0.25)',
  },
  voiceWaveFill: {
    height: '100%',
    backgroundColor: colors.green,
    borderRadius: 2,
  },
  voiceWaveFillRider: {
    backgroundColor: colors.white,
  },
  voiceDurationText: {
    fontSize: 11,
    fontWeight: '600',
  },
  voiceDurationTextRider: {
    color: 'rgba(255, 255, 255, 0.8)',
  },
  voiceDurationTextCustomer: {
    color: '#667781',
  },
  imageAttachWrap: {
    borderRadius: 8,
    overflow: 'hidden',
    marginBottom: 4,
    maxWidth: 220,
  },
  attachImage: {
    width: 220,
    height: 150,
    borderRadius: 8,
  },
  imageLoadingBox: {
    width: 220,
    height: 150,
    backgroundColor: '#F0F2F5',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
  },
  fileAttachCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 6,
    paddingHorizontal: 4,
    minWidth: 180,
  },
  fileAttachCardRider: {},
  fileIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(0, 168, 132, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fileIconWrapRider: {
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
  },
  fileMeta: {
    flex: 1,
  },
  attachFileName: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.charcoal,
  },
  attachFileNameRider: {
    color: colors.white,
  },
  attachFileSize: {
    fontSize: 11,
    color: '#667781',
    marginTop: 2,
  },
  attachFileSizeRider: {
    color: 'rgba(255, 255, 255, 0.75)',
  },
});
