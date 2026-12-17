/**
 * Errands design tokens.
 *
 * The product is dark-first: the hero imagery is photographic and the lime
 * accent has to survive on top of it. Every colour below is picked to hold a
 * readable contrast ratio on `background` or `surface`.
 */

export const palette = {
  // Brand
  lime: '#8BE04E',
  limeBright: '#A8F06B',
  limeDeep: '#6BC432',
  limeSoft: 'rgba(139, 224, 78, 0.14)',

  // Neutrals
  black: '#050706',
  background: '#0A0D0B',
  surface: '#141915',
  surfaceRaised: '#1C221D',
  surfaceSunken: '#0F1310',
  border: '#242C26',
  borderStrong: '#333D35',

  // Text
  textPrimary: '#F4F7F3',
  textSecondary: '#A2AEA6',
  textMuted: '#6E7A72',
  textInverse: '#0A0D0B',

  // Status
  success: '#34D399',
  warning: '#F5A524',
  danger: '#FF5C5C',
  info: '#4FA9F5',
  star: '#FFC53D',

  // Overlays
  scrim: 'rgba(5, 7, 6, 0.62)',
  scrimStrong: 'rgba(5, 7, 6, 0.85)',
  glass: 'rgba(20, 25, 21, 0.72)',
} as const;

export const colors = {
  ...palette,
  primary: palette.lime,
  onPrimary: palette.textInverse,
} as const;

/**
 * Light palette used *only* by the map surface and the controls that float on
 * it. Maps are read as documents, not chrome: a light street basemap is what
 * people expect from a map, and dark tiles make road names and labels much
 * harder to pick out in daylight — which is when errands actually happen.
 *
 * The route line is blue rather than brand lime on purpose. Lime on a pale
 * basemap is low-contrast, and blue is the near-universal convention for "this
 * is your way there". Lime stays on the pins and CTAs, where it is the brand.
 */
export const mapTheme = {
  surface: '#FFFFFF',
  surfaceMuted: '#F1F3F4',
  surfaceSunken: '#E8EAED',
  border: '#DADCE0',
  textPrimary: '#202124',
  textSecondary: '#5F6368',
  textMuted: '#80868B',
  route: '#1A73E8',
  routeCasing: '#1257B8',
  userDot: '#1A73E8',
  scrim: 'rgba(32, 33, 36, 0.38)',
  shadow: 'rgba(60, 64, 67, 0.3)',
} as const;

export const spacing = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
  huge: 48,
} as const;

export const radii = {
  xs: 6,
  sm: 10,
  md: 14,
  lg: 18,
  xl: 24,
  pill: 999,
} as const;

export const typography = {
  display: { fontSize: 32, lineHeight: 39, fontWeight: '700', letterSpacing: -0.8 },
  title: { fontSize: 28, lineHeight: 35, fontWeight: '700', letterSpacing: -0.6 },
  heading: { fontSize: 21, lineHeight: 28, fontWeight: '700', letterSpacing: -0.3 },
  subheading: { fontSize: 17, lineHeight: 23, fontWeight: '600' },
  body: { fontSize: 16, lineHeight: 24, fontWeight: '400' },
  bodyStrong: { fontSize: 16, lineHeight: 24, fontWeight: '600' },
  caption: { fontSize: 13, lineHeight: 18, fontWeight: '400' },
  captionStrong: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  micro: { fontSize: 12, lineHeight: 17, fontWeight: '600' },
} as const;

export const shadows = {
  card: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.28,
    shadowRadius: 14,
    elevation: 5,
  },
  floating: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.4,
    shadowRadius: 24,
    elevation: 12,
  },
  glow: {
    shadowColor: palette.lime,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.45,
    shadowRadius: 16,
    elevation: 8,
  },
} as const;

export const layout = {
  screenPadding: spacing.xl,
  tabBarHeight: 68,
  /**
   * Bottom padding so a list's last row clears the navigation bar.
   *
   * The bar is edge-to-edge now rather than floating, so this is its height
   * plus a little breathing room — the safe-area inset is added by the bar
   * itself, and over-padding here left an obvious dead gap.
   */
  tabBarClearance: 100,
  hitSlop: { top: 8, bottom: 8, left: 8, right: 8 },
} as const;

export const durations = {
  fast: 140,
  normal: 240,
  slow: 420,
} as const;

export const theme = {
  colors,
  spacing,
  radii,
  typography,
  shadows,
  layout,
  durations,
} as const;

export type Theme = typeof theme;
