import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BarChart2,
  Edit3,
  FileSpreadsheet,
  History,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { cricketApi } from '../../api/cricketClient';
import { useCricket } from '../../context/CricketContext';
import { useApp } from '../../context/AppContext';
import {
  AvailabilityBadge,
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  RoleBadge,
  SectionHeader,
  Skeleton,
  Surface,
  Tabs,
} from '../../components/ui/Primitives';
import { ExcelImportModal } from '../../components/cricket/ExcelImportModal';
import { PlayerFormModal, PlayerStatsModal } from '../../components/cricket/PlayerModals';
import type { AvailabilityStatus, CricketPlayer, DataImportRecord } from '../../types/cricket';

const ROLE_TABS = ['All', 'Batter', 'Wicket-Keeper', 'All-Rounder', 'Bowler'];

export const SquadManagementPage: React.FC = () => {
  const navigate = useNavigate();
  const { pushToast } = useApp();
  const { primaryTeam, teamCode, teams, refreshAll } = useCricket();

  const [players, setPlayers] = useState<CricketPlayer[]>([]);
  const [imports, setImports] = useState<DataImportRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<'directory' | 'history'>('directory');

  const [roleFilter, setRoleFilter] = useState('All');
  const [availFilter, setAvailFilter] = useState('All');
  const [search, setSearch] = useState('');

  const [importOpen, setImportOpen] = useState(false);
  const [importTab, setImportTab] = useState<'master' | 'squad' | 'stats'>('master');
  const [editingPlayer, setEditingPlayer] = useState<CricketPlayer | null>(null);
  const [playerModalOpen, setPlayerModalOpen] = useState(false);
  const [statsTarget, setStatsTarget] = useState<CricketPlayer | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CricketPlayer | null>(null);

  const loadSquad = useCallback(async () => {
    setLoading(true);
    try {
      const [plist, hist] = await Promise.all([
        cricketApi.listPlayers({ team_id: primaryTeam?.id, include_eval: true }),
        cricketApi.getImportHistory().catch(() => []),
      ]);
      setPlayers(plist);
      setImports(hist);
    } finally {
      setLoading(false);
    }
  }, [primaryTeam?.id]);

  useEffect(() => {
    if (primaryTeam?.id) void loadSquad();
  }, [primaryTeam?.id, loadSquad]);

  const filtered = useMemo(() => {
    return players.filter((p) => {
      if (roleFilter !== 'All' && p.role !== roleFilter) return false;
      if (availFilter !== 'All' && p.availability_status !== availFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        if (
          !p.full_name.toLowerCase().includes(q) &&
          !(p.role || '').toLowerCase().includes(q) &&
          !(p.designation || '').toLowerCase().includes(q) &&
          !(p.nationality || '').toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [players, roleFilter, availFilter, search]);

  const roleCounts = useMemo(() => {
    const counts: Record<string, number> = { All: players.length };
    players.forEach((p) => {
      counts[p.role] = (counts[p.role] || 0) + 1;
    });
    return counts;
  }, [players]);

  const handleQuickAvailability = async (player: CricketPlayer, status: AvailabilityStatus) => {
    try {
      await cricketApi.updatePlayer(player.id, { availability_status: status });
      setPlayers((prev) =>
        prev.map((p) => (p.id === player.id ? { ...p, availability_status: status } : p)),
      );
      pushToast({ tone: 'success', title: `${player.full_name} marked ${status}` });
      void refreshAll();
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Status update failed',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await cricketApi.deletePlayer(deleteTarget.id);
      pushToast({ tone: 'success', title: `Removed ${deleteTarget.full_name}` });
      setDeleteTarget(null);
      await loadSquad();
      void refreshAll();
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Delete failed',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title={`${teamCode} Squad Management`}
        subtitle={`${players.length} squad players loaded · Safe Excel imports preserve existing stats`}
        action={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setImportTab('master');
                setImportOpen(true);
              }}
              className="border-brand-crimson-border bg-brand-crimson-soft text-ink hover:bg-brand-crimson hover:text-white"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-brand-crimson" />
              Import Master Excel
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setImportTab('squad');
                setImportOpen(true);
              }}
            >
              <Upload className="h-3.5 w-3.5 text-brand-crimson" />
              Import Squad Excel
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setImportTab('stats');
                setImportOpen(true);
              }}
            >
              <BarChart2 className="h-3.5 w-3.5" />
              Import Stats Excel
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setEditingPlayer(null);
                setPlayerModalOpen(true);
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              Add Player
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          items={[
            { id: 'directory', label: 'Squad Directory', count: players.length, icon: <Users className="h-3.5 w-3.5" /> },
            { id: 'history', label: 'Import History', count: imports.length, icon: <History className="h-3.5 w-3.5" /> },
          ]}
          activeId={view}
          onChange={(id) => setView(id as 'directory' | 'history')}
        />
        <Button variant="ghost" size="sm" onClick={() => void loadSquad()}>
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </Button>
      </div>

      {view === 'directory' ? (
        <>
          {/* Filter Bar */}
          <Surface className="flex flex-wrap items-center justify-between gap-3 p-3.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {ROLE_TABS.map((role) => (
                <button
                  key={role}
                  type="button"
                  onClick={() => setRoleFilter(role)}
                  className={`inline-flex items-center gap-1.5 rounded-[6px] px-2.5 py-1.5 text-xs font-medium transition-control ${
                    roleFilter === role
                      ? 'bg-brand-crimson text-white'
                      : 'bg-elevated text-ink-secondary hover:bg-subtle hover:text-ink border border-border-subtle'
                  }`}
                >
                  <span>{role}</span>
                  <span className="font-mono text-[10.5px] opacity-80">
                    {roleCounts[role] ?? 0}
                  </span>
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={availFilter}
                onChange={(e) => setAvailFilter(e.target.value)}
                aria-label="Filter by availability"
                className="h-9 rounded-[6px] px-2.5 text-xs"
              >
                <option value="All">All Statuses</option>
                <option value="Available">Available</option>
                <option value="Doubtful">Doubtful</option>
                <option value="Injured">Injured</option>
                <option value="Unavailable">Unavailable</option>
              </select>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter player..."
                  className="h-9 w-48 rounded-[6px] pl-8 pr-2.5 text-xs"
                />
              </div>
            </div>
          </Surface>

          {loading ? (
            <div className="space-y-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-12 w-full rounded-[8px]" />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={<Users className="h-5 w-5" />}
              title={players.length === 0 ? `No ${teamCode} players yet` : 'No matching players'}
              description={
                players.length === 0
                  ? `Import your ${teamCode} Excel squad roster or add players manually to populate the directory.`
                  : 'Try clearing your role, availability, or search filter.'
              }
              action={
                players.length === 0 ? (
                  <Button variant="primary" size="sm" onClick={() => setImportOpen(true)}>
                    <Upload className="h-3.5 w-3.5" />
                    Import Squad Excel
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <Surface className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[13px]">
                  <thead className="border-b border-border-subtle bg-elevated font-mono text-[10.5px] uppercase tracking-[0.07em] text-ink-muted">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Player</th>
                      <th className="px-3 py-3 font-semibold">Role</th>
                      <th className="px-3 py-3 font-semibold">Style / Country</th>
                      <th className="px-3 py-3 font-semibold">Availability</th>
                      <th className="px-3 py-3 font-semibold text-center">Stats</th>
                      <th className="px-3 py-3 font-semibold text-right">Rating</th>
                      <th className="px-4 py-3 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle">
                    {filtered.map((p) => {
                      const hasStats = Boolean(p.has_stats || (p.stats && p.stats.length > 0) || p.evaluation?.data_status !== 'unavailable');
                      return (
                        <tr key={p.id} className="transition-control hover:bg-subtle">
                          <td className="px-4 py-3">
                            <button
                              type="button"
                              onClick={() => navigate(`/players/${p.id}`)}
                              className="group text-left"
                            >
                              <div className="flex items-center gap-2 font-semibold text-ink group-hover:text-brand-crimson">
                                <span>{p.full_name}</span>
                                {p.is_captain && <Badge tone="gold">C</Badge>}
                                {p.is_vice_captain && <Badge tone="neutral">VC</Badge>}
                                {p.is_overseas && <Badge tone="info">OS</Badge>}
                              </div>
                              {p.designation && (
                                <div className="text-[11px] text-ink-muted">{p.designation}</div>
                              )}
                            </button>
                          </td>
                          <td className="px-3 py-3">
                            <RoleBadge role={p.role} />
                          </td>
                          <td className="px-3 py-3 text-xs text-ink-secondary">
                            {p.batting_style || p.bowling_type ? (
                              <>
                                <div>{p.batting_style || p.bowling_type}</div>
                                {p.nationality && (
                                  <div className="text-[11px] text-ink-muted">{p.nationality}</div>
                                )}
                              </>
                            ) : (
                              <span className="text-ink-muted">{p.nationality || '—'}</span>
                            )}
                          </td>
                          <td className="px-3 py-3">
                            <select
                              value={p.availability_status}
                              onChange={(e) =>
                                void handleQuickAvailability(
                                  p,
                                  e.target.value as AvailabilityStatus,
                                )
                              }
                              aria-label={`Availability for ${p.full_name}`}
                              className="h-7 rounded-[6px] px-2 text-[11.5px] font-medium"
                            >
                              <option value="Available">Available</option>
                              <option value="Doubtful">Doubtful</option>
                              <option value="Injured">Injured</option>
                              <option value="Unavailable">Unavailable</option>
                            </select>
                            <div className="mt-1 hidden">
                              <AvailabilityBadge status={p.availability_status} />
                            </div>
                          </td>
                          <td className="px-3 py-3 text-center">
                            {hasStats ? (
                              <Badge tone="win">Recorded</Badge>
                            ) : (
                              <span className="inline-flex items-center rounded-[5px] border border-border-subtle bg-subtle px-2 py-0.5 text-[11px] font-medium text-ink-muted whitespace-nowrap">
                                No stats
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums text-ink">
                            {p.evaluation?.rating !== null && p.evaluation?.rating !== undefined
                              ? p.evaluation.rating.toFixed(1)
                              : '—'}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1">
                              <Button
                                variant="ghost"
                                size="sm"
                                title="Edit Stats"
                                onClick={() => setStatsTarget(p)}
                              >
                                <BarChart2 className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                title="Edit Player"
                                onClick={() => {
                                  setEditingPlayer(p);
                                  setPlayerModalOpen(true);
                                }}
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                title="Delete Player"
                                onClick={() => setDeleteTarget(p)}
                              >
                                <Trash2 className="h-3.5 w-3.5 text-status-danger" />
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Surface>
          )}
        </>
      ) : (
        <Surface className="overflow-hidden">
          {imports.length === 0 ? (
            <EmptyState
              icon={<History className="h-5 w-5" />}
              title="No import history yet"
              description="Uploaded squad rosters, stats sheets, and historical match datasets will appear here."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border-subtle bg-elevated text-ink-secondary">
                  <tr>
                    <th className="px-4 py-3 font-semibold">File</th>
                    <th className="px-3 py-3 font-semibold">Type</th>
                    <th className="px-3 py-3 font-semibold">Sheet</th>
                    <th className="px-3 py-3 font-semibold text-right">Processed</th>
                    <th className="px-3 py-3 font-semibold text-right">Inserted</th>
                    <th className="px-3 py-3 font-semibold text-right">Updated</th>
                    <th className="px-4 py-3 font-semibold text-right">Imported</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {imports.map((imp) => (
                    <tr key={imp.id} className="hover:bg-subtle">
                      <td className="px-4 py-2.5 font-medium text-ink">{imp.original_filename}</td>
                      <td className="px-3 py-2.5">
                        <Badge tone="neutral">{imp.import_type}</Badge>
                      </td>
                      <td className="px-3 py-2.5 text-ink-secondary">{imp.sheet_name || '—'}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">{imp.rows_processed}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-status-win">{imp.rows_inserted}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-status-info">{imp.rows_updated}</td>
                      <td className="px-4 py-2.5 text-right text-ink-muted">
                        {new Date(imp.imported_at).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Surface>
      )}

      <ExcelImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        defaultTab={importTab}
        teams={teams}
        defaultTeamId={primaryTeam?.id}
        onSuccess={() => {
          void loadSquad();
          void refreshAll();
        }}
      />

      <PlayerFormModal
        open={playerModalOpen}
        onClose={() => setPlayerModalOpen(false)}
        teamId={primaryTeam?.id || ''}
        player={editingPlayer}
        onSaved={() => {
          void loadSquad();
          void refreshAll();
        }}
      />

      <PlayerStatsModal
        open={Boolean(statsTarget)}
        onClose={() => setStatsTarget(null)}
        player={statsTarget}
        onSaved={() => {
          void loadSquad();
          void refreshAll();
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void handleDelete()}
        title={`Remove ${deleteTarget?.full_name}?`}
        description="This deletes the player record and any linked statistics from the squad database."
        confirmLabel="Remove Player"
      />
    </div>
  );
};
