import * as SecureStore from 'expo-secure-store';

const KEY = 'nodelink_rider_presence_v1';

export const presenceStore = {
  async get() {
    try {
      const raw = await SecureStore.getItemAsync(KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },
  async set(node) {
    if (!node) return;
    await SecureStore.setItemAsync(KEY, JSON.stringify(node));
  },
  async clear() {
    await SecureStore.deleteItemAsync(KEY);
  },
};
