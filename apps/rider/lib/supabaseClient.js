import { createClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';

const CHUNK_SIZE = 1800;

const ExpoSecureStoreAdapter = {
  getItem: async (key) => {
    try {
      const countStr = await SecureStore.getItemAsync(`${key}_chunk_count`);
      if (countStr) {
        const count = parseInt(countStr, 10);
        let joined = '';
        for (let i = 0; i < count; i++) {
          const piece = await SecureStore.getItemAsync(`${key}_chunk_${i}`);
          if (piece) joined += piece;
        }
        return joined || null;
      }
      return await SecureStore.getItemAsync(key);
    } catch (err) {
      console.warn('[SecureStore] getItem error:', err?.message);
      return null;
    }
  },
  setItem: async (key, value) => {
    try {
      if (!value) {
        await SecureStore.deleteItemAsync(key).catch(() => {});
        return;
      }
      if (value.length <= CHUNK_SIZE) {
        await SecureStore.setItemAsync(key, value);
        // Clear any old chunks
        const oldCount = await SecureStore.getItemAsync(`${key}_chunk_count`);
        if (oldCount) {
          const count = parseInt(oldCount, 10);
          for (let i = 0; i < count; i++) {
            await SecureStore.deleteItemAsync(`${key}_chunk_${i}`).catch(() => {});
          }
          await SecureStore.deleteItemAsync(`${key}_chunk_count`).catch(() => {});
        }
      } else {
        const totalChunks = Math.ceil(value.length / CHUNK_SIZE);
        await SecureStore.setItemAsync(`${key}_chunk_count`, String(totalChunks));
        for (let i = 0; i < totalChunks; i++) {
          const chunk = value.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
          await SecureStore.setItemAsync(`${key}_chunk_${i}`, chunk);
        }
        await SecureStore.deleteItemAsync(key).catch(() => {});
      }
    } catch (err) {
      console.warn('[SecureStore] setItem error:', err?.message);
    }
  },
  removeItem: async (key) => {
    try {
      const countStr = await SecureStore.getItemAsync(`${key}_chunk_count`);
      if (countStr) {
        const count = parseInt(countStr, 10);
        for (let i = 0; i < count; i++) {
          await SecureStore.deleteItemAsync(`${key}_chunk_${i}`).catch(() => {});
        }
        await SecureStore.deleteItemAsync(`${key}_chunk_count`).catch(() => {});
      }
      await SecureStore.deleteItemAsync(key).catch(() => {});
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
