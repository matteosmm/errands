import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useColorScheme } from 'react-native';

import {
  elevations,
  palettes,
  type ColorSchemeName,
  type ThemeColors,
  type ThemeElevation,
} from './palettes';

export type ThemeMode = 'system' | 'light' | 'dark';

const STORAGE_KEY = 'errands.theme.mode';

type ThemeContextValue = {
  /** What the user chose. */
  mode: ThemeMode;
  /** What that resolves to right now. */
  scheme: ColorSchemeName;
  colors: ThemeColors;
  /** Shadows for the active scheme. See the note in palettes.ts. */
  elevation: ThemeElevation;
  isDark: boolean;
  setMode: (mode: ThemeMode) => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

/**
 * Runtime theming.
 *
 * React Native snapshots styles when a module is first evaluated, so a colour
 * read at import time can never change. Screens therefore build their styles
 * through `useThemedStyles`, which re-runs the factory whenever the palette
 * changes — that is the whole mechanism behind light mode here.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const systemScheme = useColorScheme();
  // Light is the app's default look; dark is the alternative.
  const [mode, setModeState] = useState<ThemeMode>('light');

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(STORAGE_KEY)
      .then((stored) => {
        if (!active) return;
        if (stored === 'light' || stored === 'dark' || stored === 'system') {
          setModeState(stored);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    void AsyncStorage.setItem(STORAGE_KEY, next).catch(() => undefined);
  }, []);

  const value = useMemo<ThemeContextValue>(() => {
    // `useColorScheme` reports null before the OS answers, so an unknown answer
    // resolves to light — the default look — rather than flashing dark first.
    const scheme: ColorSchemeName =
      mode === 'system' ? (systemScheme === 'dark' ? 'dark' : 'light') : mode;

    return {
      mode,
      scheme,
      colors: palettes[scheme],
      elevation: elevations[scheme],
      isDark: scheme === 'dark',
      setMode,
    };
  }, [mode, systemScheme, setMode]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used inside <ThemeProvider>');
  }
  return context;
}

/**
 * Builds a stylesheet for the active palette.
 *
 * Pass a module-level factory so the reference is stable and the memo only
 * recomputes when the palette actually changes:
 *
 *     const createStyles = (colors: ThemeColors) => StyleSheet.create({ ... });
 *     // inside the component
 *     const styles = useThemedStyles(createStyles);
 */
export function useThemedStyles<T>(factory: (colors: ThemeColors) => T): T {
  const { colors } = useTheme();
  return useMemo(() => factory(colors), [factory, colors]);
}

export {
  elevations,
  palettes,
  type ColorSchemeName,
  type ThemeColors,
  type ThemeElevation,
} from './palettes';
