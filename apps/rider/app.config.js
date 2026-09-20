const mapsApiKey = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY;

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
        apiKey: mapsApiKey || staticConfig.android?.config?.googleMaps?.apiKey || 'AIzaSyDWx3XwrvEF6dGIOhW8ksTrWwxKlm46EIw',
      },
    },
  },
  ios: {
    ...staticConfig.ios,
    config: {
      googleMapsApiKey: mapsApiKey || 'AIzaSyDWx3XwrvEF6dGIOhW8ksTrWwxKlm46EIw',
    },
  },
});
