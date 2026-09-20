import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSegments } from 'expo-router';
import { SosButton } from './SosButton';
import { initSos, useSosState } from '../lib/sos/manager';
import { useSosVisibility } from '../lib/sos/visibility';
import { getState, subscribe } from '../lib/riderState';

// A rider is "in transit" while holding a parcel: picked up, or on the way to the drop-off.
const TRANSIT_STATUSES = new Set(['picked_up', 'in_transit']);

function useInTransit() {
  const [inTransit, setInTransit] = useState(() => getState().activeJobs.some((j) => TRANSIT_STATUSES.has(j.status)));
  useEffect(
    () => subscribe((st) => setInTransit(st.activeJobs.some((j) => TRANSIT_STATUSES.has(j.status)))),
    []
  );
  return inTransit;
}

// Screens a signed-in rider can be on. Auth / onboarding / splash never show the control.
const SIGNED_IN_ROOTS = new Set([
  '(main)',
  'active-job',
  'trips',
  'support',
  'ticket-detail',
  'order-chat',
]);

/** Mounts the SOS control once, above every signed-in screen. */
export function SosOverlay() {
  const segments = useSegments();
  const signedIn = SIGNED_IN_ROOTS.has(segments[0]);
  const mode = useSosVisibility();
  const inTransit = useInTransit();
  const sos = useSosState();

  // Restore/resume an incident on any signed-in screen, even when the button itself is hidden.
  useEffect(() => {
    if (signedIn) initSos().catch((err) => console.warn('[SOS] init failed:', err?.message || err));
  }, [signedIn]);

  // A live alert always keeps the button reachable so the rider can still tell the team they are safe.
  const incidentLive = sos.active || sos.sending;
  const visible = signedIn && (incidentLive || mode === 'always' || (mode === 'auto' && inTransit));

  if (!visible) return null;
  return (
    <View pointerEvents="box-none" style={styles.host}>
      <SosButton />
    </View>
  );
}

// Full-screen, touch-transparent host: the button positions itself inside it (draggable).
const styles = StyleSheet.create({
  host: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 50,
  },
});
