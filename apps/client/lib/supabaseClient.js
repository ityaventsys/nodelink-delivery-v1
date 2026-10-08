import { createClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import { AppState } from 'react-native';

const ExpoSecureStoreAdapter = {
  getItem: (key) => SecureStore.getItemAsync(key),
  setItem: (key, value) => SecureStore.setItemAsync(key, value),
  removeItem: (key) => SecureStore.deleteItemAsync(key),
};

const url =
  process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://kkwixixyzoywomnlbijm.supabase.co';
const anonKey =
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imtrd2l4aXh5em95d29tbmxiaWptIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODc3NTAwNjUsImV4cCI6MjEwMzMyNjA2NX0.wSdUVZgwWVN_2USvFdiuZSrlZveujeXG1QzfCaYt6Cg';

export const AUTH_STORAGE_KEY = 'nodelink-client-auth';

export const supabase = createClient(url, anonKey, {
  auth: {
    storage: ExpoSecureStoreAdapter,
    storageKey: AUTH_STORAGE_KEY,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

// Supabase's own auto-refresh timer only ticks while JS is running — on RN
// it drifts/stalls whenever the app is backgrounded, so a session can come
// back from the background already expired with no refresh in flight. This
// is Supabase's documented RN pattern: pause the timer while backgrounded,
// kick it immediately on foreground. Without this, a user reopening the app
// after the access token's ~1hr lifetime can get bounced back to OTP even
// though the refresh token (weeks-long) was still perfectly valid.
AppState.addEventListener('change', (state) => {
  if (state === 'active') {
    supabase.auth.startAutoRefresh();
  } else {
    supabase.auth.stopAutoRefresh();
  }
});

/**
 * True while a login is still saved on this device. supabase-js deletes the
 * saved session itself once the server rejects its refresh token, so this
 * stays true only for a login that is still usable or not yet checked.
 */
export async function hasSavedSession() {
  try {
    return Boolean(await SecureStore.getItemAsync(AUTH_STORAGE_KEY));
  } catch {
    return false;
  }
}
