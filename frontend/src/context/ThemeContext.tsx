import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

export type ThemeMode = 'dark' | 'light';

export interface ChartTokens {
  canvas: string;
  surface: string;
  elevated: string;
  subtle: string;
  grid: string;
  axis: string;
  tick: string;
  tooltipBg: string;
  tooltipBorder: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  crimson: string;
  crimsonHover: string;
  crimsonSoft: string;
  gold: string;
  silver: string;
  opponent: string;
  win: string;
  warn: string;
  danger: string;
  info: string;
  palette: string[];
}

const DARK_CHART_TOKENS: ChartTokens = {
  canvas: '#08090C',
  surface: '#101319',
  elevated: '#151921',
  subtle: '#1C212B',
  grid: '#1A202B',
  axis: '#2D3545',
  tick: '#8E98A8',
  tooltipBg: '#0F1218',
  tooltipBorder: '#323A4B',
  textPrimary: '#F1F5F9',
  textSecondary: '#98A2B3',
  textMuted: '#6C7689',
  crimson: '#D91E2A',
  crimsonHover: '#F02E3B',
  crimsonSoft: 'rgba(217, 30, 42, 0.14)',
  gold: '#E9C349',
  silver: '#CBD5E1',
  opponent: '#64748B',
  win: '#10B981',
  warn: '#F59E0B',
  danger: '#EF4444',
  info: '#38BDF8',
  palette: ['#D91E2A', '#38BDF8', '#10B981', '#E9C349', '#CBD5E1', '#F97316', '#14B8A6', '#8E98A8'],
};

const LIGHT_CHART_TOKENS: ChartTokens = {
  canvas: '#F6F7F9',
  surface: '#FFFFFF',
  elevated: '#F1F3F7',
  subtle: '#E9ECF2',
  grid: '#E4E9F1',
  axis: '#C8D0DE',
  tick: '#475569',
  tooltipBg: '#FFFFFF',
  tooltipBorder: '#C8D0DE',
  textPrimary: '#0F1218',
  textSecondary: '#475266',
  textMuted: '#64748B',
  crimson: '#B10019',
  crimsonHover: '#8F0014',
  crimsonSoft: 'rgba(177, 0, 25, 0.08)',
  gold: '#8C6A00',
  silver: '#475569',
  opponent: '#64748B',
  win: '#059669',
  warn: '#D97706',
  danger: '#DC2626',
  info: '#0284C7',
  palette: ['#B10019', '#0284C7', '#059669', '#A17700', '#475569', '#EA580C', '#0D9488', '#64748B'],
};

const THEME_STORAGE_KEY = 'kingsiq.theme';

interface ThemeContextValue {
  theme: ThemeMode;
  isDark: boolean;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  chartTokens: ChartTokens;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function readInitialTheme(): ThemeMode {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === 'light' || stored === 'dark') return stored;
  } catch {
    // ignore storage failures
  }
  return 'dark';
}

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<ThemeMode>(readInitialTheme);

  const applyTheme = useCallback((next: ThemeMode) => {
    const root = document.documentElement;
    root.setAttribute('data-theme', next);
    root.classList.toggle('dark', next === 'dark');
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // ignore storage failures
    }
  }, []);

  useEffect(() => {
    applyTheme(theme);
  }, [theme, applyTheme]);

  const setTheme = useCallback((next: ThemeMode) => {
    setThemeState(next);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      isDark: theme === 'dark',
      setTheme,
      toggleTheme,
      chartTokens: theme === 'dark' ? DARK_CHART_TOKENS : LIGHT_CHART_TOKENS,
    }),
    [theme, setTheme, toggleTheme],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}
