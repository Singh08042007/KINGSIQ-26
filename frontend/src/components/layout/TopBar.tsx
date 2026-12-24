import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  Bell,
  Lock,
  Menu,
  Moon,
  Search,
  Sparkles,
  Sun,
  Swords,
  UserCheck,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useTheme } from '../../context/ThemeContext';
import { useCricket } from '../../context/CricketContext';
import { cricketApi } from '../../api/cricketClient';
import { KingsIqEmblem } from '../brand/KingsIqEmblem';
import type { GlobalSearchResult } from '../../types/cricket';

function pageTitle(pathname: string): string {
  if (pathname === '/') return 'Overview';
  if (pathname.startsWith('/squad-builder')) return 'Squad Builder';
  if (pathname.startsWith('/squad')) return 'Squad Management';
  if (pathname.startsWith('/players')) return 'Player Intelligence';
  if (pathname.startsWith('/opponents')) return 'Opponent Analysis';
  if (pathname.startsWith('/match-centre')) return 'Match Centre';
  if (pathname.startsWith('/predictions')) return 'Match Predictions';
  if (
    pathname.startsWith('/analytics') ||
    pathname.startsWith('/import') ||
    pathname.startsWith('/workspace') ||
    pathname.startsWith('/visualizations') ||
    pathname.startsWith('/ai-insights')
  ) {
    return 'Analytics Studio';
  }
  if (pathname.startsWith('/reports')) return 'Reports';
  if (pathname.startsWith('/how-to-use')) return 'How to Use';
  if (pathname.startsWith('/settings')) return 'Settings';
  return 'KINGSIQ';
}

export const TopBar: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { setMobileNavOpen } = useApp();
  const { isDark, toggleTheme } = useTheme();
  const { dashboard, teamName, teamCode, teamLogoUrl, notifications, isAiEnabled, aiModeBusy, setAiMode } = useCricket();

  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<GlobalSearchResult | null>(null);
  const [notifOpen, setNotifOpen] = useState(false);

  const searchRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
        setSearchOpen(true);
      } else if (e.key === 'Escape') {
        setSearchOpen(false);
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults(null);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await cricketApi.search(trimmed);
        if (!cancelled) setResults(res);
      } catch {
        if (!cancelled) setResults(null);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  const activeMatch = dashboard?.active_match;
  const activeInn =
    activeMatch?.innings?.find((i) => i.innings_number === (activeMatch.current_innings || 1)) ||
    activeMatch?.innings?.[activeMatch.innings.length - 1];
  const liveProb = activeMatch?.latest_prediction?.pbks_win_prob;

  const hasSearchHits =
    (results?.players?.length ?? 0) +
      (results?.teams?.length ?? 0) +
      (results?.matches?.length ?? 0) +
      (results?.squads?.length ?? 0) >
    0;

  return (
    <header className="pbks-topbar no-print relative z-30 flex h-[60px] shrink-0 items-center justify-between gap-3 border-b border-border-subtle px-4 lg:px-6">
      {/* Left: Mobile Menu + Page Title + PBKS Badge */}
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={() => setMobileNavOpen(true)}
          aria-label="Open navigation menu"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[7px] border border-border-subtle bg-elevated text-ink-secondary hover:text-ink lg:hidden"
        >
          <Menu className="h-4 w-4" />
        </button>

        <div className="flex items-center gap-2 lg:hidden">
          <KingsIqEmblem size={24} logoUrl={teamLogoUrl} teamName={teamName} />
        </div>

        <h1 className="truncate font-display text-[21px] font-bold leading-none text-ink">
          {pageTitle(location.pathname)}
        </h1>

        <div className="hidden h-5 w-px bg-border-subtle sm:block" aria-hidden="true" />

        <div className="hidden items-center gap-1.5 rounded-[7px] border border-brand-crimson-border bg-brand-crimson-soft px-2.5 py-1 text-[11px] font-semibold text-ink sm:inline-flex">
          <KingsIqEmblem size={18} logoUrl={teamLogoUrl} teamName={teamName} />
          <span className="font-mono text-brand-crimson">{teamCode}</span>
          <span className="max-w-[160px] truncate text-ink-secondary">{teamName}</span>
        </div>

        {/* Active / Live Match Pill */}
        {activeMatch && (
          <button
            type="button"
            onClick={() => navigate(`/match-centre?match=${encodeURIComponent(activeMatch.id)}`)}
            className="hidden items-center gap-2 rounded-full border border-border-strong bg-elevated px-3 py-1 text-[11.5px] font-medium text-ink transition-control hover:border-brand-crimson-border hover:bg-brand-crimson-soft xl:inline-flex"
            title="Jump to Match Centre"
          >
            <span
              className={`h-2 w-2 rounded-full ${
                activeMatch.status === 'live'
                  ? 'bg-brand-crimson animate-live-dot'
                  : 'bg-status-warn'
              }`}
            />
            <span className="font-semibold">
              {activeMatch.opponent_code
                ? `${activeMatch.pbks_code || teamCode} vs ${activeMatch.opponent_code}`
                : activeMatch.name}
            </span>
            {activeInn && (
              <span className="font-mono tabular-nums text-ink-secondary">
                {activeInn.batting_team_code ? `${activeInn.batting_team_code} ` : ''}
                {activeInn.total_runs}/{activeInn.wickets} ({activeInn.overs}.{activeInn.balls})
              </span>
            )}
            {liveProb !== undefined && liveProb !== null && (
              <span className="rounded bg-brand-crimson-soft px-1.5 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums text-brand-crimson">
                {Number(liveProb).toFixed(0)}%
              </span>
            )}
          </button>
        )}
      </div>

      {/* Right: Global Search + Notifications + Theme Toggle */}
      <div className="flex shrink-0 items-center gap-2">
        {/* Global Search */}
        <div ref={searchRef} className="relative hidden w-56 md:block lg:w-72">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
          <input
            ref={searchInputRef}
            type="text"
            value={query}
            onFocus={() => setSearchOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setSearchOpen(true);
            }}
            placeholder="Search players, matchups..."
            aria-label="Global search"
            className="h-8 w-full rounded-[7px] border border-border-subtle bg-elevated pl-8 pr-14 text-xs text-ink transition-control focus:border-brand-crimson focus:outline-none"
          />
          {query ? (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setResults(null);
              }}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : (
            <kbd
              aria-hidden="true"
              className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded-[4px] border border-border-strong bg-surface px-1.5 py-0.5 font-mono text-[10px] font-medium leading-none text-ink-muted"
            >
              Ctrl+K
            </kbd>
          )}

          {searchOpen && query.trim().length >= 2 && (
            <div className="absolute right-0 top-10 z-50 w-80 overflow-hidden rounded-[10px] border border-border-strong bg-surface shadow-elevated">
              {searching ? (
                <div className="px-4 py-3 text-xs text-ink-muted">Searching intelligence index...</div>
              ) : !hasSearchHits ? (
                <div className="px-4 py-3 text-xs text-ink-muted">
                  No matches found for &ldquo;{query.trim()}&rdquo;
                </div>
              ) : (
                <div className="max-h-80 overflow-y-auto p-1.5">
                  {results?.players && results.players.length > 0 && (
                    <div>
                      <div className="px-2.5 py-1 text-[11px] font-semibold text-ink-muted">
                        Players
                      </div>
                      {results.players.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setSearchOpen(false);
                            setQuery('');
                            navigate(`/players/${p.id}`);
                          }}
                          className="flex w-full items-center justify-between gap-2 rounded-[6px] px-2.5 py-2 text-left text-xs transition-control hover:bg-subtle"
                        >
                          <span className="flex items-center gap-2 font-medium text-ink">
                            <UserCheck className="h-3.5 w-3.5 text-brand-crimson" />
                            {p.full_name}
                          </span>
                          <span className="font-mono text-[11px] text-ink-muted">
                            {p.team_code ? `${p.team_code} · ` : ''}
                            {p.role}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}

                  {results?.teams && results.teams.length > 0 && (
                    <div className="mt-1 border-t border-border-subtle pt-1">
                      <div className="px-2.5 py-1 text-[11px] font-semibold text-ink-muted">
                        Teams
                      </div>
                      {results.teams.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            setSearchOpen(false);
                            setQuery('');
                            navigate(`/opponents?team=${t.id}`);
                          }}
                          className="flex w-full items-center justify-between gap-2 rounded-[6px] px-2.5 py-2 text-left text-xs transition-control hover:bg-subtle"
                        >
                          <span className="flex items-center gap-2 font-medium text-ink">
                            <Swords className="h-3.5 w-3.5 text-ink-muted" />
                            {t.name}
                          </span>
                          <span className="font-mono text-[11px] text-ink-muted">{t.code}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {results?.matches && results.matches.length > 0 && (
                    <div className="mt-1 border-t border-border-subtle pt-1">
                      <div className="px-2.5 py-1 text-[11px] font-semibold text-ink-muted">
                        Matches
                      </div>
                      {results.matches.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            setSearchOpen(false);
                            setQuery('');
                            navigate(`/match-centre?match=${m.id}`);
                          }}
                          className="flex w-full items-center justify-between gap-2 rounded-[6px] px-2.5 py-2 text-left text-xs transition-control hover:bg-subtle"
                        >
                          <span className="flex items-center gap-2 truncate font-medium text-ink">
                            <Activity className="h-3.5 w-3.5 text-status-win" />
                            <span className="truncate">{m.name}</span>
                          </span>
                          <span className="text-[11px] text-ink-muted capitalize">{m.status}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Notifications Popover */}
        <div ref={notifRef} className="relative">
          <button
            type="button"
            onClick={() => setNotifOpen((o) => !o)}
            aria-label="Notifications"
            className="relative flex h-8 w-8 items-center justify-center rounded-[7px] border border-border-subtle bg-elevated text-ink-secondary transition-control hover:border-border-strong hover:text-ink"
          >
            <Bell className="h-4 w-4" />
            {notifications.length > 0 && (
              <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-brand-crimson px-1 font-mono text-[10px] font-bold text-white">
                {notifications.length}
              </span>
            )}
          </button>

          {notifOpen && (
            <div className="absolute right-0 top-10 z-50 w-80 overflow-hidden rounded-[10px] border border-border-strong bg-surface shadow-elevated">
              <div className="flex items-center justify-between border-b border-border-subtle px-4 py-2.5">
                <span className="text-xs font-semibold text-ink">Intelligence Alerts</span>
                <span className="font-mono text-[11px] text-ink-muted">
                  {notifications.length} active
                </span>
              </div>
              {notifications.length === 0 ? (
                <div className="px-4 py-6 text-center text-xs text-ink-muted">
                  All squad coverage and platform services are healthy.
                </div>
              ) : (
                <div className="max-h-72 divide-y divide-border-subtle overflow-y-auto">
                  {notifications.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => {
                        setNotifOpen(false);
                        if (n.href) navigate(n.href);
                      }}
                      className="flex w-full items-start gap-2.5 px-4 py-3 text-left transition-control hover:bg-subtle"
                    >
                      <span
                        className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                          n.tone === 'danger'
                            ? 'bg-status-danger'
                            : n.tone === 'warning'
                              ? 'bg-status-warn'
                              : n.tone === 'win'
                                ? 'bg-status-win'
                                : 'bg-status-info'
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-ink">{n.title}</div>
                        <div className="mt-0.5 text-[11.5px] leading-snug text-ink-secondary">
                          {n.detail}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Compact With AI / Without AI Toggle Pill */}
        <button
          type="button"
          disabled={aiModeBusy}
          onClick={() => void setAiMode(isAiEnabled ? 'without_ai' : 'with_ai')}
          title={
            isAiEnabled
              ? 'With AI Mode active — click to lock Gemini AI calls'
              : 'Without AI Mode active — click to enable Gemini AI features'
          }
          aria-label={isAiEnabled ? 'Switch to Without AI mode' : 'Switch to With AI mode'}
          className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] font-semibold transition-control disabled:opacity-60 disabled:cursor-not-allowed ${
            isAiEnabled
              ? 'border-brand-gold-border bg-brand-gold-soft text-brand-gold hover:bg-subtle'
              : 'border-border-strong bg-elevated text-ink-secondary hover:bg-subtle hover:text-ink'
          }`}
        >
          {isAiEnabled ? (
            <>
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">With AI</span>
            </>
          ) : (
            <>
              <Lock className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
              <span className="hidden sm:inline">Without AI</span>
            </>
          )}
        </button>

        {/* Instant Dark / Light Theme Toggle */}
        <button
          type="button"
          onClick={toggleTheme}
          title={isDark ? 'Switch to Light Studio theme' : 'Switch to Dark Charcoal theme'}
          aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
          className="inline-flex h-8 items-center gap-1.5 rounded-[7px] border border-border-subtle bg-elevated px-2.5 text-xs font-medium text-ink transition-control hover:border-border-strong hover:bg-subtle"
        >
          {isDark ? (
            <>
              <Sun className="h-3.5 w-3.5 text-brand-gold" />
              <span className="hidden sm:inline">Light</span>
            </>
          ) : (
            <>
              <Moon className="h-3.5 w-3.5 text-brand-crimson" />
              <span className="hidden sm:inline">Dark</span>
            </>
          )}
        </button>
      </div>
    </header>
  );
};
