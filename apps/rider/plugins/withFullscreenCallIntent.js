const { withAndroidManifest } = require('@expo/config-plugins');

/**
 * Config plugin to enable full-screen call intent and lock-screen wake on MainActivity.
 * This allows incoming VoIP calls to wake the screen and display over lock screen / other apps.
 */
module.exports = function withFullscreenCallIntent(config) {
  return withAndroidManifest(config, (config) => {
    const androidManifest = config.modResults;
    const application = androidManifest.manifest.application;
    
    if (application && Array.isArray(application) && application[0]?.activity) {
      // Configure MainActivity to display over lock screen and wake screen
      const mainActivity = application[0].activity.find(
        (act) => act.$?.['android:name'] === '.MainActivity'
      );
      
      if (mainActivity) {
        mainActivity.$['android:showWhenLocked'] = 'true';
        mainActivity.$['android:turnScreenOn'] = 'true';
        mainActivity.$['android:showForAllUsers'] = 'true';
      }
    }
    
    return config;
  });
};
