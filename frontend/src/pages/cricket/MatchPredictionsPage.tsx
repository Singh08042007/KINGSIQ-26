import React, { useCallback, useEffect, useState } from 'react';
import {
  History,
  Loader2,
  ShieldAlert,
  Sparkles,
  Target,
  Trash2,
} from 'lucide-react';
import { cricketApi } from '../../api/cricketClient';
import { useCricket } from '../../context/CricketContext';
import { useApp } from '../../context/AppContext';
import { AiLockedCard } from '../../components/ui/AiLockedCard';
import {
  Badge,
  Button,
  EmptyState,
  NoticeBanner,
  SectionHeader,
  Surface,
  WinProbSplitBar,
} from '../../components/ui/Primitives';
import {
  FactorDivergingChart,
  RatingGauge,
} from '../../components/cricket/CricketCharts';
import { TeamFileUploadCard } from '../../components/cricket/TeamFileUploadCard';
import { DeepPreMatchReport } from '../../components/cricket/DeepAnalysisReport';
import type {
  MatchPredictionOutput,
  SquadCombination,
  TeamFileUploadResult,
} from '../../types/cricket';

export const MatchPredictionsPage: React.FC = () => {
  const { teams, primaryTeam, teamName, teamCode, refreshAll, isAiEnabled } = useCricket();
  const { pushToast } = useApp();

  const opponents = teams.filter((t) => !t.is_primary && t.id !== primaryTeam?.id);
  const [squads, setSquads] = useState<SquadCombination[]>([]);
  const [history, setHistory] = useState<MatchPredictionOutput[]>([]);

  const [pbksSquadId, setPbksSquadId] = useState('');
  const [opponentTeamId, setOpponentTeamId] = useState('');
  const [venue, setVenue] = useState('Mullanpur Stadium');
  const [pitchType, setPitchType] = useState('Balanced');
  const [weather, setWeather] = useState('Clear');
  const [dewFactor, setDewFactor] = useState(false);
  const [tossWinner, setTossWinner] = useState<'PBKS' | 'OPP'>('PBKS');
  const [tossDecision, setTossDecision] = useState<'Bat' | 'Bowl'>('Bowl');
  const [format, setFormat] = useState('T20');

  const [result, setResult] = useState<MatchPredictionOutput | null>(null);
  const [resultOppCode, setResultOppCode] = useState<string>('OPP');
  const [busy, setBusy] = useState(false);

  const loadData = useCallback(async () => {
    const [sqs, preds] = await Promise.all([
      primaryTeam?.id ? cricketApi.listSquads(primaryTeam.id).catch(() => []) : Promise.resolve([]),
      cricketApi.listPredictions().catch(() => []),
    ]);
    setSquads(sqs);
    setHistory(preds);
    if (sqs.length > 0 && !pbksSquadId) setPbksSquadId(sqs[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [primaryTeam?.id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (opponents.length > 0 && !opponentTeamId) setOpponentTeamId(opponents[0].id);
  }, [opponents, opponentTeamId]);

  const selectedOpp = opponents.find((o) => o.id === opponentTeamId) || null;
  const oppPlayerCount = Number(selectedOpp?.player_count ?? 0);
  const pbksPlayerCount = Number(primaryTeam?.player_count ?? 0);
  const canRunPrediction = pbksPlayerCount > 0 && oppPlayerCount > 0 && Boolean(opponentTeamId);

  const handlePredict = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canRunPrediction || !selectedOpp) return;
    setBusy(true);
    try {
      const pred = await cricketApi.runPreMatchPrediction({
        pbks_squad_id: pbksSquadId || undefined,
        opponent_team_id: selectedOpp.id,
        venue: venue.trim(),
        pitch_type: pitchType,
        weather,
        dew_factor: dewFactor,
        toss_winner_team_id: tossWinner === 'PBKS' ? primaryTeam?.id : selectedOpp.id,
        toss_decision: tossDecision,
        format,
        include_ai: isAiEnabled,
      });
      setResult(pred);
      setResultOppCode(selectedOpp.code);
      pushToast({
        tone: 'success',
        title: pred.ai_meta?.available
          ? 'Deep AI + Statistical analysis complete'
          : 'Statistical analysis complete',
        description: `PBKS ${Number(pred.pbks_win_prob).toFixed(1)}% vs ${selectedOpp.code} ${Number(pred.opponent_win_prob).toFixed(1)}%`,
      });
      const preds = await cricketApi.listPredictions().catch(() => []);
      setHistory(preds);
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Prediction requires both team files',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleOpponentFileUploaded = async (res: TeamFileUploadResult) => {
    setOpponentTeamId(res.team.id);
    await refreshAll();
  };

  const handleDeletePrediction = async (id?: string) => {
    if (!id) return;
    try {
      await cricketApi.deletePrediction(id);
      setHistory((prev) => prev.filter((p) => p.id !== id));
      if (result?.id === id) setResult(null);
      pushToast({ tone: 'info', title: 'Prediction removed from history' });
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Could not delete prediction',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleLoadHistoryItem = (item: MatchPredictionOutput) => {
    const payload = (item.output_payload || item) as MatchPredictionOutput;
    setResult({
      ...payload,
      id: item.id,
      pbks_win_prob: Number(payload.pbks_win_prob ?? item.pbks_win_prob),
      opponent_win_prob: Number(payload.opponent_win_prob ?? item.opponent_win_prob),
      model_version: payload.model_version || item.model_version,
      is_preliminary: payload.is_preliminary ?? item.is_preliminary,
      confidence_score: payload.confidence_score ?? item.confidence_score,
      data_coverage_pct: payload.data_coverage_pct ?? item.data_coverage_pct,
    });
    setResultOppCode(item.opponent_code || selectedOpp?.code || 'OPP');
  };

  const comparisonAxes = result?.comparison?.axes || [];

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Pre-Match AI Intelligence & Win Predictor"
        subtitle="Upload both teams' Excel files for genuine Python statistical modeling & Gemini AI matchup analysis"
      />

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Simulation Setup & Inline Excel Uploads */}
        <Surface className="p-5 lg:col-span-4 space-y-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex h-5 w-5 items-center justify-center rounded-[5px] bg-brand-crimson font-mono text-[10.5px] font-bold text-white">
                01
              </span>
              <h3 className="font-display text-xl font-bold text-ink">Team Data Files</h3>
            </div>
            <p className="text-[11.5px] text-ink-muted mt-1">
              Upload both teams&apos; Master Team or individual Excel files for real Python &amp; AI modeling.
            </p>
          </div>

          {/* PBKS Upload Card */}
          <TeamFileUploadCard
            team={primaryTeam}
            label={`${teamCode} Squad & Stats (.xlsx/.xls)`}
            format={format}
            compact
          />

          {/* Opponent Selector + Inline Upload */}
          <div className="space-y-2.5">
            <label className="block text-xs">
              <span className="mb-1 block font-medium text-ink-secondary">Opponent Franchise</span>
              <select
                value={opponentTeamId}
                onChange={(e) => setOpponentTeamId(e.target.value)}
                className="h-9 w-full rounded-[6px] px-2.5 text-xs"
              >
                {opponents.map((t) => {
                  const cnt = Number(t.player_count ?? 0);
                  const cov = Number(t.stat_coverage_pct ?? 0);
                  return (
                    <option key={t.id} value={t.id}>
                      {t.code} — {t.name} ({cnt > 0 ? `${cnt} players · ${cov.toFixed(0)}% stats` : 'No file yet'})
                    </option>
                  );
                })}
              </select>
            </label>

            <TeamFileUploadCard
              team={selectedOpp}
              label={selectedOpp ? `${selectedOpp.code} Excel File (.xlsx/.xls)` : 'Opponent Excel File'}
              allowCreateTeam
              format={format}
              onUploaded={(res) => void handleOpponentFileUploaded(res)}
            />
          </div>

          <form onSubmit={handlePredict} className="space-y-3 border-t border-border-subtle pt-4">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-5 w-5 items-center justify-center rounded-[5px] border border-brand-gold-border bg-brand-gold-soft font-mono text-[10.5px] font-bold text-brand-gold">
                02
              </span>
              <h3 className="font-display text-lg font-bold text-ink">Match Conditions</h3>
            </div>
            <label className="block text-xs">
              <span className="mb-1 block font-medium text-ink-secondary">{teamCode} Playing XI</span>
              <select
                value={pbksSquadId}
                onChange={(e) => setPbksSquadId(e.target.value)}
                className="h-9 w-full rounded-[6px] px-2.5 text-xs"
              >
                <option value="">Default Available Squad</option>
                {squads.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs">
              <span className="mb-1 block font-medium text-ink-secondary">Venue</span>
              <input
                type="text"
                value={venue}
                onChange={(e) => setVenue(e.target.value)}
                className="h-9 w-full rounded-[6px] px-3 text-xs"
              />
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              <label className="block text-xs">
                <span className="mb-1 block font-medium text-ink-secondary">Pitch Type</span>
                <select
                  value={pitchType}
                  onChange={(e) => setPitchType(e.target.value)}
                  className="h-9 w-full rounded-[6px] px-2.5 text-xs"
                >
                  <option value="Balanced">Balanced</option>
                  <option value="Batting-friendly">Batting-friendly</option>
                  <option value="Pace-friendly">Pace-friendly</option>
                  <option value="Spin-friendly">Spin-friendly</option>
                  <option value="Slow">Slow / Turning</option>
                </select>
              </label>
              <label className="block text-xs">
                <span className="mb-1 block font-medium text-ink-secondary">Weather</span>
                <select
                  value={weather}
                  onChange={(e) => setWeather(e.target.value)}
                  className="h-9 w-full rounded-[6px] px-2.5 text-xs"
                >
                  <option value="Clear">Clear</option>
                  <option value="Overcast">Overcast</option>
                  <option value="Humid">Humid</option>
                </select>
              </label>
              <label className="block text-xs">
                <span className="mb-1 block font-medium text-ink-secondary">Toss Winner</span>
                <select
                  value={tossWinner}
                  onChange={(e) => setTossWinner(e.target.value as 'PBKS' | 'OPP')}
                  className="h-9 w-full rounded-[6px] px-2.5 text-xs"
                >
                  <option value="PBKS">{teamCode}</option>
                  <option value="OPP">{selectedOpp?.code || 'Opponent'}</option>
                </select>
              </label>
              <label className="block text-xs">
                <span className="mb-1 block font-medium text-ink-secondary">Toss Decision</span>
                <select
                  value={tossDecision}
                  onChange={(e) => setTossDecision(e.target.value as 'Bat' | 'Bowl')}
                  className="h-9 w-full rounded-[6px] px-2.5 text-xs"
                >
                  <option value="Bowl">Bowl First</option>
                  <option value="Bat">Bat First</option>
                </select>
              </label>
            </div>
            <label className="block text-xs">
              <span className="mb-1 block font-medium text-ink-secondary">Format</span>
              <select
                value={format}
                onChange={(e) => setFormat(e.target.value)}
                className="h-9 w-full rounded-[6px] px-2.5 text-xs"
              >
                <option value="T20">T20</option>
                <option value="ODI">ODI</option>
              </select>
            </label>
            <label className="flex items-center gap-2 text-xs text-ink-secondary">
              <input
                type="checkbox"
                checked={dewFactor}
                onChange={(e) => setDewFactor(e.target.checked)}
                className="accent-brand-crimson"
              />
              Expect heavy dew in 2nd innings
            </label>

            {!canRunPrediction && selectedOpp && (
              <NoticeBanner
                tone="warning"
                title={pbksPlayerCount === 0 ? `${teamCode} Excel file required` : 'Opponent Excel file required'}
              >
                {pbksPlayerCount === 0
                  ? 'Upload the PBKS (.xlsx/.xls) squad workbook above to run deep statistical and AI matchup analysis.'
                  : `Upload ${selectedOpp.name}'s (.xlsx/.xls) squad or stats workbook above so KINGSIQ can run genuine deep statistical and AI matchup analysis.`}
              </NoticeBanner>
            )}

            <Button
              type="submit"
              variant="primary"
              className="w-full"
              disabled={busy || !canRunPrediction}
            >
              {busy ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Analyzing with Python &amp; AI...
                </>
              ) : isAiEnabled ? (
                <>
                  <Sparkles className="h-4 w-4" />
                  Analyze with AI &amp; Predict
                </>
              ) : (
                <>
                  <Target className="h-4 w-4" />
                  Run Quantitative Prediction
                </>
              )}
            </Button>
          </form>
        </Surface>

        {/* Results Panel */}
        <div className="space-y-5 lg:col-span-8">
          {!result ? (
            <EmptyState
              icon={<Target className="h-5 w-5" />}
              title={
                oppPlayerCount === 0
                  ? `Upload ${selectedOpp?.code || 'opponent'} Excel file to begin`
                  : 'Ready for Deep AI & Statistical Analysis'
              }
              description={
                oppPlayerCount === 0
                  ? 'Static predictions against empty teams are disabled. Upload an opponent squad/stats workbook on the left, then click "Analyze with AI & Predict" for real quantitative win probabilities and Gemini tactical analysis.'
                  : `${pbksPlayerCount} PBKS and ${oppPlayerCount} ${selectedOpp?.code} players loaded. Click "Analyze with AI & Predict" to generate win probability, player matchups, phase breakdowns, and winning blueprint.`
              }
            />
          ) : (
            <>
              {/* Flagship Win Probability Card (Stitch Broadcast Projection) */}
              <Surface variant="accent" className="p-5 space-y-4">
                <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.08em] text-brand-gold">
                      Pre-Match Broadcast Projection
                    </span>
                    <Badge tone={result.is_preliminary ? 'warn' : 'win'}>
                      {result.is_preliminary ? 'Preliminary Estimate' : 'Calibrated Model'}
                    </Badge>
                    <Badge tone="silver">{result.model_version}</Badge>
                    {result.analysis_readiness && (
                      <Badge tone={result.analysis_readiness === 'full_statistical' ? 'win' : 'info'}>
                        {result.analysis_readiness === 'full_statistical'
                          ? 'Full Statistical Data'
                          : result.analysis_readiness === 'partial_stats'
                            ? 'Partial Stats'
                            : 'Roster Only'}
                      </Badge>
                    )}
                  </div>
                  <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.05em] text-ink-muted tabular-nums">
                    Confidence{' '}
                    <span className="text-status-win">
                      {result.confidence_score?.toFixed(0) ?? '—'}%
                    </span>{' '}
                    · Coverage{' '}
                    <span className="text-status-info">
                      {result.data_coverage_pct?.toFixed(0) ?? 0}%
                    </span>
                    {result.pbks_players_analyzed !== undefined && (
                      <>
                        {' '}· {result.pbks_players_analyzed} vs {result.opponent_players_analyzed}
                      </>
                    )}
                  </div>
                </div>

                <div className="relative z-10 grid gap-4 sm:grid-cols-3 items-center py-1">
                  <div className="text-center sm:text-left">
                    <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.07em] text-brand-crimson">
                      {teamName} ({teamCode})
                    </div>
                    <div className="font-display text-[56px] font-bold leading-none tabular-nums text-ink">
                      {Number(result.pbks_win_prob).toFixed(1)}%
                    </div>
                  </div>
                  <div className="flex flex-col items-center justify-center gap-2">
                    <RatingGauge
                      value={Number(result.pbks_win_prob)}
                      label={`${teamCode} Edge`}
                      size={112}
                      suffix="%"
                      color="var(--brand-crimson)"
                    />
                    <Badge tone={Number(result.pbks_win_prob) >= 50 ? 'gold' : 'neutral'}>
                      EDGE: {Number(result.pbks_win_prob) >= 50 ? '+' : ''}
                      {(Number(result.pbks_win_prob) - 50).toFixed(1)}%
                    </Badge>
                    {result.win_prob_ci_low !== null &&
                      result.win_prob_ci_low !== undefined &&
                      result.win_prob_ci_high !== null &&
                      result.win_prob_ci_high !== undefined && (
                        <Badge tone="info">
                          90% CI: {Number(result.win_prob_ci_low).toFixed(1)}%–
                          {Number(result.win_prob_ci_high).toFixed(1)}%
                        </Badge>
                      )}
                  </div>
                  <div className="text-center sm:text-right">
                    <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.07em] text-ink-muted">
                      {resultOppCode}
                    </div>
                    <div className="font-display text-[48px] font-bold leading-none tabular-nums text-ink-secondary">
                      {Number(result.opponent_win_prob).toFixed(1)}%
                    </div>
                  </div>
                </div>

                <div className="relative z-10">
                  <WinProbSplitBar
                    pbksProb={Number(result.pbks_win_prob)}
                    primaryCode={teamCode}
                    opponentCode={resultOppCode}
                    heightClass="h-3"
                  />
                </div>

                {result.is_preliminary && (
                  <NoticeBanner tone="info" title="Preliminary Estimate">
                    <span className="inline-flex items-center gap-1.5">
                      <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                      {result.analysis_readiness === 'roster_only'
                        ? 'Uploaded files currently contain rosters without detailed match stats. Upload player stats Excel files or import ≥20 historical matches in Settings to upgrade to full stat-calibrated predictions.'
                        : 'Import ≥20 chronological historical matches in Settings to activate leak-free ML probability calibration.'}
                    </span>
                  </NoticeBanner>
                )}
              </Surface>

              {/* Phase Advantage Summary (when provided by Python engine) */}
              {result.phase_advantage && Object.keys(result.phase_advantage).length > 0 && (
                <Surface className="p-5 space-y-3">
                  <SectionHeader
                    title="Phase-by-Phase Advantage"
                    subtitle="Quantitative phase ratings computed from uploaded player phase splits"
                  />
                  <div className="grid gap-3 sm:grid-cols-3">
                    {Object.entries(result.phase_advantage).map(([phaseKey, phaseVal]) => {
                      const edge = phaseVal?.edge || 'Even';
                      const label = phaseKey
                        .replace(/_/g, ' ')
                        .replace(/\b\w/g, (c) => c.toUpperCase());
                      return (
                        <div
                          key={phaseKey}
                          className="rounded-[8px] border border-border-subtle bg-elevated p-3.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-ink">{label}</span>
                            <Badge
                              tone={
                                edge === 'PBKS'
                                  ? 'crimson'
                                  : edge === 'Opponent'
                                    ? 'warn'
                                    : 'neutral'
                              }
                            >
                              {edge === 'Opponent' ? resultOppCode : edge}
                            </Badge>
                          </div>
                          <div className="mt-2 flex items-center justify-between font-mono text-xs tabular-nums">
                            <span className="text-brand-crimson">
                              PBKS:{' '}
                              {phaseVal?.pbks !== null && phaseVal?.pbks !== undefined
                                ? Number(phaseVal.pbks).toFixed(1)
                                : '—'}
                            </span>
                            <span className="text-ink-secondary">
                              {resultOppCode}:{' '}
                              {phaseVal?.opponent !== null && phaseVal?.opponent !== undefined
                                ? Number(phaseVal.opponent).toFixed(1)
                                : '—'}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </Surface>
              )}

              {/* Deep Gemini AI Match Intelligence Report */}
              {!isAiEnabled || result.ai_meta?.locked ? (
                <AiLockedCard
                  title="AI Pre-Match Tactical Narrative Locked"
                  description="Quantitative win probabilities, Monte Carlo confidence intervals, factor contributions, phase edges, and 10-axis radar comparisons remain 100% unlocked above."
                />
              ) : (
                result.ai_analysis && (
                  <DeepPreMatchReport
                    analysis={result.ai_analysis}
                    meta={result.ai_meta}
                    primaryCode={teamCode}
                    opponentCode={resultOppCode}
                  />
                )
              )}

              {/* Factor Contributions + Strengths & Risks */}
              <div className="grid gap-5 lg:grid-cols-2">
                <Surface className="p-5">
                  <SectionHeader
                    title="Quantitative Factor Contributions"
                    subtitle={`Positive shifts boost ${teamCode} probability`}
                  />
                  <div className="mt-2">
                    <FactorDivergingChart
                      primaryCode={teamCode}
                      data={(result.factor_contributions || []).map((f) => ({
                        label: f.factor,
                        value: Number(f.impact_pbks_pct),
                        detail: f.explanation,
                      }))}
                    />
                  </div>
                </Surface>

                <Surface className="p-5 space-y-4">
                  <SectionHeader title="Strengths & Risks" />
                  <div>
                    <div className="text-xs font-semibold text-status-win mb-1">Major Strengths</div>
                    <ul className="list-disc pl-4 space-y-1 text-xs text-ink-secondary">
                      {(result.major_strengths && result.major_strengths.length > 0
                        ? result.major_strengths
                        : ['Balanced baseline matchup across uploaded squads.']
                      ).map((s, i) => (
                        <li key={i}>{s}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-status-warn mb-1">Potential Weaknesses</div>
                    {result.potential_weaknesses && result.potential_weaknesses.length > 0 ? (
                      <ul className="list-disc pl-4 space-y-1 text-xs text-ink-secondary">
                        {result.potential_weaknesses.map((w, i) => (
                          <li key={i}>{w}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs text-ink-muted">
                        No major risks flagged from current inputs.
                      </p>
                    )}
                  </div>
                </Surface>
              </div>

              {/* 10-Axis Comparison Snapshot */}
              {comparisonAxes.length > 0 && (
                <Surface className="overflow-hidden">
                  <div className="border-b border-border-subtle px-5 py-3">
                    <h3 className="font-display text-lg font-bold text-ink">
                      10-Axis Team Comparison Breakdown
                    </h3>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-elevated text-ink-secondary">
                        <tr>
                          <th className="px-4 py-2 font-semibold">Dimension</th>
                          <th className="px-3 py-2 font-semibold text-right">PBKS</th>
                          <th className="px-3 py-2 font-semibold text-right">{resultOppCode}</th>
                          <th className="px-4 py-2 font-semibold">Edge</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border-subtle">
                        {comparisonAxes.map((a) => {
                          const raw = a as Record<string, unknown>;
                          const label = String(raw.label || a.axis);
                          const edge = String(raw.edge || a.advantage || 'Unavailable');
                          return (
                            <tr key={a.axis} className="hover:bg-subtle">
                              <td className="px-4 py-2 font-medium text-ink">{label}</td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums text-ink">
                                {a.pbks !== null && a.pbks !== undefined ? Number(a.pbks).toFixed(1) : '—'}
                              </td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums text-ink-secondary">
                                {a.opponent !== null && a.opponent !== undefined ? Number(a.opponent).toFixed(1) : '—'}
                              </td>
                              <td className="px-4 py-2">
                                <Badge
                                  tone={
                                    edge === 'PBKS'
                                      ? 'crimson'
                                      : edge === 'Opponent'
                                        ? 'warn'
                                        : 'neutral'
                                  }
                                >
                                  {edge === 'Opponent' ? resultOppCode : edge}
                                </Badge>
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
          )}
        </div>
      </div>

      {/* Historical Prediction Log */}
      <Surface className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-border-subtle px-5 py-3.5">
          <div className="flex items-center gap-2 font-display text-lg font-bold text-ink">
            <History className="h-4 w-4 text-brand-crimson" />
            Prediction History Log
          </div>
          <span className="font-mono text-xs text-ink-muted">{history.length} saved</span>
        </div>
        {history.length === 0 ? (
          <div className="py-10 text-center text-xs text-ink-muted">
            No predictions saved yet — upload an opponent Excel file above to run your first real AI analysis.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-elevated text-ink-secondary">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Type</th>
                  <th className="px-3 py-2.5 font-semibold">Opponent</th>
                  <th className="px-3 py-2.5 font-semibold text-right">PBKS %</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Coverage</th>
                  <th className="px-3 py-2.5 font-semibold">Model</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Created</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {history.slice(0, 20).map((p, i) => (
                  <tr
                    key={p.id || i}
                    onClick={() => handleLoadHistoryItem(p)}
                    className="cursor-pointer hover:bg-subtle"
                  >
                    <td className="px-4 py-2.5">
                      <Badge tone={p.prediction_type === 'deep_analysis' ? 'gold' : p.is_preliminary ? 'warn' : 'win'}>
                        {p.prediction_type || 'pre_match'}
                      </Badge>
                    </td>
                    <td className="px-3 py-2.5 font-medium text-ink">
                      {p.opponent_code || p.opponent_name || '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums text-brand-crimson">
                      {Number(p.pbks_win_prob).toFixed(1)}%
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-ink-secondary">
                      {p.data_coverage_pct !== null && p.data_coverage_pct !== undefined
                        ? `${Number(p.data_coverage_pct).toFixed(0)}%`
                        : '—'}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px] text-ink-muted">
                      {p.model_version}
                    </td>
                    <td className="px-3 py-2.5 text-right text-ink-muted">
                      {p.created_at ? new Date(p.created_at).toLocaleString() : '—'}
                    </td>
                    <td
                      className="px-3 py-2.5 text-right"
                      onClick={(e) => {
                        e.stopPropagation();
                      }}
                    >
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label="Delete prediction"
                        onClick={() => void handleDeletePrediction(p.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-ink-muted hover:text-status-danger" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Surface>
    </div>
  );
};
