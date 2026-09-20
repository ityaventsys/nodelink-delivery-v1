// Custom entry point (package.json's "main"), replacing the default
// "expo-router/entry". The SOS location task must be defined at the true top
// level so it exists when the OS wakes the app headless for a background fix
// (app swiped away, screen off) — before any component has mounted.
import './lib/sos/locationTask';
import './lib/sos/manager';
import 'expo-router/entry';
