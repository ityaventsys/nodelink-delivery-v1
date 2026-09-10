import { createClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import { AppState } from 'react-native';

const ExpoSecureStoreAdapter = {
  getItem: (key) => SecureStore.getItemAsync(key),
  setItem: (key, value) => SecureStore.setItemAsync(key, value),
  removeItem: (key) => SecureStore.deleteItemAsync(key),
};

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

export const supabase = createClient(url, anonKey, {
  auth: {
    storage: ExpoSecureStoreAdapter,
    storageKey: 'nodelink-client-auth',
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
