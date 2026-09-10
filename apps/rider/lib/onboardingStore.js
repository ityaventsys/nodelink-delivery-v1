import * as SecureStore from 'expo-secure-store';

const KEY = 'nodelink_rider_onboarding_v2';

const defaultState = () => ({
  accountId: null,
  currentStep: 'phone_pending',
  phone: null,
  firstName: null,
});

export const onboardingStore = {
  async get() {
    try {
      const raw = await SecureStore.getItemAsync(KEY);
      return raw ? { ...defaultState(), ...JSON.parse(raw) } : defaultState();
    } catch {
      return defaultState();
    }
  },

  async set(partial) {
    const cur = await this.get();
    const next = { ...cur, ...partial };
    await SecureStore.setItemAsync(KEY, JSON.stringify(next));
    return next;
  },

  async clear() {
    await SecureStore.deleteItemAsync(KEY);
  },

  async setAccount(account) {
    return this.set({
      accountId: account.id,
      currentStep: account.current_step || 'phone_pending',
      phone: account.whatsapp_phone,
      firstName: account.first_name,
    });
  },

  async advanceStep(step) {
    return this.set({ currentStep: step });
  },
};
