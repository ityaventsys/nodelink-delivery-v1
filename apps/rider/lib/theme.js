/**
 * Rider design system — builds on @nodelink/shared brand tokens.
 * Glass, elevation, type, motion live here (rider-only).
 */
import { colors as brand, spacing, radius } from '@nodelink/shared';

export { spacing, radius };

export const colors = {
  ...brand,
  bg: brand.surface,
  elevated: brand.white,
  glass: 'rgba(255, 255, 255, 0.72)',
  glassStrong: 'rgba(255, 255, 255, 0.88)',
  glassBorder: 'rgba(255, 255, 255, 0.55)',
  glassDark: 'rgba(26, 26, 26, 0.45)',
  scrim: 'rgba(26, 26, 26, 0.4)',
  available: brand.green,
  onJob: brand.orange,
  offline: brand.muted,
  warning: brand.orange,
  focus: brand.blue,
  softGreen: `${brand.green}14`,
  softBlue: `${brand.blue}14`,
  softOrange: `${brand.orange}14`,
  softDanger: '#FEECEC',
  skeleton: '#E8EAED',
  skeletonHighlight: '#F4F5F7',
};

export const typography = {
  display: { fontSize: 32, fontWeight: '700', lineHeight: 38, letterSpacing: -0.4 },
  title: { fontSize: 24, fontWeight: '700', lineHeight: 30, letterSpacing: -0.2 },
  titleSm: { fontSize: 20, fontWeight: '700', lineHeight: 26 },
  subtitle: { fontSize: 17, fontWeight: '600', lineHeight: 24 },
  body: { fontSize: 16, fontWeight: '400', lineHeight: 22 },
  bodyStrong: { fontSize: 16, fontWeight: '600', lineHeight: 22 },
  caption: { fontSize: 13, fontWeight: '500', lineHeight: 18 },
  label: { fontSize: 12, fontWeight: '700', lineHeight: 16, letterSpacing: 0.4, textTransform: 'uppercase' },
  micro: { fontSize: 11, fontWeight: '600', lineHeight: 14 },
};

export const elevation = {
  none: {
    shadowColor: 'transparent',
    shadowOpacity: 0,
    shadowRadius: 0,
    shadowOffset: { width: 0, height: 0 },
    elevation: 0,
  },
  sm: {
    shadowColor: brand.charcoal,
    shadowOpacity: 0.06,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  md: {
    shadowColor: brand.charcoal,
    shadowOpacity: 0.1,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  lg: {
    shadowColor: brand.charcoal,
    shadowOpacity: 0.14,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  glass: {
    shadowColor: brand.charcoal,
    shadowOpacity: 0.12,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
};

export const motion = {
  fast: 160,
  normal: 240,
  slow: 360,
  spring: { damping: 18, stiffness: 220, mass: 0.8 },
};

export const blur = {
  soft: 18,
  medium: 28,
  strong: 40,
};

/** Semantic icon names (Ionicons) — single source for rider UI */
export const icons = {
  home: { outline: 'home-outline', solid: 'home' },
  jobs: { outline: 'briefcase-outline', solid: 'briefcase' },
  account: { outline: 'person-circle-outline', solid: 'person-circle' },
  rider: 'bicycle',
  node: 'business',
  pickup: 'cube-outline',
  dropoff: 'flag-outline',
  navigate: 'navigate-outline',
  call: 'call-outline',
  location: 'location-outline',
  person: 'person-outline',
  available: 'radio-button-on',
  onJob: 'flash',
  offline: 'remove-circle-outline',
  check: 'checkmark',
  chevronDown: 'chevron-down',
  expand: 'expand-outline',
  contract: 'contract-outline',
  locate: 'locate-outline',
  alert: 'alert-circle',
  signOut: 'log-out-outline',
  settings: 'settings-outline',
};
