import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Plus,
  Swords,
  Upload,
  Users,
} from 'lucide-react';
import { cricketApi } from '../../api/cricketClient';
import { useCricket } from '../../context/CricketContext';
import { useApp } from '../../context/AppContext';
import {
  Badge,
  Button,
  EmptyState,
  Modal,
  NoticeBanner,
  RoleBadge,
  SectionHeader,
  Surface,
  Tabs,
} from '../../components/ui/Primitives';
import {
  FactorDivergingChart,
  TeamComparisonRadar,
} from '../../components/cricket/CricketCharts';
import { ExcelImportModal } from '../../components/cricket/ExcelImportModal';
import { PlayerFormModal } from '../../components/cricket/PlayerModals';
import type {
  CricketPlayer,
  SquadCombination,
  TeamComparisonReport,
} from '../../types/cricket';

export const OpponentAnalysisPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const { teams, primaryTeam, teamCode, refreshTeams } = useCricket();
  const { pushToast } = useApp();

  const opponentTeams = teams.filter((t) => !t.is_primary && t.id !== primaryTeam?.id);
  const [selectedTeamId, setSelectedTeamId] = useState<string>('');
  const [tab, setTab] = useState<'compare' | 'squad'>('compare');

  const [pbksSquads, setPbksSquads] = useState<SquadCombination[]>([]);
  const [pbksSquadId, setPbksSquadId] = useState<string>('');
  const [oppPlayers, setOppPlayers] = useState<CricketPlayer[]>([]);
  const [oppXiIds, setOppXiIds] = useState<string[]>([]);

  const [report, setReport] = useState<TeamComparisonReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [addTeamOpen, setAddTeamOpen] = useState(false);
  const [newTeamName, setNewTeamName] = useState('');
  const [newTeamCode, setNewTeamCode] = useState('');
  const [newTeamVenue, setNewTeamVenue] = useState('');

  const [importOpen, setImportOpen] = useState(false);
  const [playerModalOpen, setPlayerModalOpen] = useState(false);

  useEffect(() => {
    const paramTeam = searchParams.get('team');
    if (paramTeam) setSelectedTeamId(paramTeam);
    else if (!selectedTeamId && opponentTeams.length > 0) setSelectedTeamId(opponentTeams[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opponentTeams.length, searchParams]);

  const loadContext = useCallback(async () => {
    if (primaryTeam?.id) {
      const sqs = await cricketApi.listSquads(primaryTeam.id).catch(() => []);
      setPbksSquads(sqs);
      if (sqs.length > 0 && !pbksSquadId) setPbksSquadId(sqs[0].id);
    }
    if (selectedTeamId) {
      const pls = await cricketApi.listPlayers({ team_id: selectedTeamId, include_eval: true }).catch(() => []);
      setOppPlayers(pls);
      setOppXiIds(pls.slice(0, 11).map((p) => p.id));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [primaryTeam?.id, selectedTeamId]);

  useEffect(() => {
    void loadContext();
  }, [loadContext]);

  const selectedTeam = opponentTeams.find((t) => t.id === selectedTeamId);

  const handleRunCompare = async () => {
    if (!selectedTeamId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await cricketApi.compareTeams({
        pbks_squad_id: pbksSquadId || undefined,
        opponent_team_id: selectedTeamId,
        opponent_player_ids: oppXiIds.length > 0 ? oppXiIds : undefined,
      });
      setReport(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Comparison failed');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTeamName.trim() || !newTeamCode.trim()) return;
    try {
      const created = await cricketApi.createTeam({
        name: newTeamName.trim(),
        code: newTeamCode.trim().toUpperCase(),
        home_venue: newTeamVenue.trim() || undefined,
      });
      pushToast({ tone: 'success', title: `Added ${created.name}` });
      setAddTeamOpen(false);
      setNewTeamName('');
      setNewTeamCode('');
      setNewTeamVenue('');
      await refreshTeams();
      setSelectedTeamId(created.id);
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Failed to add team',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const toggleOppXi = (id: string) => {
    setOppXiIds((prev) =>
      prev.includes(id)
        ? prev.filter((x) => x !== id)
        : prev.length < 11
          ? [...prev, id]
          : prev,
    );
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Opponent Analysis & Head-to-Head"
        subtitle={`Compare ${teamCode} Playing XIs against any IPL or custom franchise`}
        action={
          <>
            <Button variant="secondary" size="sm" onClick={() => setAddTeamOpen(true)}>
              <Plus className="h-3.5 w-3.5" />
              Add Custom Team
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setImportOpen(true)}>
              <Upload className="h-3.5 w-3.5 text-brand-crimson" />
              Import Opponent Excel
            </Button>
          </>
        }
      />

      {/* Team Selector Strip */}
      <div className="flex flex-wrap gap-2">
        {opponentTeams.map((t) => {
          const active = t.id === selectedTeamId;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setSelectedTeamId(t.id);
                setReport(null);
              }}
              className={`inline-flex items-center gap-2 rounded-[8px] border px-3 py-2 text-xs font-semibold transition-control ${
                active
                  ? 'border-brand-crimson bg-brand-crimson-soft text-ink'
                  : 'border-border-subtle bg-surface text-ink-secondary hover:border-border-strong hover:text-ink'
              }`}
            >
              <span className="font-mono text-brand-crimson">{t.code}</span>
              <span className="hidden sm:inline">{t.short_name || t.name}</span>
              <span className="rounded bg-elevated px-1.5 py-0 font-mono text-[10px] text-ink-muted">
                {t.player_count ?? 0}
              </span>
            </button>
          );
        })}
      </div>

      <Tabs
        items={[
          { id: 'compare', label: 'Head-to-Head Comparison', icon: <Swords className="h-3.5 w-3.5" /> },
          { id: 'squad', label: `${selectedTeam?.code || 'Opponent'} Squad`, count: oppPlayers.length, icon: <Users className="h-3.5 w-3.5" /> },
        ]}
        activeId={tab}
        onChange={(id) => setTab(id as 'compare' | 'squad')}
      />

      {tab === 'compare' ? (
        <div className="space-y-5">
          {/* Controls */}
          <Surface className="flex flex-wrap items-end gap-3 p-4">
            <label className="block min-w-[220px] flex-1 text-xs">
              <span className="mb-1 block font-medium text-ink-secondary">{teamCode} Saved XI</span>
              <select
                value={pbksSquadId}
                onChange={(e) => setPbksSquadId(e.target.value)}
                className="h-9 w-full rounded-[6px] px-3 text-xs"
              >
                <option value="">All Available {teamCode} Players</option>
                {pbksSquads.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.player_ids?.length ?? 0} players)
                  </option>
                ))}
              </select>
            </label>
            <div className="pb-2 text-xs font-semibold text-ink-muted">vs</div>
            <div className="min-w-[200px] flex-1 rounded-[7px] border border-border-subtle bg-elevated px-3 py-2 text-xs">
              <div className="text-ink-muted">Opponent Selection</div>
              <div className="font-semibold text-ink">
                {selectedTeam?.name || 'Select team'} ({oppXiIds.length} XI selected)
              </div>
            </div>
            <Button
              variant="primary"
              disabled={!selectedTeamId || busy}
              onClick={() => void handleRunCompare()}
            >
              <Swords className="h-4 w-4" />
              {busy ? 'Comparing...' : 'Run Comparison'}
            </Button>
          </Surface>

          {error && <NoticeBanner tone="error">{error}</NoticeBanner>}

          {!report ? (
            <EmptyState
              icon={<Swords className="h-5 w-5" />}
              title={`Compare ${teamCode} vs ${selectedTeam?.code || 'Opponent'}`}
              description="Run a 10-axis Head-to-Head evaluation across batting, bowling, powerplay, death overs, spin, pace, and squad depth. Missing stats are flagged honestly."
              action={
                <Button variant="primary" size="sm" onClick={() => void handleRunCompare()}>
                  Generate Comparison Report
                </Button>
              }
            />
          ) : (
            <div className="space-y-5">
              {/* Top Summary Cards */}
              <div className="grid gap-4 sm:grid-cols-3">
                <Surface className="p-4 border-l-[3px] border-l-brand-crimson">
                  <div className="text-xs text-ink-muted">{teamCode} Overall Score</div>
                  <div className="mt-1 font-display text-3xl font-bold tabular-nums text-ink">
                    {report.pbks_overall_score !== null && report.pbks_overall_score !== undefined
                      ? report.pbks_overall_score.toFixed(1)
                      : 'N/A'}
                  </div>
                  <div className="text-[11px] text-ink-muted">
                    Coverage: {report.data_coverage?.pbks_pct?.toFixed(0) ?? 0}%
                  </div>
                </Surface>
                <Surface className="p-4 border-l-[3px] border-l-status-info">
                  <div className="text-xs text-ink-muted">
                    {selectedTeam?.code || 'Opponent'} Overall Score
                  </div>
                  <div className="mt-1 font-display text-3xl font-bold tabular-nums text-ink">
                    {report.opponent_overall_score !== null && report.opponent_overall_score !== undefined
                      ? report.opponent_overall_score.toFixed(1)
                      : 'N/A'}
                  </div>
                  <div className="text-[11px] text-ink-muted">
                    Coverage: {report.data_coverage?.opponent_pct?.toFixed(0) ?? 0}%
                  </div>
                </Surface>
                <Surface className="p-4">
                  <div className="text-xs text-ink-muted">Recorded H2H History</div>
                  {report.h2h_records && report.h2h_records.total_matches > 0 ? (
                    <div className="mt-1 font-display text-2xl font-bold tabular-nums text-ink">
                      {teamCode} {report.h2h_records.pbks_wins} – {report.h2h_records.opponent_wins}{' '}
                      {selectedTeam?.code}
                    </div>
                  ) : (
                    <div className="mt-1 text-sm font-semibold text-ink-secondary">
                      No historical H2H records yet
                    </div>
                  )}
                  <div className="text-[11px] text-ink-muted">
                    {report.h2h_records?.total_matches
                      ? `${report.h2h_records.total_matches} recorded matches`
                      : 'Import historical matches in Settings'}
                  </div>
                </Surface>
              </div>

              {/* Dual Radar + Diverging Bar */}
              <div className="grid gap-5 lg:grid-cols-2">
                <Surface className="p-5">
                  <SectionHeader
                    title="10-Axis Team Strength Radar"
                    subtitle={`${teamCode} vs ${selectedTeam?.code || 'Opponent'}`}
                  />
                  <div className="mt-2">
                    <TeamComparisonRadar
                      axes={report.axes || []}
                      primaryCode={teamCode}
                      opponentCode={selectedTeam?.code || 'OPP'}
                    />
                  </div>
                </Surface>

                <Surface className="p-5">
                  <SectionHeader
                    title={`${teamCode} Advantage Delta`}
                    subtitle={`Positive favours ${teamCode} · Negative favours Opponent`}
                  />
                  <div className="mt-2">
                    <FactorDivergingChart
                      primaryCode={teamCode}
                      data={(report.axes || []).map((a) => ({
                        label: a.axis,
                        value:
                          a.diff !== null && a.diff !== undefined
                            ? Number(a.diff.toFixed(1))
                            : Number(((a.pbks ?? 0) - (a.opponent ?? 0)).toFixed(1)),
                      }))}
                      height={310}
                    />
                  </div>
                </Surface>
              </div>

              {/* Key Matchups & Tactical Notes */}
              <div className="grid gap-5 lg:grid-cols-2">
                <Surface className="p-5">
                  <SectionHeader title="Key Player Matchups" />
                  {report.key_matchups && report.key_matchups.length > 0 ? (
                    <div className="mt-3 space-y-2.5">
                      {report.key_matchups.map((m, i) => (
                        <div
                          key={i}
                          className="rounded-[8px] border border-border-subtle bg-elevated p-3 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2 font-semibold text-ink">
                            <span>{m.title || `${m.pbks_player} vs ${m.opponent_player}`}</span>
                            {m.edge && (
                              <Badge tone={m.edge === 'PBKS' ? 'crimson' : 'info'}>
                                {m.edge === 'PBKS' ? teamCode : m.edge}
                              </Badge>
                            )}
                          </div>
                          {m.detail && <p className="mt-1 text-ink-secondary">{m.detail}</p>}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-3 text-xs text-ink-muted">
                      Import player stats for both teams to surface key matchups.
                    </p>
                  )}
                </Surface>

                <Surface className="p-5">
                  <SectionHeader title="Tactical Weaknesses & Edges" />
                  <div className="mt-3 space-y-2 text-xs text-ink-secondary">
                    {(report.tactical_weaknesses || []).length === 0 ? (
                      <p className="text-ink-muted">No tactical weaknesses detected with current data coverage.</p>
                    ) : (
                      <ul className="list-disc pl-4 space-y-1">
                        {report.tactical_weaknesses?.map((w, i) => (
                          <li key={i}>{w}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                </Surface>
              </div>
            </div>
          )}
        </div>
      ) : (
        <Surface className="p-5 space-y-4">
          <SectionHeader
            title={`${selectedTeam?.name || 'Opponent'} Squad`}
            subtitle="Toggle up to 11 players to include in the comparison Playing XI"
            action={
              <Button variant="primary" size="sm" onClick={() => setPlayerModalOpen(true)}>
                <Plus className="h-3.5 w-3.5" />
                Add Opponent Player
              </Button>
            }
          />
          {oppPlayers.length === 0 ? (
            <EmptyState
              icon={<Users className="h-5 w-5" />}
              title={`No players loaded for ${selectedTeam?.code || 'opponent'}`}
              description="Import an Excel roster or add players manually to compare Playing XIs."
              action={
                <Button variant="primary" size="sm" onClick={() => setImportOpen(true)}>
                  <Upload className="h-3.5 w-3.5" />
                  Import Excel
                </Button>
              }
            />
          ) : (
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {oppPlayers.map((p) => {
                const active = oppXiIds.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => toggleOppXi(p.id)}
                    className={`flex items-center justify-between gap-2 rounded-[8px] border p-3 text-left transition-control ${
                      active
                        ? 'border-status-info bg-status-info-soft'
                        : 'border-border-subtle bg-elevated hover:border-border-strong'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-ink">{p.full_name}</div>
                      <div className="mt-1"><RoleBadge role={p.role} className="text-[10px]" /></div>
                    </div>
                    <Badge tone={active ? 'info' : 'neutral'}>{active ? 'XI' : 'Add'}</Badge>
                  </button>
                );
              })}
            </div>
          )}
        </Surface>
      )}

      {/* Add Custom Team Modal */}
      <Modal
        open={addTeamOpen}
        onClose={() => setAddTeamOpen(false)}
        title="Add Custom Opponent Team"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleCreateTeam} className="space-y-3">
          <label className="block text-xs">
            <span className="mb-1 block font-medium text-ink-secondary">Team Name *</span>
            <input
              type="text"
              value={newTeamName}
              onChange={(e) => setNewTeamName(e.target.value)}
              className="h-9 w-full rounded-[6px] px-3 text-sm"
              required
            />
          </label>
          <label className="block text-xs">
            <span className="mb-1 block font-medium text-ink-secondary">Short Code *</span>
            <input
              type="text"
              value={newTeamCode}
              onChange={(e) => setNewTeamCode(e.target.value)}
              placeholder="e.g., AUS"
              maxLength={6}
              className="h-9 w-full rounded-[6px] px-3 text-sm font-mono uppercase"
              required
            />
          </label>
          <label className="block text-xs">
            <span className="mb-1 block font-medium text-ink-secondary">Home Venue</span>
            <input
              type="text"
              value={newTeamVenue}
              onChange={(e) => setNewTeamVenue(e.target.value)}
              className="h-9 w-full rounded-[6px] px-3 text-sm"
            />
          </label>
          <div className="flex justify-end gap-2 pt-3">
            <Button variant="secondary" onClick={() => setAddTeamOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary">Create Team</Button>
          </div>
        </form>
      </Modal>

      <ExcelImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        defaultTab="master"
        teams={teams}
        defaultTeamId={selectedTeamId}
        onSuccess={() => {
          void loadContext();
          void refreshTeams();
        }}
      />

      <PlayerFormModal
        open={playerModalOpen}
        onClose={() => setPlayerModalOpen(false)}
        teamId={selectedTeamId}
        onSaved={() => {
          void loadContext();
          void refreshTeams();
        }}
      />
    </div>
  );
};
