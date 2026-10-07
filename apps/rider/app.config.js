// Maps SDK keys are supplied at build time (local .env, or the EAS environment
// for cloud builds) rather than committed. Android and iOS use different keys:
// each is restricted to its own platform in Google Cloud Console.
const androidMapsApiKey = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY;
const iosMapsApiKey = process.env.EXPO_PUBLIC_GOOGLE_MAPS_IOS_API_KEY;

if (!androidMapsApiKey) {
  console.warn('[app.config] EXPO_PUBLIC_GOOGLE_MAPS_API_KEY is not set: Android maps will render blank.');
}

// `config` is the static app.json config; using it (instead of require-ing app.json
// ourselves) is what lets expo-doctor see that app.json is actually in use.
module.exports = ({ config: staticConfig }) => ({
  ...staticConfig,
  updates: {
    url: 'https://u.expo.dev/84267a22-c400-4bbf-a561-e8eb6655c65c',
  },
  runtimeVersion: {
    policy: 'appVersion',
  },
  android: {
    ...staticConfig.android,
    config: {
      googleMaps: {
        apiKey: androidMapsApiKey,
      },
    },
  },
  ios: {
    ...staticConfig.ios,
    config: {
      googleMapsApiKey: iosMapsApiKey,
    },
  },
});
