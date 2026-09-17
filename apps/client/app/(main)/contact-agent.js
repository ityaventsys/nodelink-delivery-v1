import { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, Linking, Pressable, ScrollView } from 'react-native';
import { Stack, useRouter, useLocalSearchParams } from 'expo-router';
import * as Location from 'expo-location';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius } from '../../lib/theme';
import Button from '../../components/Button';
import StatusPill from '../../components/StatusPill';
import DotLoader from '../../components/DotLoader';
import { supabase } from '../../lib/supabaseClient';

function formatDistance(meters) {
  if (meters == null) return null;
  if (meters >= 1000) return `${(meters / 1000).toFixed(1)} km away`;
  return `${Math.round(meters)} m away`;
}

function NodeCard({ node, isTargeted, onMessage, onCall }) {
  const phone = node?.contact_phone?.trim() || null;
  const distance = formatDistance(node?.distance_meters);

  return (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <View style={styles.nodeIconWrap}>
          <Ionicons name="business" size={20} color={colors.green} />
          <View style={styles.onlineDot} />
        </View>

        <View style={styles.nodeTitleCol}>
          <Text style={styles.nodeName} numberOfLines={1}>
            {node.node_name}
          </Text>
          <View style={styles.metaRow}>
            {node.city ? (
              <View style={styles.metaItem}>
                <Ionicons name="location-outline" size={12} color={colors.muted} />
                <Text style={styles.metaText}>{node.city}</Text>
              </View>
            ) : null}
            {distance ? (
              <View style={styles.metaItem}>
                <Ionicons name="navigate-outline" size={12} color={colors.muted} />
                <Text style={styles.metaText}>{distance}</Text>
              </View>
            ) : null}
          </View>
        </View>

        <StatusPill
          label={isTargeted ? 'ASSIGNED' : 'ONLINE'}
          variant="green"
          pulse
          size="sm"
        />
      </View>

      {phone ? (
        <View style={styles.phoneChip}>
          <View style={styles.phoneLeft}>
            <Ionicons name="call-outline" size={13} color={colors.muted} />
            <Text style={styles.phoneLabel}>Direct Phone:</Text>
            <Text style={styles.phoneNumber}>{phone}</Text>
          </View>
        </View>
      ) : (
        <View style={styles.infoRow}>
          <Ionicons name="chatbubbles-outline" size={14} color={colors.muted} />
          <Text style={styles.noPhoneText}>In-app chat available with stationed agent</Text>
        </View>
      )}

      <View style={styles.actionsRow}>
        <Pressable
          style={styles.messageBtn}
          onPress={() => onMessage(node)}
        >
          <Ionicons name="chatbubble-ellipses" size={16} color={colors.white} />
          <Text style={styles.messageBtnText}>Message Agent</Text>
        </Pressable>

        {phone ? (
          <Pressable
            style={styles.callBtn}
            onPress={() => onCall(phone)}
          >
            <Ionicons name="call" size={16} color={colors.green} />
            <Text style={styles.callBtnText}>Call</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

export default function ContactAgentScreen() {
  const router = useRouter();
  const { nodeId: paramNodeId, nodeName: paramNodeName } = useLocalSearchParams();
  const targetingSpecificNode = !!paramNodeId;
  const [loading, setLoading] = useState(true);
  const [nodes, setNodes] = useState([]);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setNodes([]);

    if (targetingSpecificNode) {
      setNodes([
        {
          node_id: paramNodeId,
          node_name: paramNodeName || 'Your service node',
          city: null,
          contact_phone: null,
          distance_meters: null,
        },
      ]);
      setLoading(false);
      return;
    }

    try {
      const { status } = await Location.getForegroundPermissionsAsync();
      if (status !== 'granted') {
        setError('Location permission is needed to find your nearest service node.');
        return;
      }

      const position = await Location.getCurrentPositionAsync({});

      const { data, error: rpcError } = await supabase.rpc('nearby_service_node', {
        p_lat: position.coords.latitude,
        p_lng: position.coords.longitude,
      });

      if (rpcError) {
        setError('Could not reach your service node. Check your connection and try again.');
        return;
      }

      const found = Array.isArray(data) ? data : data ? [data] : [];
      if (found.length === 0) {
        setError('No active service node found near you yet.');
        return;
      }
      setNodes(found);
    } catch {
      setError('Could not get your location. Try again.');
    } finally {
      setLoading(false);
    }
  }, [targetingSpecificNode, paramNodeId, paramNodeName]);

  useEffect(() => {
    load();
  }, [load]);

  const handleMessage = (node) => {
    router.push({
      pathname: '/(main)/node-chat',
      params: {
        nodeId: node.node_id,
        nodeName: node.node_name,
        phone: node.contact_phone || undefined,
      },
    });
  };

  const handleCall = (phone) => {
    Linking.openURL(`tel:${phone}`);
  };

  return (
    <View style={styles.safe}>
      <Stack.Screen options={{ title: 'Contact Node Agent' }} />
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <Text style={styles.title}>Contact Node Agent</Text>
          <Text style={styles.sub}>
            {targetingSpecificNode
              ? 'Reach a dedicated agent stationed at this service node'
              : 'Connect directly with an agent at your nearest service node'}
          </Text>
        </View>

        {loading ? (
          <View style={styles.centre}>
            <DotLoader color={colors.green} size={8} />
            <Text style={styles.centreText}>Locating nearest service nodes…</Text>
          </View>
        ) : error ? (
          <View style={styles.errorCard}>
            <Ionicons name="alert-circle-outline" size={28} color={colors.orange} />
            <Text style={styles.errorText}>{error}</Text>
            <View style={{ width: '100%', marginTop: 8 }}>
              <Button label="Try again" variant="ghost" onPress={load} />
            </View>
          </View>
        ) : nodes.length > 0 ? (
          <View style={styles.cardsContainer}>
            {nodes.map((n, idx) => (
              <NodeCard
                key={n.node_id || idx}
                node={n}
                isTargeted={targetingSpecificNode}
                onMessage={handleMessage}
                onCall={handleCall}
              />
            ))}

            {!targetingSpecificNode && (
              <Pressable onPress={load} hitSlop={8} style={styles.refreshLink}>
                <Ionicons name="refresh-outline" size={15} color={colors.blue} />
                <Text style={styles.refreshLinkText}>Refresh nearest locations</Text>
              </Pressable>
            )}
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: 18, paddingBottom: 48, gap: 14 },
  header: { marginBottom: 4 },
  title: { color: colors.charcoal, fontSize: 24, fontWeight: '800', letterSpacing: -0.4 },
  sub: { color: colors.muted, fontSize: 13, marginTop: 4, lineHeight: 18 },
  centre: { alignItems: 'center', marginTop: 56, gap: 12 },
  centreText: { color: colors.muted, fontSize: 13, fontWeight: '500' },
  cardsContainer: { gap: 12 },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(15, 23, 42, 0.08)',
    shadowColor: '#0F172A',
    shadowOpacity: 0.04,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
    gap: 12,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  nodeIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  onlineDot: {
    position: 'absolute',
    top: -2,
    right: -2,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#16A34A',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  nodeTitleCol: {
    flex: 1,
    gap: 3,
  },
  nodeName: {
    color: colors.charcoal,
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  metaText: {
    color: colors.muted,
    fontSize: 11.5,
    fontWeight: '600',
  },
  phoneChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    borderRadius: radius.md,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  phoneLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  phoneLabel: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: '600',
  },
  phoneNumber: {
    color: colors.charcoal,
    fontSize: 13,
    fontWeight: '700',
  },
  quickCallPill: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.full,
  },
  quickCallText: {
    color: '#16A34A',
    fontSize: 11,
    fontWeight: '700',
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F8FAFC',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: radius.md,
  },
  noPhoneText: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: '500',
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  messageBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.green,
    paddingVertical: 11,
    borderRadius: radius.md,
    shadowColor: colors.green,
    shadowOpacity: 0.18,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  messageBtnText: {
    color: colors.white,
    fontSize: 13,
    fontWeight: '700',
  },
  callBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#F0FDF4',
    borderWidth: 1.5,
    borderColor: '#86EFAC',
    paddingVertical: 11,
    paddingHorizontal: 18,
    borderRadius: radius.md,
  },
  callBtnText: {
    color: '#16A34A',
    fontSize: 13,
    fontWeight: '700',
  },
  refreshLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    alignSelf: 'center',
    marginTop: 8,
  },
  refreshLinkText: { color: colors.blue, fontSize: 13, fontWeight: '700' },
  errorCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 20,
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: '#0F172A',
    shadowOpacity: 0.04,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  errorText: { color: colors.charcoal, fontSize: 13, textAlign: 'center', lineHeight: 18 },
});
