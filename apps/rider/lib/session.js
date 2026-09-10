import * as SecureStore from 'expo-secure-store';

const SESSION_KEY = 'nodelink_rider_session_v1';

export const session = {
  async get() {
    try {
      const raw = await SecureStore.getItemAsync(SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },
  async set(data) {
    await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(data));
  },
  async clear() {
    await SecureStore.deleteItemAsync(SESSION_KEY);
  },
};
