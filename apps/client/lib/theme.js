/**
 * Client design system — builds on @nodelink/shared brand tokens.
 * Glass, elevation, typography scale, semantic status colors.
 */
import { colors as brand, spacing, radius as brandRadius } from '@nodelink/shared';

export { spacing };

export const radius = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  full: 999,
};

export const colors = {
  ...brand,
  bg: '#F8FAFC',
  canvas: '#F1F5F9',
  surface: '#FFFFFF',
  elevated: '#FFFFFF',
  card: '#FFFFFF',
  border: '#E2E8F0',
  borderLight: '#F1F5F9',
  borderStrong: '#CBD5E1',
  text: '#0F172A',
  charcoal: '#0F172A',
  muted: '#64748B',
  subtle: '#94A3B8',
  softGreen: '#00875114',
  mintLight: '#F0FDF4',
  mintBorder: '#86EFAC',
  softBlue: '#0066FF14',
  softOrange: '#FF6B0014',
  softDanger: '#FEECEC',
  softGray: '#F1F5F9',
  glass: 'rgba(255, 255, 255, 0.85)',
  glassStrong: 'rgba(255, 255, 255, 0.95)',
  scrim: 'rgba(15, 23, 42, 0.45)',
  online: '#008751',
  warning: '#FF6B00',
  info: '#0066FF',
};

export const typography = {
  display: { fontSize: 32, fontWeight: '700', lineHeight: 38, letterSpacing: -0.4 },
  title: { fontSize: 24, fontWeight: '700', lineHeight: 30, letterSpacing: -0.2 },
  titleSm: { fontSize: 18, fontWeight: '700', lineHeight: 24 },
  subtitle: { fontSize: 16, fontWeight: '600', lineHeight: 22 },
  body: { fontSize: 15, fontWeight: '400', lineHeight: 21 },
  bodyStrong: { fontSize: 15, fontWeight: '600', lineHeight: 21 },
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
    shadowColor: '#0F172A',
    shadowOpacity: 0.05,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  md: {
    shadowColor: '#0F172A',
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  lg: {
    shadowColor: '#0F172A',
    shadowOpacity: 0.12,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
};
