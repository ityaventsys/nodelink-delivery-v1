import { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, Linking, Pressable, ScrollView } from 'react-native';
import { Stack, useRouter, useLocalSearchParams } from 'expo-router';
import * as Location from 'expo-location';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, elevation, typography } from '../../lib/theme';
import Button from '../../components/Button';
import { supabase } from '../../lib/supabaseClient';

function formatDistance(meters) {
  if (meters == null) return null;
  if (meters >= 1000) return `${(meters / 1000).toFixed(1)} km away`;
  return `${Math.round(meters)} m away`;
}

export default function ContactAgentScreen() {
  const router = useRouter();
  const { nodeId: paramNodeId, nodeName: paramNodeName } = useLocalSearchParams();
  const targetingSpecificNode = !!paramNodeId;
  const [loading, setLoading] = useState(true);
  const [node, setNode] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setNode(null);

    if (targetingSpecificNode) {
      setNode({
        node_id: paramNodeId,
        node_name: paramNodeName || 'Your service node',
        city: null,
        contact_phone: null,
        distance_meters: null,
      });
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

      const found = Array.isArray(data) ? data[0] : data;
      if (!found) {
        setError('No active service node found near you yet.');
        return;
      }
      setNode(found);
    } catch {
      setError('Could not get your location. Try again.');
    } finally {
      setLoading(false);
    }
  }, [targetingSpecificNode, paramNodeId, paramNodeName]);

  useEffect(() => {
    load();
  }, [load]);

  const phone = node?.contact_phone?.trim() || null;
  const distance = formatDistance(node?.distance_meters);

  return (
    <View style={styles.safe}>
      <Stack.Screen options={{ title: 'Contact Node Agent' }} />
      <ScrollView contentContainerStyle={styles.scroll}>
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
            <ActivityIndicator size="large" color={colors.green} />
            <Text style={styles.centreText}>Locating your service node…</Text>
          </View>
        ) : error ? (
          <View style={styles.errorCard}>
            <Ionicons name="alert-circle-outline" size={32} color={colors.orange} />
            <Text style={styles.errorText}>{error}</Text>
            <View style={{ width: '100%', marginTop: 8 }}>
              <Button label="Try again" variant="ghost" onPress={load} />
            </View>
          </View>
        ) : node ? (
          <>
            <View style={styles.card}>
              <View style={styles.nodeBadge}>
                <Ionicons name="business" size={16} color={colors.green} />
                <Text style={styles.kicker}>
                  {targetingSpecificNode ? 'SERVICE NODE' : 'NEAREST SERVICE NODE'}
                </Text>
              </View>

              <Text style={styles.nodeName}>{node.node_name}</Text>
              
              <View style={styles.metaRow}>
                {node.city ? (
                  <View style={styles.metaPill}>
                    <Ionicons name="location-outline" size={13} color={colors.muted} />
                    <Text style={styles.nodeMeta}>{node.city}</Text>
                  </View>
                ) : null}
                {distance ? (
                  <View style={styles.metaPill}>
                    <Ionicons name="navigate-outline" size={13} color={colors.muted} />
                    <Text style={styles.nodeMeta}>{distance}</Text>
                  </View>
                ) : null}
              </View>

              <View style={styles.divider} />

              {phone ? (
                <View style={styles.phoneSection}>
                  <Text style={styles.phoneLabel}>Direct Phone</Text>
                  <Text style={styles.phone}>{phone}</Text>
                </View>
              ) : (
                <View style={styles.infoRow}>
                  <Ionicons name="information-circle-outline" size={16} color={colors.muted} />
                  <Text style={styles.noPhone}>
                    No phone number registered yet — chat directly with the node agent below.
                  </Text>
                </View>
              )}
            </View>

            <View style={styles.actions}>
              <View style={styles.action}>
                <Button
                  label="Message Agent"
                  icon="chat"
                  onPress={() =>
                    router.push({
                      pathname: '/(main)/node-chat',
                      params: { nodeId: node.node_id, nodeName: node.node_name },
                    })
                  }
                />
              </View>

              {phone ? (
                <View style={styles.action}>
                  <Button
                    label="Call Agent"
                    icon="phone"
                    variant="secondary"
                    onPress={() => Linking.openURL(`tel:${phone}`)}
                  />
                </View>
              ) : null}
            </View>

            {targetingSpecificNode ? null : (
              <Pressable onPress={load} hitSlop={8} style={styles.refreshLink}>
                <Ionicons name="refresh-outline" size={15} color={colors.blue} />
                <Text style={styles.refreshLinkText}>Refresh nearest location</Text>
              </Pressable>
            )}
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: 20, paddingBottom: 48, gap: 14 },
  header: { marginBottom: 6 },
  title: { color: colors.charcoal, fontSize: 24, fontWeight: '800', letterSpacing: -0.3 },
  sub: { color: colors.muted, fontSize: 14, marginTop: 4, lineHeight: 20 },
  centre: { alignItems: 'center', marginTop: 56, gap: 12 },
  centreText: { color: colors.muted, fontSize: 14 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 20,
    borderWidth: 1,
    borderColor: colors.borderLight,
    ...elevation.sm,
  },
  nodeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    backgroundColor: colors.softGreen,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.full,
    marginBottom: 10,
  },
  kicker: {
    color: colors.green,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  nodeName: { color: colors.charcoal, fontSize: 20, fontWeight: '800' },
  metaRow: { flexDirection: 'row', gap: 8, marginTop: 8 },
  metaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.bg,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.sm,
  },
  nodeMeta: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  divider: { height: 1, backgroundColor: colors.borderLight, marginVertical: 16 },
  phoneSection: { marginTop: 4 },
  phoneLabel: { color: colors.muted, fontSize: 11, fontWeight: '700', letterSpacing: 0.4 },
  phone: { color: colors.charcoal, fontSize: 22, fontWeight: '800', marginTop: 4 },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: colors.bg,
    padding: 10,
    borderRadius: radius.sm,
  },
  noPhone: { color: colors.muted, fontSize: 13, lineHeight: 18, flex: 1 },
  actions: { flexDirection: 'row', gap: 12 },
  action: { flex: 1 },
  refreshLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    alignSelf: 'center',
    marginTop: 10,
  },
  refreshLinkText: { color: colors.blue, fontSize: 13, fontWeight: '700' },
  errorCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 24,
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: colors.borderLight,
    ...elevation.sm,
  },
  errorText: { color: colors.charcoal, fontSize: 14, textAlign: 'center', lineHeight: 20 },
});
