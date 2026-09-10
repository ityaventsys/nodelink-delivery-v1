const staticConfig = require('./app.json').expo;

const mapsApiKey = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY;

module.exports = {
  ...staticConfig,
  updates: {
    url: 'https://u.expo.dev/84267a22-c400-4bbf-a561-e8eb6655c65c',
  },
  runtimeVersion: {
    policy: 'appVersion',
  },
  android: {
    ...staticConfig.android,
    ...(mapsApiKey ? { config: { googleMaps: { apiKey: mapsApiKey } } } : {}),
  },
  ios: {
    ...staticConfig.ios,
    ...(mapsApiKey ? { config: { googleMapsApiKey: mapsApiKey } } : {}),
  },
};
