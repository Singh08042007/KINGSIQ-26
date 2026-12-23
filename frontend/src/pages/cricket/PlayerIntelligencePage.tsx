import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  BarChart2,
  ChevronDown,
  ChevronUp,
  Columns2,
  Edit3,
  Plus,
  Search,
  Upload,
  UserCheck,
} from 'lucide-react';
import { cricketApi } from '../../api/cricketClient';
import { useCricket } from '../../context/CricketContext';
import {
  AvailabilityBadge,
  Badge,
  Button,
  EmptyState,
  Modal,
  NoticeBanner,
  ProgressBar,
  RoleBadge,
  SectionHeader,
  Skeleton,
  Surface,
} from '../../components/ui/Primitives';
import {
  BattingBowlingContributionChart,
  FormHeatmap,
  PhaseHeatmap,
  PlayerRadarChart,
  RatingGauge,
  RunsWicketsTrendChart,
  SrEconomyTrendChart,
} from '../../components/cricket/CricketCharts';
import { ExcelImportModal } from '../../components/cricket/ExcelImportModal';
import { MatchLogModal, PlayerStatsModal } from '../../components/cricket/PlayerModals';
import type { CricketPlayer } from '../../types/cricket';

export const PlayerIntelligencePage: React.FC = () => {
  const { playerId } = useParams<{ playerId: string }>();
  const navigate = useNavigate();
  const { primaryTeam, teams, refreshAll } = useCricket();

  const [players, setPlayers] = useState<CricketPlayer[]>([]);
  const [selected, setSelected] = useState<CricketPlayer | null>(null);
  const [search, setSearch] = useState('');
  const [loadingList, setLoadingList] = useState(true);
  const [loadingProfile, setLoadingProfile] = useState(false);

  const [factorsOpen, setFactorsOpen] = useState(true);
  const [statsModalOpen, setStatsModalOpen] = useState(false);
  const [logModalOpen, setLogModalOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  const [compareOpen, setCompareOpen] = useState(false);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareData, setCompareData] = useState<CricketPlayer[]>([]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoadingList(true);
      try {
        const list = await cricketApi.listPlayers({ include_eval: true });
        if (!active) return;
        setPlayers(list);
        if (!playerId && list.length > 0) {
          const pbksFirst = list.find((p) => p.team_id === primaryTeam?.id) || list[0];
          navigate(`/players/${pbksFirst.id}`, { replace: true });
        }
      } finally {
        if (active) setLoadingList(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [primaryTeam?.id]);

  const loadPlayerProfile = useCallback(async (id: string) => {
    setLoadingProfile(true);
    try {
      const data = await cricketApi.getPlayer(id);
      setSelected(data);
    } finally {
      setLoadingProfile(false);
    }
  }, []);

  useEffect(() => {
    if (playerId) void loadPlayerProfile(playerId);
  }, [playerId, loadPlayerProfile]);

  const runComparison = async () => {
    if (compareIds.length < 2) return;
    try {
      const res = await cricketApi.comparePlayers(compareIds);
      setCompareData(res.players || []);
    } catch {
      const fallback = players.filter((p) => compareIds.includes(p.id));
      setCompareData(fallback);
    }
  };

  const filteredList = players.filter((p) =>
    p.full_name.toLowerCase().includes(search.toLowerCase()),
  );

  const ev = selected?.evaluation;
  const isUnavailable = !ev || ev.data_status === 'unavailable' || ev.rating === null;
  const latestStats = selected?.stats?.[0];
  const formData = (ev?.form_trend || []).map((f, i) => ({
    label: f.opponent || f.match_date?.slice(5) || `M${i + 1}`,
    runs: f.runs ?? null,
    wickets: f.wickets ?? null,
    strike_rate: f.strike_rate ?? null,
    economy: f.economy ?? null,
    impact_score: f.impact_score ?? null,
    detail: `${f.opponent || 'Match'} · ${f.runs ?? 0} runs · ${f.wickets ?? 0} wkts`,
  }));

  const batScore = Number(ev?.all_rounder_metrics?.batting_contribution ?? ev?.batting_metrics?.batting_efficiency ?? 0);
  const bowlScore = Number(ev?.all_rounder_metrics?.bowling_contribution ?? ev?.bowling_metrics?.bowling_effectiveness ?? 0);

  return (
    <div className="grid gap-5 lg:grid-cols-12">
      {/* Left Player Selector Rail */}
      <Surface className="flex max-h-[calc(100vh-116px)] flex-col overflow-hidden lg:col-span-3">
        <div className="border-b border-border-subtle p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-ink">Squad Players</span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setCompareIds(selected ? [selected.id] : []);
                setCompareData([]);
                setCompareOpen(true);
              }}
            >
              <Columns2 className="h-3.5 w-3.5" />
              Compare
            </Button>
          </div>
          <div className="relative mt-2">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search players..."
              className="h-8 w-full rounded-[6px] pl-8 pr-2.5 text-xs"
            />
          </div>
        </div>

        <div className="flex-1 divide-y divide-border-subtle overflow-y-auto">
          {loadingList ? (
            <div className="space-y-2 p-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-11 w-full rounded-[6px]" />
              ))}
            </div>
          ) : (
            filteredList.map((p) => {
              const active = p.id === playerId;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => navigate(`/players/${p.id}`)}
                  className={`flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left transition-control ${
                    active ? 'bg-brand-crimson-soft border-l-[3px] border-l-brand-crimson' : 'hover:bg-subtle'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[13px] font-semibold text-ink truncate">
                      <span className="truncate">{p.full_name}</span>
                      {p.is_captain && <Badge tone="gold">C</Badge>}
                    </div>
                    <div className="mt-0.5 text-[11px] text-ink-muted">
                      {p.team_code ? `${p.team_code} · ` : ''}
                      {p.role}
                    </div>
                  </div>
                  <span className="font-mono text-xs font-bold tabular-nums text-ink-secondary">
                    {p.evaluation?.rating !== null && p.evaluation?.rating !== undefined
                      ? p.evaluation.rating.toFixed(0)
                      : '—'}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </Surface>

      {/* Right Full Player Intelligence Profile */}
      <div className="space-y-5 lg:col-span-9">
        {loadingProfile ? (
          <div className="space-y-4">
            <Skeleton className="h-40 w-full rounded-[10px]" />
            <Skeleton className="h-64 w-full rounded-[10px]" />
          </div>
        ) : !selected ? (
          <EmptyState
            icon={<UserCheck className="h-5 w-5" />}
            title="Select a player"
            description="Choose a squad member from the directory to inspect ratings, phase splits, match logs, and comparisons."
          />
        ) : (
          <>
            {/* Player Hero Card */}
            <Surface className="p-5">
              <div className="flex flex-wrap items-center justify-between gap-5">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <RoleBadge role={selected.role} />
                    <AvailabilityBadge status={selected.availability_status} />
                    {selected.is_captain && <Badge tone="gold">Captain</Badge>}
                    {selected.is_vice_captain && <Badge tone="neutral">Vice-Captain</Badge>}
                    {selected.is_overseas && <Badge tone="info">Overseas</Badge>}
                  </div>
                  <h1 className="mt-2 font-display text-[36px] font-bold leading-none text-ink">
                    {selected.full_name}
                  </h1>
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-secondary">
                    <span>{selected.nationality || 'Nationality not set'}</span>
                    {selected.batting_style && <span>· {selected.batting_style}</span>}
                    {selected.bowling_style && <span>· {selected.bowling_style}</span>}
                    {selected.designation &&
                      !(selected.is_captain && selected.designation.trim().toLowerCase() === 'captain') &&
                      !(selected.is_vice_captain && selected.designation.trim().toLowerCase() === 'vice-captain') && (
                        <span>· {selected.designation}</span>
                      )}
                  </div>
                  {(latestStats?.source || typeof ev?.provenance === 'string' || (typeof ev?.provenance === 'object' && ev?.provenance?.source)) && (
                    <div className="mt-2 text-[11px] font-mono text-ink-muted">
                      Source:{' '}
                      {latestStats?.source ||
                        (typeof ev?.provenance === 'string'
                          ? ev.provenance
                          : ev?.provenance?.source || 'Recorded')}{' '}
                      · Season: {latestStats?.season || (typeof ev?.provenance === 'object' ? ev.provenance?.season : undefined) || 'Overall'} · Format:{' '}
                      {latestStats?.format || (typeof ev?.provenance === 'object' ? ev.provenance?.format : undefined) || 'T20'}
                    </div>
                  )}
                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <Button
                      variant={isUnavailable ? 'secondary' : 'primary'}
                      size="sm"
                      onClick={() => setStatsModalOpen(true)}
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      {isUnavailable ? 'Enter Stats Manually' : 'Edit Stats'}
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => setLogModalOpen(true)}>
                      <Plus className="h-3.5 w-3.5" />
                      Add Match Log
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => setImportOpen(true)}>
                      <Upload className="h-3.5 w-3.5" />
                      Import Stats Excel
                    </Button>
                  </div>
                </div>

                {/* Explainable Rating Gauge */}
                <div className="flex flex-col items-center rounded-[10px] border border-border-subtle bg-elevated px-5 py-3">
                  <RatingGauge
                    value={ev?.rating}
                    label={ev?.rating_label || `${selected.role} Rating`}
                    size={122}
                  />
                  <div className="mt-1 text-[11px] font-mono text-ink-muted">
                    Coverage {ev?.data_coverage_pct ?? 0}%
                  </div>
                </div>
              </div>

              {isUnavailable && (
                <div className="mt-4">
                  <NoticeBanner tone="warning" title="Data unavailable — statistics required">
                    No recorded statistics exist for {selected.full_name} yet. KINGSIQ displays{' '}
                    <strong>Data unavailable</strong> rather than fabricating numbers.
                  </NoticeBanner>
                </div>
              )}

              {/* Expandable Explainable Factor Breakdown */}
              {ev?.rating_factors && ev.rating_factors.length > 0 && (
                <div className="mt-4 border-t border-border-subtle pt-3">
                  <button
                    type="button"
                    onClick={() => setFactorsOpen((o) => !o)}
                    className="flex w-full items-center justify-between text-xs font-semibold text-ink-secondary hover:text-ink"
                  >
                    <span>Explainable Rating Factor Breakdown ({ev.rating_factors.length})</span>
                    {factorsOpen ? (
                      <ChevronUp className="h-4 w-4" />
                    ) : (
                      <ChevronDown className="h-4 w-4" />
                    )}
                  </button>
                  {factorsOpen && (
                    <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                      {ev.rating_factors.map((f, i) => (
                        <div
                          key={`${f.factor}-${i}`}
                          className="rounded-[8px] border border-border-subtle bg-elevated p-3"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-ink">{f.factor}</span>
                            <span className="font-mono text-[11px] text-ink-muted">
                              {f.weight_pct}% weight
                            </span>
                          </div>
                          <div className="mt-2">
                            <ProgressBar value={f.score ?? 0} showLabel heightClass="h-1.5" />
                          </div>
                          {(f.raw_value !== undefined && f.raw_value !== null) || f.explanation ? (
                            <p className="mt-1.5 text-[11px] text-ink-muted">
                              {f.raw_value !== undefined && f.raw_value !== null && (
                                <span className="font-mono text-ink-secondary">
                                  Value: {String(f.raw_value)}{' '}
                                </span>
                              )}
                              {f.explanation}
                            </p>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </Surface>

            {/* Recorded Headline Metrics */}
            {latestStats && (
              <div className="grid gap-3 grid-cols-2 sm:grid-cols-4 lg:grid-cols-6">
                {[
                  { label: 'Matches', val: latestStats.matches },
                  { label: 'Runs', val: latestStats.runs },
                  { label: 'Bat Avg', val: ev?.batting_metrics?.batting_avg ?? latestStats.batting_avg },
                  { label: 'Strike Rate', val: ev?.batting_metrics?.strike_rate ?? latestStats.strike_rate },
                  { label: 'Wickets', val: latestStats.wickets },
                  { label: 'Economy', val: ev?.bowling_metrics?.economy_rate ?? latestStats.economy_rate },
                ].map((m) => (
                  <Surface key={m.label} className="p-3.5 text-center">
                    <div className="text-[11px] font-medium text-ink-muted">{m.label}</div>
                    <div className="mt-1 font-display text-[26px] font-bold leading-none tabular-nums text-ink">
                      {m.val !== null && m.val !== undefined
                        ? Number(m.val).toFixed(Number(m.val) % 1 === 0 ? 0 : 2)
                        : '—'}
                    </div>
                  </Surface>
                ))}
              </div>
            )}

            {/* Visualizations Grid (or compact unlock panel when no stats exist yet) */}
            {isUnavailable ? (
              <Surface className="p-6">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h3 className="font-display text-[22px] font-bold text-ink">
                      Unlock Player Intelligence
                    </h3>
                    <p className="mt-1 max-w-xl text-xs text-ink-secondary">
                      Record career statistics or match-by-match logs for {selected.full_name} to
                      activate explainable ratings and all performance visualizations.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button variant="primary" size="sm" onClick={() => setStatsModalOpen(true)}>
                      <Edit3 className="h-3.5 w-3.5" />
                      Enter Stats Manually
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => setImportOpen(true)}>
                      <Upload className="h-3.5 w-3.5" />
                      Import Stats Excel
                    </Button>
                  </div>
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  {[
                    'Role Radar Profile',
                    'Phase Heatmap (PP / Mid / Death)',
                    'Runs & Wickets Trend',
                    'Strike Rate & Economy',
                    'Recent Form Strip',
                  ].map((chartName) => (
                    <span
                      key={chartName}
                      className="inline-flex items-center gap-1.5 rounded-[6px] border border-border-subtle bg-elevated px-2.5 py-1 text-[11.5px] font-medium text-ink-secondary"
                    >
                      <BarChart2 className="h-3 w-3 text-ink-muted" />
                      {chartName}
                    </span>
                  ))}
                </div>
              </Surface>
            ) : (
              <>
                <div className="grid gap-5 lg:grid-cols-2">
                  <Surface className="p-5">
                    <SectionHeader title="Role Radar Profile" subtitle="0–100 normalized skill axes" />
                    <div className="mt-2">
                      <PlayerRadarChart
                        series={
                          ev?.radar?.length
                            ? [{ name: selected.full_name, points: ev.radar }]
                            : []
                        }
                      />
                    </div>
                  </Surface>

                  <Surface className="p-5">
                    <SectionHeader
                      title="Phase Heatmap"
                      subtitle="Powerplay, Middle & Death overs efficiency"
                    />
                    <div className="mt-3">
                      <PhaseHeatmap cells={ev?.phase_heatmap || []} />
                    </div>
                    {(batScore > 0 || bowlScore > 0) && (
                      <div className="mt-4 border-t border-border-subtle pt-3">
                        <div className="mb-1 text-xs font-medium text-ink-secondary">
                          Batting vs Bowling Contribution
                        </div>
                        <BattingBowlingContributionChart
                          data={[{ name: selected.full_name, batting: batScore, bowling: bowlScore }]}
                          height={145}
                        />
                      </div>
                    )}
                  </Surface>

                  <Surface className="p-5">
                    <SectionHeader
                      title="Runs & Wickets Across Matches"
                      subtitle="Logged match-by-match output"
                    />
                    <div className="mt-2">
                      <RunsWicketsTrendChart data={formData} height={240} />
                    </div>
                  </Surface>

                  <Surface className="p-5">
                    <SectionHeader
                      title="Strike Rate & Economy Trends"
                      subtitle="Pace and containment consistency"
                    />
                    <div className="mt-2">
                      <SrEconomyTrendChart data={formData} height={240} />
                    </div>
                  </Surface>
                </div>

                <Surface className="p-5">
                  <SectionHeader
                    title="Player Form Heatmap"
                    subtitle="Match impact strip derived from recorded match logs"
                  />
                  <div className="mt-3">
                    <FormHeatmap entries={formData} />
                  </div>
                </Surface>
              </>
            )}
          </>
        )}
      </div>

      {/* Player Comparison Modal */}
      <Modal
        open={compareOpen}
        onClose={() => setCompareOpen(false)}
        title="Side-by-Side Player Comparison"
        subtitle="Select 2 or 3 players to overlay role ratings and skill radar"
        maxWidthClass="max-w-4xl"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {[0, 1, 2].map((slot) => (
              <select
                key={slot}
                value={compareIds[slot] || ''}
                onChange={(e) => {
                  const next = [...compareIds];
                  next[slot] = e.target.value;
                  setCompareIds(next.filter(Boolean));
                }}
                className="h-9 min-w-[180px] rounded-[6px] px-2.5 text-xs"
              >
                <option value="">Select Player {slot + 1}...</option>
                {players.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name} ({p.role})
                  </option>
                ))}
              </select>
            ))}
            <Button
              variant="primary"
              size="sm"
              disabled={compareIds.length < 2}
              onClick={() => void runComparison()}
            >
              <BarChart2 className="h-3.5 w-3.5" />
              Compare
            </Button>
          </div>

          {compareData.length >= 2 && (
            <div className="space-y-4">
              <PlayerRadarChart
                series={compareData
                  .filter((p) => p.evaluation?.radar?.length)
                  .map((p) => ({ name: p.full_name, points: p.evaluation!.radar! }))}
                height={300}
              />
              <div className="overflow-x-auto rounded-[8px] border border-border-subtle">
                <table className="w-full text-left text-xs">
                  <thead className="bg-elevated text-ink-secondary">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Player</th>
                      <th className="px-3 py-2 font-semibold">Role</th>
                      <th className="px-3 py-2 font-semibold text-right">Rating</th>
                      <th className="px-3 py-2 font-semibold text-right">Coverage</th>
                      <th className="px-3 py-2 font-semibold text-right">Runs</th>
                      <th className="px-3 py-2 font-semibold text-right">Wickets</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle">
                    {compareData.map((p) => (
                      <tr key={p.id}>
                        <td className="px-3 py-2 font-semibold text-ink">{p.full_name}</td>
                        <td className="px-3 py-2"><RoleBadge role={p.role} /></td>
                        <td className="px-3 py-2 text-right font-mono font-bold tabular-nums">
                          {p.evaluation?.rating?.toFixed(1) ?? 'N/A'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {p.evaluation?.data_coverage_pct ?? 0}%
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {p.stats?.[0]?.runs ?? '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {p.stats?.[0]?.wickets ?? '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </Modal>

      <PlayerStatsModal
        open={statsModalOpen}
        onClose={() => setStatsModalOpen(false)}
        player={selected}
        onSaved={() => {
          if (playerId) void loadPlayerProfile(playerId);
          void refreshAll();
        }}
      />

      <MatchLogModal
        open={logModalOpen}
        onClose={() => setLogModalOpen(false)}
        player={selected}
        onSaved={() => {
          if (playerId) void loadPlayerProfile(playerId);
          void refreshAll();
        }}
      />

      <ExcelImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        defaultTab="stats"
        teams={teams}
        defaultTeamId={selected?.team_id || primaryTeam?.id}
        onSuccess={() => {
          if (playerId) void loadPlayerProfile(playerId);
          void refreshAll();
        }}
      />
    </div>
  );
};
