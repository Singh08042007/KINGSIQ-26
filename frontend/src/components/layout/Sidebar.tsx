import React from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  FileBarChart2,
  LayoutDashboard,
  Settings,
  Swords,
  Target,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useCricket } from '../../context/CricketContext';
import { KingsIqEmblem } from '../brand/KingsIqEmblem';

const NAV_GROUPS = [
  {
    label: 'Command & Squad',
    items: [
      { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
      { to: '/squad', label: 'Squad Management', icon: Users, end: false },
      { to: '/players', label: 'Player Intelligence', icon: UserCheck, end: false },
      { to: '/squad-builder', label: 'Squad Builder', icon: ClipboardList, end: false },
      { to: '/opponents', label: 'Opponent Analysis', icon: Swords, end: false },
    ],
  },
  {
    label: 'Matchday & Analytics',
    items: [
      { to: '/match-centre', label: 'Match Centre', icon: Activity, end: false },
      { to: '/predictions', label: 'Match Predictions', icon: Target, end: false },
      { to: '/analytics', label: 'Analytics Studio', icon: BarChart3, end: false },
      { to: '/reports', label: 'Reports', icon: FileBarChart2, end: false },
      { to: '/how-to-use', label: 'How to Use', icon: BookOpen, end: false },
      { to: '/settings', label: 'Settings', icon: Settings, end: false },
    ],
  },
];

const BrandLockup: React.FC<{
  collapsed: boolean;
  logoUrl?: string | null;
  teamName: string;
}> = ({ collapsed, logoUrl, teamName }) => (
  <div className="flex items-center gap-2.5 overflow-hidden">
    <KingsIqEmblem size={36} logoUrl={logoUrl} teamName={teamName} />
    {!collapsed && (
      <div className="min-w-0 leading-none">
        <div className="font-display text-[23px] font-bold tracking-tight text-ink">
          KINGS<span className="text-brand-crimson">IQ</span>
        </div>
        <div className="mt-0.5 truncate text-[10px] font-semibold text-brand-gold">
          {teamName}
        </div>
      </div>
    )}
  </div>
);

export const Sidebar: React.FC = () => {
  const location = useLocation();
  const { sidebarCollapsed, setSidebarCollapsed, mobileNavOpen, setMobileNavOpen } = useApp();
  const { teamName, teamCode, teamLogoUrl, dashboard } = useCricket();

  const liveMatchActive = dashboard?.active_match?.status === 'live';

  const isRouteActive = (to: string, end: boolean) => {
    if (end) return location.pathname === to;
    if (to === '/analytics') {
      return (
        location.pathname === '/analytics' ||
        location.pathname.startsWith('/analytics/') ||
        location.pathname.startsWith('/import') ||
        location.pathname.startsWith('/workspace') ||
        location.pathname.startsWith('/visualizations') ||
        location.pathname.startsWith('/ai-insights')
      );
    }
    return location.pathname === to || location.pathname.startsWith(`${to}/`);
  };

  const renderLinks = (isCollapsed: boolean, onClick?: () => void) => (
    <nav className="flex flex-1 flex-col gap-4 overflow-y-auto px-2.5 py-3.5" aria-label="Primary navigation">
      {NAV_GROUPS.map((group, gi) => (
        <div
          key={gi}
          className={`flex flex-col gap-0.5 ${gi > 0 ? 'border-t border-border-subtle pt-3.5' : ''}`}
        >
          {!isCollapsed && (
            <div className="mb-1.5 px-2.5 font-mono text-[10px] font-semibold uppercase tracking-[0.09em] text-ink-muted">
              {group.label}
            </div>
          )}
          {group.items.map((item) => {
            const Icon = item.icon;
            const active = isRouteActive(item.to, item.end);
            const showLiveDot = item.to === '/match-centre' && liveMatchActive;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={onClick}
                title={isCollapsed ? item.label : undefined}
                className={[
                  'group relative flex items-center gap-2.5 rounded-[7px] px-2.5 py-2 text-[13px] font-medium transition-control',
                  active
                    ? 'pbks-nav-active border font-semibold'
                    : 'border border-transparent text-ink-secondary hover:bg-subtle hover:text-ink',
                  isCollapsed ? 'justify-center px-0' : '',
                ].join(' ')}
              >
                {active && (
                  <span
                    className="pbks-nav-bar absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-brand-crimson"
                    aria-hidden="true"
                  />
                )}
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    active ? 'text-brand-crimson' : 'text-ink-muted group-hover:text-ink'
                  }`}
                />
                {!isCollapsed && (
                  <span className="flex min-w-0 flex-1 items-center justify-between gap-2 truncate">
                    <span className="truncate">{item.label}</span>
                    {showLiveDot && (
                      <span className="inline-flex h-2 w-2 shrink-0 rounded-full bg-brand-crimson animate-live-dot" />
                    )}
                  </span>
                )}
              </NavLink>
            );
          })}
        </div>
      ))}
    </nav>
  );

  return (
    <>
      {/* Desktop left navigation rail */}
      <aside
        className={`pbks-sidebar no-print relative z-20 hidden h-full shrink-0 flex-col border-r border-border-subtle transition-control lg:flex ${
          sidebarCollapsed ? 'w-[70px]' : 'w-[244px]'
        }`}
      >
        <div
          className="h-[2px] w-full shrink-0"
          style={{ background: 'var(--hero-topline)' }}
          aria-hidden="true"
        />
        <div
          className={`flex h-[58px] shrink-0 items-center border-b border-border-subtle px-4 ${
            sidebarCollapsed ? 'justify-center px-2' : 'justify-between'
          }`}
        >
          <BrandLockup collapsed={sidebarCollapsed} logoUrl={teamLogoUrl} teamName={teamName} />
        </div>

        {renderLinks(sidebarCollapsed)}

        {!sidebarCollapsed && (
          <NavLink
            to="/squad"
            className="mx-2.5 mb-2.5 block rounded-[9px] border border-border-subtle bg-elevated px-3 py-2.5 transition-control hover:border-brand-crimson-border"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
                {teamCode} Pulse
              </span>
              <span className="font-mono text-[10px] font-semibold text-brand-gold">
                IPL OPS
              </span>
            </div>
            <div className="mt-2 flex items-center justify-between text-[11.5px]">
              <span className="text-ink-secondary">Active Squad</span>
              <span className="font-mono font-bold tabular-nums text-ink">
                {dashboard?.squad_summary?.available_players ?? 0} /{' '}
                {dashboard?.squad_summary?.total_players ?? 0}
              </span>
            </div>
            <div className="mt-1.5 flex items-center justify-between text-[11.5px]">
              <span className="text-ink-secondary">Stats Coverage</span>
              <span className="font-mono font-semibold tabular-nums text-status-win">
                {(dashboard?.squad_summary?.stat_coverage_pct ?? 0).toFixed(0)}%
              </span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-subtle">
              <div
                className="h-full rounded-full transition-control"
                style={{
                  width: `${Math.max(
                    0,
                    Math.min(100, dashboard?.squad_summary?.stat_coverage_pct ?? 0),
                  )}%`,
                  backgroundColor:
                    (dashboard?.squad_summary?.stat_coverage_pct ?? 0) >= 70
                      ? 'var(--status-win)'
                      : (dashboard?.squad_summary?.stat_coverage_pct ?? 0) > 0
                        ? 'var(--brand-gold)'
                        : 'var(--border-strong)',
                }}
              />
            </div>
          </NavLink>
        )}

        <div className="border-t border-border-subtle p-2.5">
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className={`flex h-8 w-full items-center rounded-[6px] text-xs font-medium text-ink-muted transition-control hover:bg-subtle hover:text-ink ${
              sidebarCollapsed ? 'justify-center' : 'justify-between px-2.5'
            }`}
          >
            {!sidebarCollapsed && <span>Collapse sidebar</span>}
            {sidebarCollapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <ChevronLeft className="h-4 w-4" />
            )}
          </button>
        </div>
      </aside>

      {/* Mobile slide-over navigation */}
      {mobileNavOpen && (
        <div
          className="no-print fixed inset-0 z-50 flex lg:hidden"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMobileNavOpen(false);
          }}
        >
          <div
            className="fixed inset-0 backdrop-blur-[1px]"
            style={{ backgroundColor: 'var(--backdrop-overlay)' }}
            aria-hidden="true"
          />
          <aside className="pbks-sidebar relative z-10 flex h-full w-[264px] flex-col border-r border-border-strong shadow-elevated">
            <div
              className="h-[2px] w-full shrink-0"
              style={{ background: 'var(--hero-topline)' }}
              aria-hidden="true"
            />
            <div className="flex h-[58px] items-center justify-between border-b border-border-subtle px-4">
              <BrandLockup collapsed={false} logoUrl={teamLogoUrl} teamName={teamName} />
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close navigation menu"
                className="flex h-8 w-8 items-center justify-center rounded-[6px] text-ink-secondary hover:bg-subtle hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {renderLinks(false, () => setMobileNavOpen(false))}
          </aside>
        </div>
      )}
    </>
  );
};
