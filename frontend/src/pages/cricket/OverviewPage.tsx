import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  BookOpen,
  ClipboardList,
  Database,
  ExternalLink,
  Play,
  PlayCircle,
  Send,
  Sparkles,
  Upload,
  Users,
} from 'lucide-react';
import { KingsIqEmblem } from '../../components/brand/KingsIqEmblem';
import { useCricket } from '../../context/CricketContext';
import { cricketApi } from '../../api/cricketClient';
import {
  Badge,
  Button,
  EmptyState,
  KpiCard,
  NoticeBanner,
  RoleBadge,
  SectionHeader,
  Skeleton,
  StatusBadge,
  Surface,
  WinProbSplitBar,
} from '../../components/ui/Primitives';
import {
  RoleBreakdownChart,
  WinProbTimelineChart,
} from '../../components/cricket/CricketCharts';
import { ExcelImportModal } from '../../components/cricket/ExcelImportModal';

export const OverviewPage: React.FC = () => {
  const navigate = useNavigate();
  const { dashboard, teams, primaryTeam, teamName, teamCode, teamLogoUrl, loading, error, refreshAll } = useCricket();
  const [importOpen, setImportOpen] = useState(false);
  const [importTab, setImportTab] = useState<'master' | 'squad' | 'stats'>('master');

  const [aiQuestion, setAiQuestion] = useState('');
  const [aiReply, setAiReply] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [captainName, setCaptainName] = useState<string | null>(null);

  useEffect(() => {
    if (!primaryTeam?.id) return;
    let active = true;
    cricketApi
      .listPlayers({ team_id: primaryTeam.id, include_eval: false })
      .then((list) => {
        if (!active) return;
        const cap = list.find((p) => p.is_captain);
        setCaptainName(cap ? cap.full_name : null);
      })
      .catch(() => null);
    return () => {
      active = false;
    };
  }, [primaryTeam?.id]);

  const summary = dashboard?.squad_summary;
  const activeMatch = dashboard?.active_match || dashboard?.latest_match;
  const activeInn =
    activeMatch?.innings?.find((i) => i.innings_number === (activeMatch.current_innings || 1)) ||
    activeMatch?.innings?.[activeMatch.innings.length - 1];
  const latestProb =
    activeMatch?.latest_prediction?.pbks_win_prob ??
    dashboard?.latest_prediction?.pbks_win_prob ??
    null;

  const topPlayers = (dashboard?.top_players || []).filter(
    (p) => p.evaluation?.rating !== null && p.evaluation?.rating !== undefined,
  );

  const handleQuickAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = aiQuestion.trim();
    if (!q) return;
    setAiBusy(true);
    try {
      const res = await cricketApi.askCricketAi({
        question: q,
        match_id: activeMatch?.id || null,
      });
      setAiReply(res.answer);
    } catch (err) {
      setAiReply(err instanceof Error ? err.message : 'Unable to query Cricket Analyst.');
    } finally {
      setAiBusy(false);
    }
  };

  if (loading && !dashboard) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-24 w-full rounded-[10px]" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Skeleton className="h-28 rounded-[10px]" />
          <Skeleton className="h-28 rounded-[10px]" />
          <Skeleton className="h-28 rounded-[10px]" />
          <Skeleton className="h-28 rounded-[10px]" />
        </div>
        <div className="grid gap-5 lg:grid-cols-3">
          <Skeleton className="h-72 lg:col-span-2 rounded-[10px]" />
          <Skeleton className="h-72 rounded-[10px]" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error && (
        <NoticeBanner tone="warning" title="Live cricket feed notice">
          {error}
        </NoticeBanner>
      )}

      {/* Command Header */}
      <div className="pbks-hero-card rounded-[12px] p-5 lg:p-6">
        <div
          className="pointer-events-none absolute -right-4 top-1/2 -translate-y-1/2 opacity-[0.06] dark:opacity-[0.08]"
          aria-hidden="true"
        >
          <KingsIqEmblem size={220} logoUrl={teamLogoUrl} teamName={teamName} className="drop-shadow-none" />
        </div>
        <div className="relative z-10 grid gap-5 lg:grid-cols-[1fr_auto] lg:items-center">
          <div className="flex items-start gap-4">
            <div className="hidden pt-0.5 sm:block">
              <KingsIqEmblem size={60} logoUrl={teamLogoUrl} teamName={teamName} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.09em] text-brand-gold">
                  {teamName} · Season Operations
                </span>
                {primaryTeam?.home_venue && (
                  <span className="text-xs text-ink-muted">· {primaryTeam.home_venue}</span>
                )}
              </div>
              <h1 className="mt-1 font-display text-[32px] font-bold uppercase leading-[1.02] tracking-tight text-ink sm:text-[40px]">
                Squad Intelligence &amp; Matchday Command
              </h1>
              <p className="mt-1.5 text-[13px] text-ink-secondary">
                {summary?.total_players
                  ? `${summary.total_players} squad players loaded · ${summary.players_with_stats} with recorded statistics (${summary.stat_coverage_pct.toFixed(0)}% coverage)`
                  : `No ${teamCode} squad loaded yet — import your Master Team Excel workbook to unlock full analytics.`}
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <Button
                  variant="primary"
                  onClick={() => {
                    setImportTab('master');
                    setImportOpen(true);
                  }}
                >
                  <Upload className="h-4 w-4" />
                  Import Master Excel
                </Button>
                <Button variant="secondary" onClick={() => navigate('/squad-builder')}>
                  <ClipboardList className="h-4 w-4" />
                  Build Playing XI
                </Button>
                <Button variant="secondary" onClick={() => navigate('/match-centre')}>
                  <Play className="h-4 w-4" />
                  Open Match Centre
                </Button>
              </div>
            </div>
          </div>

          {/* Right PBKS Franchise Pulse Panel (Stitch 3-column telemetry grid) */}
          <div className="rounded-[10px] border border-border-subtle bg-elevated px-4 py-3.5 lg:min-w-[300px]">
            <div className="grid grid-cols-3 gap-3 border-b border-border-subtle pb-3">
              <div>
                <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.07em] text-ink-muted">
                  Captain
                </div>
                <div className="mt-1 truncate text-xs font-bold text-brand-gold" title={captainName || ''}>
                  {captainName ? captainName.split(' ').slice(-1)[0] : '—'}
                </div>
                <div className="text-[10.5px] text-ink-muted">Skipper</div>
              </div>
              <div>
                <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.07em] text-ink-muted">
                  Fit Roster
                </div>
                <div className="mt-1 font-display text-[20px] font-bold leading-none tabular-nums text-ink">
                  {summary ? `${summary.available_players}/${summary.total_players}` : '0/0'}
                </div>
                <div className="mt-0.5 text-[10.5px] text-ink-muted">Active</div>
              </div>
              <div>
                <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.07em] text-ink-muted">
                  Stats Sync
                </div>
                <div className="mt-1 font-display text-[20px] font-bold leading-none tabular-nums text-status-info">
                  {(summary?.stat_coverage_pct ?? 0).toFixed(0)}%
                </div>
                <div className="mt-0.5 text-[10.5px] text-ink-muted">Coverage</div>
              </div>
            </div>
            <div className="mt-2.5 grid grid-cols-4 gap-1.5 text-center">
              {[
                { label: 'BAT', count: summary?.role_counts?.Batter ?? 0 },
                { label: 'WK', count: summary?.role_counts?.['Wicket-Keeper'] ?? 0 },
                { label: 'AR', count: summary?.role_counts?.['All-Rounder'] ?? 0 },
                { label: 'BOWL', count: summary?.role_counts?.Bowler ?? 0 },
              ].map((r) => (
                <div key={r.label} className="rounded-[6px] border border-border-subtle bg-surface px-1.5 py-1.5">
                  <div className="font-mono text-xs font-bold tabular-nums text-ink">{r.count}</div>
                  <div className="text-[10px] font-medium text-ink-muted">{r.label}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Broadcast KPI Row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Squad Strength"
          value={
            summary
              ? `${summary.available_players}/${summary.total_players}`
              : '0/0'
          }
          subtext={
            summary?.injured_players
              ? `${summary.injured_players} injured · ${summary.doubtful_players} doubtful`
              : 'All loaded players available'
          }
          icon={<Users className="h-4 w-4" />}
          accent="crimson"
        />
        <KpiCard
          label="Stats Coverage"
          value={`${summary?.stat_coverage_pct?.toFixed(0) ?? 0}%`}
          subtext={`${summary?.players_with_stats ?? 0} of ${summary?.total_players ?? 0} players recorded`}
          icon={<Database className="h-4 w-4" />}
          accent={
            (summary?.stat_coverage_pct ?? 0) >= 75
              ? 'win'
              : (summary?.stat_coverage_pct ?? 0) > 0
                ? 'warn'
                : 'neutral'
          }
        />
        <KpiCard
          label="Saved Playing XIs"
          value={dashboard?.saved_squads_count ?? 0}
          subtext="Validated combinations saved"
          icon={<ClipboardList className="h-4 w-4" />}
          accent="info"
        />
        <KpiCard
          label={`${teamCode} Win Probability`}
          value={latestProb !== null ? `${Number(latestProb).toFixed(1)}%` : 'No match yet'}
          subtext={
            activeMatch
              ? `${activeMatch.opponent_code ? `vs ${activeMatch.opponent_code}` : activeMatch.name} (${activeMatch.status})`
              : 'Start a prediction or match'
          }
          icon={<Activity className="h-4 w-4" />}
          accent={latestProb !== null ? (latestProb >= 50 ? 'win' : 'warn') : 'neutral'}
        />
      </div>

      {/* Main Split: Active Match + Squad Role Breakdown */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        {/* Active / Latest Match Card */}
        <Surface className="flex flex-col justify-between p-5 xl:col-span-2">
          <div>
            <SectionHeader
              title={activeMatch ? activeMatch.name : 'Live & Upcoming Match'}
              subtitle={
                activeMatch
                  ? `${activeMatch.venue || 'Venue TBD'} · ${activeMatch.pitch_type || 'Balanced'} Pitch · ${activeMatch.format || 'T20'}`
                  : 'Create a match in Match Centre to track live scores & ball-by-ball win probability'
              }
              action={
                activeMatch ? <StatusBadge status={activeMatch.status} /> : undefined
              }
            />

            {activeMatch ? (
              <div className="mt-5 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-4 rounded-[9px] border border-border-subtle bg-elevated px-4 py-3.5">
                  <div>
                    <div className="text-xs font-medium text-ink-muted">Matchup</div>
                    <div className="mt-0.5 font-display text-[26px] font-bold leading-none text-ink">
                      {teamCode} <span className="text-ink-muted">vs</span>{' '}
                      {activeMatch.opponent_code || activeMatch.opponent_name || 'Opponent'}
                    </div>
                  </div>
                  {activeInn ? (
                    <div className="text-right">
                      <div className="text-xs font-medium text-ink-muted">
                        Innings {activeInn.innings_number} Score
                      </div>
                      <div className="mt-0.5 font-display text-[32px] font-bold leading-none tabular-nums text-ink">
                        {activeInn.total_runs}/{activeInn.wickets}
                        <span className="ml-2 font-mono text-sm font-medium text-ink-secondary">
                          ({activeInn.overs}.{activeInn.balls} ov)
                        </span>
                      </div>
                    </div>
                  ) : (
                    <Badge tone="neutral">Pre-Match Ready</Badge>
                  )}
                </div>

                {latestProb !== null && (
                  <WinProbSplitBar
                    pbksProb={Number(latestProb)}
                    primaryCode={teamCode}
                    opponentCode={activeMatch.opponent_code || 'OPP'}
                    heightClass="h-3"
                  />
                )}

                {dashboard?.win_prob_trend && dashboard.win_prob_trend.length > 0 && (
                  <div>
                    <div className="mb-2 text-xs font-medium text-ink-secondary">
                      Recent Win-Probability Momentum
                    </div>
                    <WinProbTimelineChart
                      history={dashboard.win_prob_trend}
                      primaryCode={teamCode}
                      opponentCode={activeMatch.opponent_code || 'OPP'}
                      height={190}
                    />
                  </div>
                )}
              </div>
            ) : (
              <div className="mt-5">
                <EmptyState
                  icon={<Activity className="h-5 w-5" />}
                  title="No active match yet"
                  description="Start a pre-match prediction or open a live match session to track ball-by-ball win probabilities, run rates, and tactical intelligence."
                  action={
                    <>
                      <Button variant="primary" size="sm" onClick={() => navigate('/match-centre')}>
                        Create Match
                      </Button>
                      <Button variant="secondary" size="sm" onClick={() => navigate('/predictions')}>
                        Pre-Match Predictor
                      </Button>
                    </>
                  }
                />
              </div>
            )}
          </div>

          {activeMatch && (
            <div className="mt-5 flex justify-end">
              <Button
                variant="primary"
                size="sm"
                onClick={() => navigate(`/match-centre?match=${encodeURIComponent(activeMatch.id)}`)}
              >
                Open in Match Centre
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          )}
        </Surface>

        {/* Role Breakdown */}
        <Surface className="p-5">
          <SectionHeader
            title="Squad Role Balance"
            subtitle={`Live breakdown from ${teamCode} database`}
          />
          <div className="mt-3">
            <RoleBreakdownChart roleCounts={summary?.role_counts || {}} height={200} showLegend={false} />
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {[
              { role: 'Batter', label: 'Batter', color: 'var(--brand-crimson)' },
              { role: 'Wicket-Keeper', label: 'Keeper (WK)', color: 'var(--status-info)' },
              { role: 'All-Rounder', label: 'All-Rounder', color: 'var(--status-warn)' },
              { role: 'Bowler', label: 'Bowler', color: 'var(--status-win)' },
            ].map((item) => (
              <div
                key={item.role}
                className="flex items-center justify-between gap-2 rounded-[7px] border border-border-subtle bg-elevated px-3 py-2 text-xs"
              >
                <span className="flex min-w-0 items-center gap-2 text-ink-secondary">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: item.color }}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                <span className="font-mono font-bold tabular-nums text-ink">
                  {summary?.role_counts?.[item.role] ?? 0}
                </span>
              </div>
            ))}
          </div>
        </Surface>
      </div>

      {/* Bottom Split: Top Rated Players + Quick AI Cricket Analyst */}
      <div className="grid gap-5 lg:grid-cols-3">
        <Surface className="p-5 lg:col-span-2">
          <SectionHeader
            title={`Top Rated ${teamCode} Players`}
            subtitle="Explainable role-specific ratings computed strictly from recorded statistics"
            action={
              <Button variant="ghost" size="sm" onClick={() => navigate('/players')}>
                View All
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            }
          />
          {topPlayers.length === 0 ? (
            <div className="mt-4">
              <EmptyState
                icon={<Upload className="h-5 w-5" />}
                title="Player statistics not imported yet"
                description={`KINGSIQ never fabricates ratings. Import a ${teamCode} player stats Excel sheet or enter statistics manually on any player profile to unlock leaderboards and predictions.`}
                action={
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      setImportTab('stats');
                      setImportOpen(true);
                    }}
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Import Player Stats
                  </Button>
                }
              />
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border-subtle font-mono text-[10.5px] uppercase tracking-[0.07em] text-ink-muted">
                    <th className="py-2 pl-1 pr-3 font-semibold">Rank</th>
                    <th className="px-2 py-2 font-semibold">Player</th>
                    <th className="px-2 py-2 font-semibold">Role</th>
                    <th className="px-2 py-2 text-right font-semibold">IQ Rating</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {topPlayers.slice(0, 6).map((p, idx) => {
                    const rating = Number(p.evaluation?.rating ?? 0);
                    const pct = Math.max(0, Math.min(100, rating));
                    const rankClass =
                      idx === 0
                        ? 'bg-brand-gold text-[#1f1700]'
                        : idx === 1
                          ? 'bg-subtle text-ink border border-border-strong'
                          : idx === 2
                            ? 'bg-brand-crimson-soft text-brand-crimson border border-brand-crimson-border'
                            : 'bg-elevated text-ink-muted border border-border-subtle';
                    const barColor =
                      idx === 0
                        ? 'var(--brand-gold)'
                        : idx === 1
                          ? 'var(--brand-crimson)'
                          : idx === 2
                            ? 'var(--status-win)'
                            : 'var(--status-info)';
                    return (
                      <tr
                        key={p.id}
                        onClick={() => navigate(`/players/${p.id}`)}
                        className="cursor-pointer transition-control hover:bg-subtle"
                      >
                        <td className="py-2.5 pl-1 pr-3">
                          <span
                            className={`inline-flex h-6 w-6 items-center justify-center rounded-full font-mono text-[11px] font-bold tabular-nums ${rankClass}`}
                          >
                            {idx + 1}
                          </span>
                        </td>
                        <td className="px-2 py-2.5">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-ink">{p.full_name}</span>
                            {p.is_captain && <Badge tone="gold">C</Badge>}
                          </div>
                        </td>
                        <td className="px-2 py-2.5">
                          <RoleBadge role={p.role} />
                        </td>
                        <td className="px-2 py-2.5">
                          <div className="flex items-center justify-end gap-2.5">
                            <div className="hidden h-1.5 w-20 overflow-hidden rounded-full bg-subtle sm:block">
                              <div
                                className="h-full rounded-full"
                                style={{ width: `${pct}%`, backgroundColor: barColor }}
                              />
                            </div>
                            <span className="w-10 text-right font-mono text-xs font-bold tabular-nums text-ink">
                              {rating.toFixed(1)}
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Surface>

        {/* Quick AI Analyst Widget */}
        <Surface className="flex flex-col justify-between gap-3 p-5">
          <div>
            <SectionHeader
              eyebrow="Gemini Assistant"
              title="Quick AI Cricket Analyst"
              subtitle="Ask about squad form, XIs, or match odds"
            />
            <div className="mt-3 space-y-1.5">
              {!aiReply ? (
                [
                  `Summarize the current ${teamCode} squad composition`,
                  'Which roles need statistical coverage?',
                  'Who is available for the Playing XI?',
                ].map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => setAiQuestion(prompt)}
                    className="block w-full rounded-[7px] border border-border-subtle bg-elevated px-3 py-2 text-left text-xs text-ink-secondary transition-control hover:border-brand-crimson-border hover:text-ink"
                  >
                    {prompt}
                  </button>
                ))
              ) : (
                <div className="max-h-44 overflow-y-auto rounded-[8px] border border-border-subtle bg-elevated p-3 text-xs leading-relaxed text-ink">
                  {aiReply}
                </div>
              )}
            </div>
          </div>
          <div>
            <form onSubmit={handleQuickAsk} className="flex items-center gap-2">
              <input
                type="text"
                value={aiQuestion}
                onChange={(e) => setAiQuestion(e.target.value)}
                placeholder="Ask KINGSIQ Analyst..."
                className="h-9 flex-1 rounded-[7px] px-3 text-xs"
              />
              <Button type="submit" variant="primary" size="md" disabled={aiBusy || !aiQuestion.trim()}>
                {aiBusy ? <Sparkles className="h-3.5 w-3.5" /> : <Send className="h-3.5 w-3.5" />}
              </Button>
            </form>
            <div className="mt-2 text-right">
              <button
                type="button"
                onClick={() => navigate('/analytics?tab=ai')}
                className="text-[11.5px] font-medium text-brand-crimson hover:underline"
              >
                Open full analyst chat →
              </button>
            </div>
          </div>
        </Surface>
      </div>

      {/* How to Use KINGSIQ — Video Walkthrough Section */}
      <Surface className="p-5 lg:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-[7px] border border-brand-crimson-border bg-brand-crimson-soft text-brand-crimson">
              <PlayCircle className="h-4 w-4" />
            </span>
            <div>
              <h2 className="font-display text-xl font-bold leading-none text-ink">
                How to Use KINGSIQ
              </h2>
              <p className="mt-0.5 text-xs text-ink-secondary">
                Watch the quick walkthrough video to get started in minutes
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href="https://youtu.be/0Hd-6dG-z0k"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-border-strong bg-elevated px-3 text-xs font-medium text-ink transition-control hover:border-brand-crimson hover:text-brand-crimson"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Watch on YouTube
            </a>
            <Button variant="secondary" size="sm" onClick={() => navigate('/how-to-use')}>
              <BookOpen className="h-3.5 w-3.5" />
              Open Full Guide
            </Button>
          </div>
        </div>

        <div className="grid items-center gap-5 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <div className="relative aspect-video w-full overflow-hidden rounded-[10px] border border-border-strong bg-black shadow-elevated">
              <iframe
                className="h-full w-full"
                src="https://www.youtube.com/embed/0Hd-6dG-z0k?si=XSxMFByJ9Uhb3HUA"
                title="YouTube video player"
                frameBorder={0}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                referrerPolicy="strict-origin-when-cross-origin"
                allowFullScreen
              />
            </div>
          </div>

          <div className="space-y-3 lg:col-span-5">
            {[
              {
                num: '01',
                title: 'Configure Team & Credentials',
                desc: `Set your team name/logo, pick With AI or Without AI mode, and save your Gemini API key in Settings.`,
              },
              {
                num: '02',
                title: 'Upload Master Excel Workbook',
                desc: `Download the blank template and upload real data for ${teamCode} and any opponent franchise.`,
              },
              {
                num: '03',
                title: 'Build XI & Compare Opponents',
                desc: 'Assemble Playing XIs, check balance scores, and run 10-axis radar comparisons.',
              },
              {
                num: '04',
                title: 'Predict & Track Live Matches',
                desc: 'Calculate win probability with 90% CIs, score live matches, and export PDF/XLSX/CSV reports.',
              },
            ].map((item) => (
              <div
                key={item.num}
                className="flex items-start gap-3 rounded-[8px] border border-border-subtle bg-elevated px-3.5 py-2.5"
              >
                <span className="mt-0.5 font-mono text-xs font-bold text-brand-crimson">
                  {item.num}
                </span>
                <div>
                  <div className="text-xs font-semibold text-ink">{item.title}</div>
                  <p className="mt-0.5 text-[11.5px] leading-relaxed text-ink-secondary">
                    {item.desc}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </Surface>

      <ExcelImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        defaultTab={importTab}
        teams={teams}
        defaultTeamId={primaryTeam?.id}
        onSuccess={() => void refreshAll()}
      />
    </div>
  );
};
