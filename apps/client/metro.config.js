// SDK 52+ configures Metro for monorepos automatically — no manual
// watchFolders/resolver overrides needed. See DEVELOPMENT.md → "Metro
// (monorepo)" for what used to be here and why it was removed.
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

module.exports = config;
