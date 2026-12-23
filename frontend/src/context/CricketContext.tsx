import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { cricketApi } from '../api/cricketClient';
import { useApp } from './AppContext';
import type {
  AiMode,
  CricketDashboardData,
  CricketMatch,
  CricketSettings,
  CricketTeam,
} from '../types/cricket';

export interface NotificationItem {
  id: string;
  tone: 'info' | 'warning' | 'danger' | 'win';
  title: string;
  detail: string;
  href?: string;
}

interface CricketContextValue {
  teams: CricketTeam[];
  primaryTeam: CricketTeam | null;
  teamName: string;
  teamCode: string;
  teamLogoUrl: string | null;
  dashboard: CricketDashboardData | null;
  settings: CricketSettings;
  aiMode: AiMode;
  isAiEnabled: boolean;
  aiModeBusy: boolean;
  setAiMode: (mode: AiMode) => Promise<void>;
  loading: boolean;
  error: string | null;
  refreshAll: () => Promise<void>;
  refreshTeams: () => Promise<CricketTeam[]>;
  refreshDashboard: () => Promise<CricketDashboardData | null>;
  refreshSettings: () => Promise<void>;
  patchActiveMatch: (updated: CricketMatch) => void;
  notifications: NotificationItem[];
}

const CricketContext = createContext<CricketContextValue | null>(null);

export const CricketProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { health, refreshHealth, pushToast } = useApp();
  const [teams, setTeams] = useState<CricketTeam[]>([]);
  const [dashboard, setDashboard] = useState<CricketDashboardData | null>(null);
  const [settings, setSettings] = useState<CricketSettings>({});
  const [aiModeOverride, setAiModeOverride] = useState<AiMode | null>(null);
  const [aiModeBusy, setAiModeBusy] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const refreshTeams = useCallback(async (): Promise<CricketTeam[]> => {
    try {
      const list = await cricketApi.listTeams();
      setTeams(list);
      return list;
    } catch {
      return [];
    }
  }, []);

  const refreshDashboard = useCallback(async (): Promise<CricketDashboardData | null> => {
    try {
      const data = await cricketApi.getDashboard();
      setDashboard(data);
      setError(null);
      return data;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load cricket intelligence data');
      return null;
    }
  }, []);

  const refreshSettings = useCallback(async () => {
    try {
      const s = await cricketApi.getSettings();
      setSettings(s || {});
      if (s?.ai_mode === 'with_ai' || s?.ai_mode === 'without_ai') {
        setAiModeOverride(null);
      }
    } catch {
      // non-blocking
    }
  }, []);

  const aiMode = useMemo<AiMode>(() => {
    if (aiModeOverride) return aiModeOverride;
    if (settings.ai_mode === 'with_ai' || settings.ai_mode === 'without_ai') {
      return settings.ai_mode;
    }
    const hMode = health?.services?.gemini?.ai_mode;
    if (hMode === 'with_ai' || hMode === 'without_ai') return hMode;
    if (health?.services?.gemini?.locked === true) return 'without_ai';
    return 'with_ai';
  }, [aiModeOverride, settings.ai_mode, health]);

  const isAiEnabled = aiMode === 'with_ai';

  const setAiMode = useCallback(
    async (mode: AiMode) => {
      const prev = aiMode;
      setAiModeOverride(mode);
      setSettings((s) => ({ ...s, ai_mode: mode }));
      setAiModeBusy(true);
      try {
        await cricketApi.updateSettings({ ai_mode: mode });
        await Promise.all([refreshSettings(), refreshHealth()]);
        pushToast({
          tone: mode === 'with_ai' ? 'success' : 'info',
          title: mode === 'with_ai' ? 'With AI Mode enabled' : 'Without AI Mode enabled',
          description:
            mode === 'with_ai'
              ? 'Gemini AI narratives, Q&A, and deep match analysis are unlocked.'
              : 'All Gemini AI calls are locked; local Python & PostgreSQL analytics stay 100% active.',
        });
      } catch (err) {
        setAiModeOverride(prev);
        setSettings((s) => ({ ...s, ai_mode: prev }));
        pushToast({
          tone: 'error',
          title: 'Could not switch operating mode',
          description: err instanceof Error ? err.message : undefined,
        });
      } finally {
        setAiModeBusy(false);
      }
    },
    [aiMode, pushToast, refreshHealth, refreshSettings],
  );

  const patchActiveMatch = useCallback((updated: CricketMatch) => {
    setDashboard((prev) => {
      if (!prev) return prev;
      const shouldReplace =
        !prev.active_match ||
        prev.active_match.id === updated.id ||
        updated.status === 'live';
      if (!shouldReplace) return prev;
      return {
        ...prev,
        active_match: updated,
        latest_match: prev.latest_match?.id === updated.id ? updated : prev.latest_match,
      };
    });
  }, []);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    try {
      await Promise.all([refreshTeams(), refreshDashboard(), refreshSettings()]);
    } finally {
      setLoading(false);
    }
  }, [refreshDashboard, refreshSettings, refreshTeams]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const primaryTeam = useMemo<CricketTeam | null>(() => {
    const flagged = teams.find((t) => t.is_primary);
    if (flagged) return flagged;
    if (dashboard?.primary_team) return dashboard.primary_team;
    const byDefaultCode = teams.find((t) => t.code === 'PBKS');
    if (byDefaultCode) return byDefaultCode;
    return teams[0] || null;
  }, [dashboard, teams]);

  const teamName = useMemo<string>(
    () => primaryTeam?.name || settings.primary_team_name || 'Punjab Kings',
    [primaryTeam?.name, settings.primary_team_name],
  );

  const teamCode = useMemo<string>(
    () => primaryTeam?.code || settings.primary_team_code || 'PBKS',
    [primaryTeam?.code, settings.primary_team_code],
  );

  const teamLogoUrl = useMemo<string | null>(
    () => settings.logo_url || primaryTeam?.logo_url || null,
    [settings.logo_url, primaryTeam?.logo_url],
  );

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.title = `KINGSIQ — ${teamName} Cricket Intelligence & Match Analytics`;
    const iconLink = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (iconLink) {
      iconLink.href = teamLogoUrl || '/pbks-logo.png';
    }
  }, [teamName, teamLogoUrl]);

  const notifications = useMemo<NotificationItem[]>(() => {
    const items: NotificationItem[] = [];
    const summary = dashboard?.squad_summary;
    if (summary) {
      const missing = summary.total_players - summary.players_with_stats;
      if (summary.total_players > 0 && missing > 0) {
        items.push({
          id: 'missing-stats',
          tone: 'warning',
          title: `${missing} ${teamCode} player${missing === 1 ? '' : 's'} missing stats`,
          detail: `Current stat coverage is ${summary.stat_coverage_pct.toFixed(0)}%. Import an Excel stats sheet or add stats manually.`,
          href: '/squad',
        });
      }
      if (summary.injured_players > 0) {
        items.push({
          id: 'injured-players',
          tone: 'danger',
          title: `${summary.injured_players} injured squad member${summary.injured_players === 1 ? '' : 's'}`,
          detail: 'Review availability before locking your Playing XI in Squad Builder.',
          href: '/squad',
        });
      }
    }
    if (health?.services?.database?.ok === false) {
      items.push({
        id: 'db-down',
        tone: 'danger',
        title: 'PostgreSQL disconnected',
        detail: 'Database health check failed. Ensure PostgreSQL KINGSIQ-26 is running.',
        href: '/settings',
      });
    }
    if (health?.services?.python_engine?.ok === false) {
      items.push({
        id: 'py-down',
        tone: 'danger',
        title: 'Python analytics engine offline',
        detail: 'Player ratings, live win probabilities, and PDF/XLSX exports require the engine.',
        href: '/settings',
      });
    }
    if (!isAiEnabled) {
      items.push({
        id: 'ai-locked',
        tone: 'info',
        title: 'Without AI Mode active',
        detail: 'Gemini AI features are locked. All local Python & PostgreSQL analytics run 100%.',
        href: '/settings',
      });
    } else if (health?.services?.gemini?.ok === false) {
      items.push({
        id: 'ai-down',
        tone: 'info',
        title: 'Gemini AI in fallback mode',
        detail: 'Core cricket analytics continue normally; AI analyst will provide deterministic summaries.',
        href: '/settings',
      });
    }
    return items;
  }, [dashboard, health, isAiEnabled, teamCode]);

  const value = useMemo<CricketContextValue>(
    () => ({
      teams,
      primaryTeam,
      teamName,
      teamCode,
      teamLogoUrl,
      dashboard,
      settings,
      aiMode,
      isAiEnabled,
      aiModeBusy,
      setAiMode,
      loading,
      error,
      refreshAll,
      refreshTeams,
      refreshDashboard,
      refreshSettings,
      patchActiveMatch,
      notifications,
    }),
    [
      teams,
      primaryTeam,
      teamName,
      teamCode,
      teamLogoUrl,
      dashboard,
      settings,
      aiMode,
      isAiEnabled,
      aiModeBusy,
      setAiMode,
      loading,
      error,
      refreshAll,
      refreshTeams,
      refreshDashboard,
      refreshSettings,
      patchActiveMatch,
      notifications,
    ],
  );

  return <CricketContext.Provider value={value}>{children}</CricketContext.Provider>;
};

export function useCricket(): CricketContextValue {
  const ctx = useContext(CricketContext);
  if (!ctx) throw new Error('useCricket must be used inside CricketProvider');
  return ctx;
}
