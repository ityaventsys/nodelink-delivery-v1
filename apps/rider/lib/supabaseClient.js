import { createClient } from '@supabase/supabase-js';
import * as chunkedStore from './secureChunkedStore';

// The auth session (JWTs + user) is well over SecureStore's 2048-byte limit,
// so it goes through the chunked store.
const ExpoSecureStoreAdapter = {
  getItem: async (key) => {
    try {
      return await chunkedStore.getItem(key);
    } catch (err) {
      console.warn('[SecureStore] getItem error:', err?.message);
      return null;
    }
  },
  setItem: async (key, value) => {
    try {
      await chunkedStore.setItem(key, value);
    } catch (err) {
      console.warn('[SecureStore] setItem error:', err?.message);
    }
  },
  removeItem: async (key) => {
    try {
      await chunkedStore.removeItem(key);
    } catch (err) {
      console.warn('[SecureStore] removeItem error:', err?.message);
    }
  },
};

import { AppState } from 'react-native';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://kkwixixyzoywomnlbijm.supabase.co';
const anonKey =
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imtrd2l4aXh5em95d29tbmxiaWptIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODc3NTAwNjUsImV4cCI6MjEwMzMyNjA2NX0.wSdUVZgwWVN_2USvFdiuZSrlZveujeXG1QzfCaYt6Cg';

export const supabase = createClient(url, anonKey, {
  auth: {
    storage: ExpoSecureStoreAdapter,
    storageKey: 'nodelink-rider-auth',
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

// Keep Realtime socket authenticated with session JWT so postgres_changes RLS works
supabase.auth.getSession().then(({ data: { session } }) => {
  if (session?.access_token) {
    try {
      supabase.realtime.setAuth(session.access_token);
    } catch (_) {}
  }
});

supabase.auth.onAuthStateChange((_event, session) => {
  if (session?.access_token) {
    try {
      supabase.realtime.setAuth(session.access_token);
    } catch (_) {}
  }
});

AppState.addEventListener('change', (state) => {
  if (state === 'active') {
    supabase.auth.startAutoRefresh();
  } else {
    supabase.auth.stopAutoRefresh();
  }
});
