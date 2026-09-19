import { Marker } from 'react-native-maps';

function pointOf(job, kind) {
  const lat = Number(job[`${kind}_lat`] ?? job[`${kind}_latitude`]);
  const lng = Number(job[`${kind}_lng`] ?? job[`${kind}_longitude`]);
  return Number.isFinite(lat) && Number.isFinite(lng) && (lat || lng)
    ? { latitude: lat, longitude: lng }
    : null;
}

const sameSpot = (a, b) =>
  !!a && !!b && Math.abs(a.latitude - b.latitude) < 0.0002 && Math.abs(a.longitude - b.longitude) < 0.0002;

/**
 * Map pins for the jobs a rider holds OTHER than the selected one (batching,
 * up to 3 — migration 0062), so the whole run is visible at a glance:
 *  - every other job's dropoff, slightly faded so the selected job's pin
 *    stays the focus;
 *  - the pickup of any other job still waiting to be loaded, unless it's the
 *    same spot as the selected job's pickup (a batch loads at one node).
 * Renders Markers only — drop it inside a <MapView>.
 */
export function OtherJobMarkers({ jobs, selectedId }) {
  if (!Array.isArray(jobs) || jobs.length < 2) return null;

  const selected = jobs.find((j) => j.id === selectedId);
  const selectedPickup = selected ? pointOf(selected, 'pickup') : null;

  return jobs.map((job, idx) => {
    if (job.id === selectedId) return null;
    const label = `Job ${idx + 1}`;
    const dropoff = pointOf(job, 'dropoff');
    const pickup = job.status === 'assigned' ? pointOf(job, 'pickup') : null;
    return [
      pickup && !sameSpot(pickup, selectedPickup) ? (
        <Marker
          key={`${job.id}-pickup`}
          coordinate={pickup}
          title={`${label} · Pickup`}
          description={job.pickup_label || 'Collect package here'}
          image={require('../assets/pins/pickup.png')}
          anchor={{ x: 0.5, y: 0.5 }}
          opacity={0.8}
          zIndex={9}
        />
      ) : null,
      dropoff ? (
        <Marker
          key={`${job.id}-dropoff`}
          coordinate={dropoff}
          title={`${label} · Dropoff`}
          description={job.dropoff_label || 'Deliver package here'}
          image={require('../assets/pins/dropoff.png')}
          anchor={{ x: 0.5, y: 0.5 }}
          opacity={0.8}
          zIndex={9}
        />
      ) : null,
    ];
  });
}

export default OtherJobMarkers;
