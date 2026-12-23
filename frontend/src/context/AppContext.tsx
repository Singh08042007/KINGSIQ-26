import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api/client';
import type { HealthResponse, SessionRecord, SessionsStats } from '../types/api';

export interface ToastItem {
  id: string;
  tone: 'info' | 'success' | 'warning' | 'error';
  title: string;
  description?: string;
}

interface AppContextValue {
  health: HealthResponse | null;
  healthError: string | null;
  refreshHealth: () => Promise<void>;

  sessions: SessionRecord[];
  stats: SessionsStats;
  sessionsLoading: boolean;
  sessionsError: string | null;
  refreshSessions: () => Promise<SessionRecord[]>;

  activeSessionId: string | null;
  activeSession: SessionRecord | null;
  activeSessionLoading: boolean;
  activeSessionError: string | null;
  selectSession: (sessionId: string | null) => Promise<SessionRecord | null>;
  deleteSessionById: (sessionId: string) => Promise<void>;

  sidebarCollapsed: boolean;
  setSidebarCollapsed: React.Dispatch<React.SetStateAction<boolean>>;
  mobileNavOpen: boolean;
  setMobileNavOpen: React.Dispatch<React.SetStateAction<boolean>>;

  toasts: ToastItem[];
  pushToast: (toast: Omit<ToastItem, 'id'>) => void;
  dismissToast: (id: string) => void;
}

const DEFAULT_STATS: SessionsStats = {
  total_sessions: 0,
  completed_sessions: 0,
  total_rows_analyzed: 0,
  avg_quality_score: null,
};

const ACTIVE_SESSION_STORAGE_KEY = 'kingsiq.activeSessionId';

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);

  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [stats, setStats] = useState<SessionsStats>(DEFAULT_STATS);
  const [sessionsLoading, setSessionsLoading] = useState<boolean>(true);
  const [sessionsError, setSessionsError] = useState<string | null>(null);

  const [activeSessionId, setActiveSessionId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(ACTIVE_SESSION_STORAGE_KEY);
    } catch {
      return null;
    }
  });
  const [activeSession, setActiveSession] = useState<SessionRecord | null>(null);
  const [activeSessionLoading, setActiveSessionLoading] = useState<boolean>(false);
  const [activeSessionError, setActiveSessionError] = useState<string | null>(null);

  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [mobileNavOpen, setMobileNavOpen] = useState<boolean>(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const activeRequestRef = useRef<string | null>(null);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: Omit<ToastItem, 'id'>) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    [],
  );

  const refreshHealth = useCallback(async () => {
    try {
      const res = await api.getHealth();
      setHealth(res);
      setHealthError(null);
    } catch (err) {
      setHealthError(err instanceof Error ? err.message : 'Health check failed');
      setHealth(null);
    }
  }, []);

  const selectSession = useCallback(async (sessionId: string | null): Promise<SessionRecord | null> => {
    if (!sessionId) {
      setActiveSessionId(null);
      setActiveSession(null);
      setActiveSessionError(null);
      activeRequestRef.current = null;
      try {
        localStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY);
      } catch {
        // ignore storage errors
      }
      return null;
    }

    setActiveSessionId(sessionId);
    activeRequestRef.current = sessionId;
    try {
      localStorage.setItem(ACTIVE_SESSION_STORAGE_KEY, sessionId);
    } catch {
      // ignore storage errors
    }

    setActiveSessionLoading(true);
    setActiveSessionError(null);
    try {
      const record = await api.getSession(sessionId);
      if (activeRequestRef.current === sessionId) {
        setActiveSession(record);
      }
      return record;
    } catch (err) {
      if (activeRequestRef.current === sessionId) {
        const isNotFound =
          typeof err === 'object' && err !== null && 'status' in err && (err as { status?: number }).status === 404;
        if (isNotFound) {
          setActiveSessionId(null);
          setActiveSession(null);
          setActiveSessionError(null);
          activeRequestRef.current = null;
          try {
            localStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY);
          } catch {
            // ignore storage errors
          }
        } else {
          setActiveSessionError(err instanceof Error ? err.message : 'Failed to load session');
          setActiveSession(null);
        }
      }
      return null;
    } finally {
      if (activeRequestRef.current === sessionId) {
        setActiveSessionLoading(false);
      }
    }
  }, []);

  const refreshSessions = useCallback(async (): Promise<SessionRecord[]> => {
    setSessionsLoading(true);
    setSessionsError(null);
    try {
      const res = await api.listSessions();
      const list = Array.isArray(res.sessions) ? res.sessions : [];
      setSessions(list);
      setStats(res.stats || DEFAULT_STATS);

      // Keep active session in sync with available sessions
      if (list.length === 0) {
        setActiveSessionId(null);
        setActiveSession(null);
        try {
          localStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY);
        } catch {
          // ignore
        }
      } else {
        const storedId = activeSessionId;
        const stillExists = storedId && list.some((s) => s.id === storedId);
        if (!stillExists) {
          const fallback = list.find((s) => s.status === 'completed') || list[0];
          if (fallback) {
            void selectSession(fallback.id);
          }
        }
      }
      return list;
    } catch (err) {
      setSessionsError(err instanceof Error ? err.message : 'Failed to load analysis sessions');
      return [];
    } finally {
      setSessionsLoading(false);
    }
  }, [activeSessionId, selectSession]);

  const deleteSessionById = useCallback(
    async (sessionId: string) => {
      await api.deleteSession(sessionId);
      pushToast({
        tone: 'success',
        title: 'Session deleted',
        description: 'Analysis metadata and temporary cache files were removed.',
      });
      const updated = sessions.filter((s) => s.id !== sessionId);
      setSessions(updated);
      if (activeSessionId === sessionId) {
        const next = updated.find((s) => s.status === 'completed') || updated[0] || null;
        await selectSession(next ? next.id : null);
      }
      // Refresh aggregate stats from server
      try {
        const res = await api.listSessions();
        setSessions(Array.isArray(res.sessions) ? res.sessions : []);
        setStats(res.stats || DEFAULT_STATS);
      } catch {
        // non-blocking
      }
    },
    [activeSessionId, pushToast, selectSession, sessions],
  );

  // Initial load + health polling every 30s
  useEffect(() => {
    void refreshHealth();
    void refreshSessions();
    const interval = window.setInterval(() => {
      void refreshHealth();
    }, 30000);
    return () => window.clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load persisted active session payload on mount if present
  useEffect(() => {
    if (activeSessionId && !activeSession && !activeSessionLoading) {
      void selectSession(activeSessionId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSessionId]);

  const value = useMemo<AppContextValue>(
    () => ({
      health,
      healthError,
      refreshHealth,
      sessions,
      stats,
      sessionsLoading,
      sessionsError,
      refreshSessions,
      activeSessionId,
      activeSession,
      activeSessionLoading,
      activeSessionError,
      selectSession,
      deleteSessionById,
      sidebarCollapsed,
      setSidebarCollapsed,
      mobileNavOpen,
      setMobileNavOpen,
      toasts,
      pushToast,
      dismissToast,
    }),
    [
      activeSession,
      activeSessionError,
      activeSessionId,
      activeSessionLoading,
      deleteSessionById,
      dismissToast,
      health,
      healthError,
      mobileNavOpen,
      pushToast,
      refreshHealth,
      refreshSessions,
      selectSession,
      sessions,
      sessionsError,
      sessionsLoading,
      sidebarCollapsed,
      stats,
      toasts,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
