/**
 * The two palettes. Every colour the app draws with lives here, and both
 * palettes carry the exact same keys — that is what lets a screen's styles be
 * rebuilt for either scheme without touching the screen.
 */

export type ThemeColors = {
  // Brand - Purple theme
  lime: string; // Keeping name for compatibility, but using purple
  limeBright: string;
  limeDeep: string;
  limeSoft: string;
  /** Accent for *text*. Differs from `lime`, which is a fill. */
  accent: string;

  // Neutrals - Warm browns
  black: string;
  background: string;
  surface: string;
  surfaceRaised: string;
  surfaceSunken: string;
  border: string;
  borderStrong: string;

  // Text
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  /** Text drawn on top of a purple fill. */
  textInverse: string;

  // Status
  success: string;
  warning: string;
  danger: string;
  info: string;
  star: string;

  // Overlays
  scrim: string;
  scrimStrong: string;
  glass: string;

  // Aliases kept for convenience
  primary: string;
  onPrimary: string;
};

/**
 * Dark — Purple and brown theme with warm neutrals
 */
export const darkColors: ThemeColors = {
  lime: '#9B7EDE', // Purple primary
  limeBright: '#B199F5',
  limeDeep: '#7B5FBE',
  limeSoft: 'rgba(155, 126, 222, 0.14)',
  accent: '#B199F5',

  black: '#0D0A0F',
  background: '#1A1420', // Deep purple-brown
  surface: '#251D2E',
  surfaceRaised: '#2F2638',
  surfaceSunken: '#1F1829',
  border: '#3A2E47',
  borderStrong: '#4A3D57',

  textPrimary: '#F5F3F7',
  textSecondary: '#B8AFBE',
  textMuted: '#8E859B',
  textInverse: '#FFFFFF',

  success: '#6DBE7D',
  warning: '#E8A45F',
  danger: '#E06B6B',
  info: '#7BA8E8',
  star: '#F5C563',

  scrim: 'rgba(13, 10, 15, 0.62)',
  scrimStrong: 'rgba(13, 10, 15, 0.85)',
  glass: 'rgba(37, 29, 46, 0.72)',

  primary: '#9B7EDE',
  onPrimary: '#FFFFFF',
};

/** Light — Purple accent with warm brown-tinted neutrals and clean white surfaces */
export const lightColors: ThemeColors = {
  lime: '#8B6FC7', // Purple primary for light mode
  limeBright: '#A085DB',
  limeDeep: '#6B52A3',
  limeSoft: 'rgba(139, 111, 199, 0.12)',
  accent: '#6B52A3', // Darker purple for text on light backgrounds

  black: '#0D0A0F',
  background: '#FAF8F5', // Warm off-white with brown tint
  surface: '#FFFFFF',
  surfaceRaised: '#F5F2EE', // Slight warm brown tint
  surfaceSunken: '#F0EBE6',
  border: '#E8E0D8', // Warm brown border
  borderStrong: '#D4C8BB',

  textPrimary: '#2A2127', // Deep brown-purple
  textSecondary: '#5C5159', // Medium brown-purple
  textMuted: '#7A6F76',
  textInverse: '#FFFFFF',

  success: '#3D8B4D',
  warning: '#B5762A',
  danger: '#C74842',
  info: '#5577C7',
  star: '#D99B2E',

  scrim: 'rgba(42, 33, 39, 0.45)',
  scrimStrong: 'rgba(42, 33, 39, 0.7)',
  glass: 'rgba(255, 255, 255, 0.86)',

  primary: '#8B6FC7',
  onPrimary: '#FFFFFF',
};

/**
 * Shadows, per scheme.
 *
 * These have to be theme-aware for the same reason the colours do. A shadow
 * tuned for dark mode is nearly opaque black, because it has to register
 * against a near-black surface; drop that onto a white card and it looks like
 * dirt. Light mode wants the opposite — wide, barely-there, offset downward
 * just enough to lift the card off the canvas.
 *
 * `card` is the resting state and `floating` is for anything genuinely above
 * the page (sheets, toasts, map controls).
 */
export type ThemeElevation = {
  card: { boxShadow: string };
  floating: { boxShadow: string };
};
// Two layers each: a tight contact shadow that defines the edge, and a wide,
// faint ambient one that lifts the card off the canvas.
export const lightElevation: ThemeElevation = {
  card: { boxShadow: '0 1px 2px rgba(42, 33, 39, 0.05), 0 6px 18px rgba(42, 33, 39, 0.06)' },
  floating: { boxShadow: '0 2px 6px rgba(42, 33, 39, 0.06), 0 14px 36px rgba(42, 33, 39, 0.16)' },
};
export const darkElevation: ThemeElevation = {
  card: { boxShadow: '0 0 0 rgba(0, 0, 0, 0)' },
  floating: { boxShadow: '0 8px 28px rgba(13, 10, 15, 0.4)' },
};

export const elevations: Record<ColorSchemeName, ThemeElevation> = {
  dark: darkElevation,
  light: lightElevation,
};

export type ColorSchemeName = 'light' | 'dark';

export const palettes: Record<ColorSchemeName, ThemeColors> = {
  dark: darkColors,
  light: lightColors,
};
