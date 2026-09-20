import { useEffect, useState } from 'react';
import * as SecureStore from 'expo-secure-store';

// Rider's choice for when the SOS button is on screen. Stored on the device.
//  - auto   : only while carrying a parcel (picked up / in transit). Default.
//  - always : on every signed-in screen.
//  - hidden : never, except while an alert is live (so "I'm safe" stays reachable).
export const SOS_VISIBILITY_MODES = ['auto', 'always', 'hidden'];

const KEY = 'nodelink_rider_sos_visibility_v1';
let mode = 'auto';
const listeners = new Set();
let loaded = null;

function load() {
  if (!loaded) {
    loaded = SecureStore.getItemAsync(KEY)
      .then((raw) => {
        if (SOS_VISIBILITY_MODES.includes(raw) && raw !== mode) {
          mode = raw;
          listeners.forEach((fn) => fn(mode));
        }
      })
      .catch(() => {});
  }
  return loaded;
}

export async function setSosVisibility(next) {
  if (!SOS_VISIBILITY_MODES.includes(next)) return;
  mode = next;
  listeners.forEach((fn) => fn(mode));
  try {
    await SecureStore.setItemAsync(KEY, next);
  } catch (_) {
    // Keep the in-memory choice for this session even if the write fails.
  }
}

export function useSosVisibility() {
  const [value, setValue] = useState(mode);
  useEffect(() => {
    setValue(mode);
    listeners.add(setValue);
    load();
    return () => listeners.delete(setValue);
  }, []);
  return value;
}
