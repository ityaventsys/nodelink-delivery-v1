import * as SecureStore from 'expo-secure-store';
import { disableOverlay } from './overlayBubble';
import { unregisterDeviceToken } from './deviceToken';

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
    // Every sign-out path ends here. Callers that also end the Supabase
    // session unregister the token themselves first (it needs the session);
    // this covers the paths that don't, and is a no-op otherwise.
    await unregisterDeviceToken();
    // The floating icon is opt-in per sign-in.
    await disableOverlay();
    await SecureStore.deleteItemAsync(SESSION_KEY);
  },
};
