import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';

export interface UpiTheme {
  colors: {
    background: string;
    surface: string;
    text: string;
    textMuted: string;
    primary: string;
    onPrimary: string;
    border: string;
    danger: string;
    success: string;
    warning: string;
  };
  radius: { sm: number; md: number; lg: number };
  fontSizes: { small: number; body: number; title: number; amount: number };
}

export type UpiThemeOverride = {
  colors?: Partial<UpiTheme['colors']>;
  radius?: Partial<UpiTheme['radius']>;
  fontSizes?: Partial<UpiTheme['fontSizes']>;
};

export const lightTheme: UpiTheme = {
  colors: {
    background: '#ffffff',
    surface: '#f5f6f8',
    text: '#111827',
    textMuted: '#4b5563',
    primary: '#4f46e5',
    onPrimary: '#ffffff',
    border: '#d1d5db',
    danger: '#b91c1c',
    success: '#15803d',
    warning: '#b45309',
  },
  radius: { sm: 6, md: 10, lg: 16 },
  fontSizes: { small: 13, body: 16, title: 20, amount: 40 },
};

export const darkTheme: UpiTheme = {
  colors: {
    background: '#0b0f19',
    surface: '#161b27',
    text: '#f3f4f6',
    textMuted: '#9ca3af',
    primary: '#818cf8',
    onPrimary: '#0b0f19',
    border: '#374151',
    danger: '#f87171',
    success: '#4ade80',
    warning: '#fbbf24',
  },
  radius: { sm: 6, md: 10, lg: 16 },
  fontSizes: { small: 13, body: 16, title: 20, amount: 40 },
};

export function mergeTheme(base: UpiTheme, override?: UpiThemeOverride): UpiTheme {
  if (!override) return base;
  return {
    colors: { ...base.colors, ...override.colors },
    radius: { ...base.radius, ...override.radius },
    fontSizes: { ...base.fontSizes, ...override.fontSizes },
  };
}

const ThemeContext = createContext<UpiTheme | null>(null);

/** Picks the light or dark default from the device setting, then applies `override`. */
export function useResolvedTheme(override?: UpiThemeOverride): UpiTheme {
  const scheme = useColorScheme();
  const base = scheme === 'dark' ? darkTheme : lightTheme;
  return useMemo(() => mergeTheme(base, override), [base, override]);
}

export function UpiThemeProvider({
  theme,
  children,
}: {
  theme?: UpiThemeOverride;
  children: ReactNode;
}) {
  const resolved = useResolvedTheme(theme);
  return <ThemeContext.Provider value={resolved}>{children}</ThemeContext.Provider>;
}

/** Theme from the nearest `UpiThemeProvider`, or the device-scheme default without one. */
export function useUpiTheme(): UpiTheme {
  const fromContext = useContext(ThemeContext);
  const fallback = useResolvedTheme();
  return fromContext ?? fallback;
}
