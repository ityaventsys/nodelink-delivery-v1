import { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, Linking, Pressable } from 'react-native';
import { Stack, useRouter, useLocalSearchParams } from 'expo-router';
import * as Location from 'expo-location';
import { colors, radius } from '@nodelink/shared';
import Button from '../../components/Button';
import { supabase } from '../../lib/supabaseClient';

// "Contact node agent" — two modes:
// - No params: nearest node to the customer's current GPS, via
//   nearby_service_node() (portal RPC, migration 0026 added `city` +
//   `contact_phone` to the existing return — same RPC pickup.js already
//   uses). The Home-screen entry point uses this.
// - nodeId/nodeName params: a *specific*, already-known node — e.g. the
//   pickup node an order is actually at, when it's over the 25kg
//   auto-pricing cap (cargo.js, confirm-price.js). Skips GPS entirely: the
//   whole point is reaching that node's agent, not whichever one happens to
//   be nearest to the customer right now, which could easily be a different
//   one. contact_phone isn't fetchable by node id yet — no by-id RPC returns
//   it (get_service_node_geofence doesn't; this was flagged as a follow-up
//   when nearby_service_node got it, see
//   supabase/PORTAL_REQUEST_node_agent_contact.md §1 "Not extended", now
//   actually needed) — so this mode renders with contact_phone always null
//   (falls into the existing "no contact number on file" state, Call hidden)
//   until the portal adds it. Message still works fully today: it only
//   needs nodeId/nodeName, both already known here.
//
// There is no per-person agent field in the schema either way, so the UI
// labels it generically ("your service node" / the node's own name).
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
      // Requested once up front on Home (lib/permissions.js) — just check
      // the current status here, never re-prompt mid-flow.
      const { status } = await Location.getForegroundPermissionsAsync();
      if (status !== 'granted') {
        setError('Location permission is needed to find your nearest service node.');
        return;
      }

      const position = await Location.getCurrentPositionAsync({});

      // PostgREST returns an array for a `returns table(...)` function, even a
      // single-row one — unwrap defensively, same caution as pickup.js.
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
      <Stack.Screen options={{ title: 'Contact node agent' }} />
      <Text style={styles.title}>Contact node agent</Text>
      <Text style={styles.sub}>
        {targetingSpecificNode
          ? 'Reach an agent at this service node'
          : 'Reach an agent at your nearest service node'}
      </Text>

      {loading ? (
        <View style={styles.centre}>
          <ActivityIndicator color={colors.green} />
          <Text style={styles.centreText}>Finding your service node…</Text>
        </View>
      ) : error ? (
        <View style={styles.card}>
          <Text style={styles.errorText}>{error}</Text>
          <View style={{ height: 12 }} />
          <Button label="Try again" variant="ghost" onPress={load} />
        </View>
      ) : node ? (
        <>
          <View style={styles.card}>
            <Text style={styles.kicker}>
              {targetingSpecificNode ? 'SERVICE NODE' : 'YOUR SERVICE NODE'}
            </Text>
            <Text style={styles.nodeName}>{node.node_name}</Text>
            {node.city ? <Text style={styles.nodeMeta}>{node.city}</Text> : null}
            {distance ? <Text style={styles.nodeMeta}>{distance}</Text> : null}

            <View style={styles.divider} />

            {phone ? (
              <>
                <Text style={styles.phoneLabel}>Node agent</Text>
                <Text style={styles.phone}>{phone}</Text>
              </>
            ) : (
              <Text style={styles.noPhone}>
                No contact number on file for this node yet — send a message instead.
              </Text>
            )}
          </View>

          <View style={styles.actions}>
            <View style={styles.action}>
              <Button
                label="Message"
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
                  label="Call"
                  icon="phone"
                  variant="ghost"
                  onPress={() => Linking.openURL(`tel:${phone}`)}
                />
              </View>
            ) : null}
          </View>

          {targetingSpecificNode ? null : (
            <Pressable onPress={load} hitSlop={8} style={styles.refreshLink}>
              <Text style={styles.refreshLinkText}>Not your node? Refresh location</Text>
            </Pressable>
          )}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas, padding: 24 },
  title: { color: colors.charcoal, fontSize: 24, fontWeight: '700', marginTop: 12 },
  sub: { color: colors.muted, fontSize: 15, marginTop: 8, marginBottom: 24 },
  centre: { alignItems: 'center', marginTop: 48, gap: 12 },
  centreText: { color: colors.muted, fontSize: 14 },
  card: {
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: 20,
    marginBottom: 16,
  },
  kicker: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
  },
  nodeName: { color: colors.charcoal, fontSize: 20, fontWeight: '700', marginTop: 6 },
  nodeMeta: { color: colors.muted, fontSize: 14, marginTop: 4 },
  divider: { height: 1, backgroundColor: colors.border, marginVertical: 16 },
  actions: { flexDirection: 'row', gap: 12 },
  action: { flex: 1 },
  phoneLabel: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  phone: { color: colors.charcoal, fontSize: 22, fontWeight: '700', marginTop: 4 },
  noPhone: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  errorText: { color: colors.orange, fontSize: 14, lineHeight: 20 },
  refreshLink: { alignSelf: 'center', marginTop: 20 },
  refreshLinkText: { color: colors.blue, fontSize: 13, fontWeight: '600' },
});
