const path = require('path');
const { withProjectBuildGradle } = require('expo/config-plugins');

// @notifee/react-native ships its Android AAR (`app.notifee:core`) via a
// local Maven repo bundled inside its own npm package
// (node_modules/@notifee/react-native/android/libs), not a public Maven
// Central artifact. Its own build.gradle *tries* to self-register that repo
// on the root project (`rootProject.allprojects { repositories { maven {...} } }`),
// but that doesn't reliably reach `:app`'s dependency resolution inside an
// Expo prebuild/CNG project — confirmed directly: a plain `npx expo
// run:android` fails with "Could not find any matches for
// app.notifee:core:+ as no versions of app.notifee:core are available"
// without this. Since `android/` is regenerated on every prebuild
// (gitignored — see .gitignore's "local native projects from expo run"),
// a manual one-off edit to the generated build.gradle would silently
// vanish on the next run — this has to be a config plugin.
//
// Resolves the package's real on-disk location via Node (not a hardcoded
// relative path) since this is an npm workspaces monorepo — the package
// is hoisted to the repo root's node_modules, not apps/client's own, and
// hardcoding "../../node_modules/..." would break if hoisting ever
// resolves differently on another machine/npm version.
module.exports = function withNotifeeAndroidMavenRepo(config) {
  return withProjectBuildGradle(config, (config) => {
    if (config.modResults.language !== 'groovy') return config;

    const notifeePkgDir = path.dirname(require.resolve('@notifee/react-native/package.json'));
    const notifeeLibsDir = path.join(notifeePkgDir, 'android', 'libs').replace(/\\/g, '/');

    if (config.modResults.contents.includes(notifeeLibsDir)) {
      return config; // already injected — idempotent across re-runs
    }

    const anchor = 'allprojects {\n  repositories {';
    if (!config.modResults.contents.includes(anchor)) {
      console.warn(
        '[withNotifeeAndroidMavenRepo] Could not find the expected "allprojects { repositories {" ' +
          'block in android/build.gradle — notifee\'s Android build will likely fail. The generated ' +
          'file layout probably changed; update this plugin\'s anchor string to match.'
      );
      return config;
    }

    config.modResults.contents = config.modResults.contents.replace(
      anchor,
      `${anchor}\n    maven { url "${notifeeLibsDir}" }`
    );
    return config;
  });
};
