const fs = require('fs');
const path = require('path');
const { withDangerousMod } = require('expo/config-plugins');

// The "Your rider has arrived" push (order-notify, portal 0087) names the
// Android channel `rider_arrived` and the sound `rider_arrived`. On Android 8+
// the channel's sound has to be a raw resource, so the chime must live at
// res/raw/rider_arrived.wav. `android/` is regenerated on every prebuild
// (see withNotifeeAndroidMavenRepo.js), so this copies it in as a config
// plugin rather than a one-off edit. lib/riderArrived.js creates the channel.
module.exports = function withRiderArrivedSound(config) {
  return withDangerousMod(config, [
    'android',
    async (config) => {
      const src = path.join(config.modRequest.projectRoot, 'assets', 'sounds', 'rider_arrived.wav');
      const rawDir = path.join(config.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'raw');
      fs.mkdirSync(rawDir, { recursive: true });
      fs.copyFileSync(src, path.join(rawDir, 'rider_arrived.wav'));
      return config;
    },
  ]);
};
