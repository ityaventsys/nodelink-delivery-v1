import React, { memo, useMemo } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, radius, typography } from '../lib/theme';
import { formatNaira } from '../lib/payments';
import { formatTripLine } from '../lib/orders';
import { openExternalNavigation } from '../lib/navigation';

function formatDistance(m) {
  if (m == null || !Number.isFinite(m)) return null;
  return m < 1000 ? `${Math.round(m)} m away` : `${(m / 1000).toFixed(1)} km away`;
}

function formatWaiting(mins) {
  if (mins >= 60) return `Waiting ${Math.floor(mins / 60)} h ${String(mins % 60).padStart(2, '0')} min`;
  return `Waiting ${mins} min`;
}

/**
 * Jobs waiting at neighbouring nodes (portal 0142), grouped by node. There is
 * no Accept: the server only lets a rider take a job at the node they are
 * checked in at, and checking in there auto-offers the oldest one.
 *
 * @param {{ jobs: Array, onNodeLayout?: (nodeId: string, y: number) => void, highlightNodeId?: string }} props
 */
export const NearbyWaitingJobs = memo(function NearbyWaitingJobs({ jobs, onNodeLayout, highlightNodeId }) {
  const nodes = useMemo(() => {
    const byNode = new Map();
    (jobs || []).forEach((job) => {
      if (!byNode.has(job.node_id)) byNode.set(job.node_id, { ...job, jobs: [] });
      byNode.get(job.node_id).jobs.push(job);
    });
    return [...byNode.values()].sort((a, b) => (a.distance_m ?? Infinity) - (b.distance_m ?? Infinity));
  }, [jobs]);

  if (nodes.length === 0) return null;

  return (
    <View style={styles.section}>
      <Text style={styles.sectionLabel}>Nearby: check in to take</Text>
      <Text style={styles.sectionHint}>
        These jobs are waiting at other nodes. Ride there and check in, and you'll be offered the oldest one.
      </Text>

      {nodes.map((node) => (
        <View
          key={node.node_id}
          onLayout={(e) => onNodeLayout?.(node.node_id, e.nativeEvent.layout.y)}
          style={[styles.nodeCard, highlightNodeId === node.node_id && styles.nodeCardHighlight]}
        >
          <View style={styles.nodeHeader}>
            <View style={styles.nodeTitleWrap}>
              <Text style={styles.nodeName} numberOfLines={1}>{node.node_name}</Text>
              <Text style={styles.nodeMeta}>
                {[formatDistance(node.distance_m), `${node.jobs.length} ${node.jobs.length === 1 ? 'job' : 'jobs'} waiting`]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            </View>
            <Pressable
              onPress={() => openExternalNavigation(node.node_lat, node.node_lng)}
              style={({ pressed }) => [styles.directionsBtn, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={`Directions to ${node.node_name}`}
            >
              <Ionicons name="navigate" size={14} color={colors.white} />
              <Text style={styles.directionsText}>Directions</Text>
            </Pressable>
          </View>

          {node.jobs.map((job) => {
            const trip = formatTripLine(job);
            return (
              <View key={job.order_id} style={styles.jobRow}>
                <View style={styles.jobLeft}>
                  <Text style={styles.jobTitle} numberOfLines={1}>
                    {job.dropoff_area ? `To ${job.dropoff_area}` : 'To outside the service areas'}
                  </Text>
                  <Text style={styles.jobMeta} numberOfLines={2}>
                    {[
                      job.delivery_option.charAt(0) + job.delivery_option.slice(1).toLowerCase().replace('_', '-'),
                      trip,
                      job.payment_method === 'cash' ? 'Cash' : null,
                      job.package_weight_kg != null ? `${job.package_weight_kg} kg` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                  <Text style={styles.waiting}>{formatWaiting(job.waiting_mins)}</Text>
                </View>
                <View style={styles.jobRight}>
                  <Text style={styles.earning}>{formatNaira(job.estimated_rider_earning_kobo)}</Text>
                  {job.price_boost_kobo > 0 ? (
                    <Text style={styles.boost}>+{formatNaira(job.price_boost_kobo)} boost</Text>
                  ) : null}
                </View>
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  section: { marginTop: spacing.lg, gap: spacing.sm },
  sectionLabel: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  sectionHint: { ...typography.caption, color: colors.muted },
  nodeCard: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
  },
  nodeCardHighlight: { borderColor: colors.green, backgroundColor: colors.softGreen },
  nodeHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  nodeTitleWrap: { flex: 1, minWidth: 0 },
  nodeName: { fontSize: 15, fontWeight: '800', color: colors.charcoal },
  nodeMeta: { ...typography.caption, color: colors.muted, marginTop: 2 },
  directionsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.green,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.full,
  },
  directionsText: { color: colors.white, fontSize: 13, fontWeight: '700' },
  pressed: { opacity: 0.8 },
  jobRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    paddingTop: spacing.sm,
    opacity: 0.85,
  },
  jobLeft: { flex: 1, minWidth: 0 },
  jobTitle: { fontSize: 14, fontWeight: '700', color: colors.charcoal },
  jobMeta: { ...typography.caption, color: colors.muted, marginTop: 2 },
  waiting: { fontSize: 12, fontWeight: '700', color: colors.orange, marginTop: 2 },
  jobRight: { alignItems: 'flex-end' },
  earning: { fontSize: 15, fontWeight: '800', color: colors.charcoal },
  boost: { fontSize: 11, fontWeight: '700', color: colors.green, marginTop: 2 },
});
