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

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

export const supabase = createClient(url, anonKey, {
  auth: {
    storage: ExpoSecureStoreAdapter,
    storageKey: 'nodelink-rider-auth',
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});
