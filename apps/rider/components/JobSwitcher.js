import { View, Text, Pressable, ScrollView, StyleSheet } from 'react-native';
import * as Haptics from 'expo-haptics';
import { MAX_RIDER_BATCH_JOBS } from '../lib/riderState';

const STAGE = {
  assigned: { label: 'To pick up', dot: '#F59E0B', bg: '#FEF3C7' },
  picked_up: { label: 'Picked up', dot: '#0EA5E9', bg: '#E0F2FE' },
  in_transit: { label: 'In transit', dot: '#10B981', bg: '#DCFCE7' },
};

function jobTitle(job) {
  return (
    job.receiver_name ||
    job.recipient_name ||
    job.dropoff_label ||
    job.dropoff_address ||
    'Delivery'
  );
}

/**
 * Chip row for a rider holding several jobs at once (up to 3, portal
 * migration 0062). Selecting a chip makes that job the one the card below,
 * the map route, chat, calls and actions apply to. Renders nothing for a
 * single job — the single-job card stays exactly as it was.
 */
export function JobSwitcher({ jobs, selectedId, onSelect, style }) {
  if (!Array.isArray(jobs) || jobs.length < 2) return null;

  return (
    <View style={[styles.wrap, style]}>
      <View style={styles.headerRow}>
        <Text style={styles.headerText}>
          {jobs.length} of {MAX_RIDER_BATCH_JOBS} jobs
        </Text>
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipRow}
        keyboardShouldPersistTaps="handled"
      >
        {jobs.map((job, idx) => {
          const stage = STAGE[job.status] || STAGE.assigned;
          const active = job.id === selectedId;
          return (
            <Pressable
              key={job.id}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                onSelect?.(job.id);
              }}
              style={[styles.chip, active && styles.chipActive]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`Job ${idx + 1}, ${stage.label}`}
            >
              <View style={[styles.stageDot, { backgroundColor: stage.dot }]} />
              <View style={styles.chipTextCol}>
                <Text style={[styles.chipTitle, active && styles.chipTitleActive]} numberOfLines={1}>
                  Job {idx + 1} · {stage.label}
                </Text>
                <Text style={styles.chipSub} numberOfLines={1}>
                  {jobTitle(job)}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: 8 },
  headerRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  headerText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#94A3B8',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  chipRow: { gap: 8, paddingRight: 8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minWidth: 132,
    maxWidth: 200,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  chipActive: { borderColor: '#10B981', backgroundColor: '#F0FDF4' },
  stageDot: { width: 8, height: 8, borderRadius: 4 },
  chipTextCol: { flexShrink: 1 },
  chipTitle: { fontSize: 12, fontWeight: '800', color: '#334155' },
  chipTitleActive: { color: '#065F46' },
  chipSub: { fontSize: 11, fontWeight: '600', color: '#94A3B8', marginTop: 1 },
});

export default JobSwitcher;
