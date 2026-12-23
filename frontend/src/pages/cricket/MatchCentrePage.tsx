import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Activity,
  ArrowRightLeft,
  CheckCircle2,
  Edit3,
  Loader2,
  Lock,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react';
import { cricketApi } from '../../api/cricketClient';
import { useCricket } from '../../context/CricketContext';
import { useApp } from '../../context/AppContext';
import { AiLockedCard } from '../../components/ui/AiLockedCard';
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  Modal,
  NoticeBanner,
  SectionHeader,
  StatusBadge,
  Surface,
  Tabs,
  WinProbSplitBar,
} from '../../components/ui/Primitives';
import {
  BoundaryDotChart,
  BowlingEconomyChart,
  ManhattanChart,
  RunRateComparisonChart,
  WicketPhaseChart,
  WinProbTimelineChart,
  WormChart,
} from '../../components/cricket/CricketCharts';
import { TeamFileUploadCard } from '../../components/cricket/TeamFileUploadCard';
import {
  DeepLiveMatchReport,
  DeepPreMatchReport,
} from '../../components/cricket/DeepAnalysisReport';
import type {
  CricketMatch,
  DeepAnalysisMeta,
  DeepLiveMatchAiAnalysis,
  DeepPreMatchAiAnalysis,
  LivePredictionResult,
  MatchAnalyticsData,
  PredictionHistoryPoint,
  ScoreUpdateRecord,
  SquadCombination,
  TeamFileUploadResult,
} from '../../types/cricket';

export const MatchCentrePage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { teams, primaryTeam, teamName, teamCode, refreshDashboard, patchActiveMatch, isAiEnabled } = useCricket();
  const { pushToast } = useApp();

  const [matches, setMatches] = useState<CricketMatch[]>([]);
  const [match, setMatch] = useState<CricketMatch | null>(null);
  const [analytics, setAnalytics] = useState<MatchAnalyticsData | null>(null);
  const [probHistory, setProbHistory] = useState<PredictionHistoryPoint[]>([]);
  const [squads, setSquads] = useState<SquadCombination[]>([]);

  const [scoreTab, setScoreTab] = useState<'ball' | 'manual'>('ball');
  const [analyticsTab, setAnalyticsTab] = useState<
    'ai_deep' | 'probability' | 'runrate' | 'worm' | 'manhattan' | 'breakdown' | 'tactics'
  >('ai_deep');
  const [analyticsInnings, setAnalyticsInnings] = useState<1 | 2>(1);
  const [deepAnalysis, setDeepAnalysis] = useState<DeepLiveMatchAiAnalysis | DeepPreMatchAiAnalysis | null>(null);
  const [deepAiMeta, setDeepAiMeta] = useState<DeepAnalysisMeta | null>(null);
  const [deepBusy, setDeepBusy] = useState(false);
  const [autoAiOnUpdate, setAutoAiOnUpdate] = useState(false);
  const [uploadPanelOpen, setUploadPanelOpen] = useState(false);

  // Create match modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState(`${teamCode} vs CSK — Match`);
  const [newOpponentId, setNewOpponentId] = useState('');
  const [newPbksSquadId, setNewPbksSquadId] = useState('');
  const [newVenue, setNewVenue] = useState('Mullanpur Stadium');
  const [newPitch, setNewPitch] = useState('Balanced');
  const [newFormat, setNewFormat] = useState<'T20' | 'ODI'>('T20');
  const [newDew, setNewDew] = useState(false);
  const [newBattingFirst, setNewBattingFirst] = useState<'PBKS' | 'OPP'>('PBKS');

  // Ball-by-ball state
  const [striker, setStriker] = useState('');
  const [bowler, setBowler] = useState('');
  const [ballCommentary, setBallCommentary] = useState('');

  // Manual score state
  const [manRuns, setManRuns] = useState('0');
  const [manWickets, setManWickets] = useState('0');
  const [manOvers, setManOvers] = useState('0');
  const [manBalls, setManBalls] = useState('0');
  const [manTarget, setManTarget] = useState('');
  const [manCommentary, setManCommentary] = useState('');

  // Edit previous update modal
  const [editUpdate, setEditUpdate] = useState<ScoreUpdateRecord | null>(null);
  const [editRuns, setEditRuns] = useState('0');
  const [editWickets, setEditWickets] = useState('0');
  const [editOvers, setEditOvers] = useState('0');
  const [editBalls, setEditBalls] = useState('0');
  const [editComm, setEditComm] = useState('');

  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [deleteMatchConfirmOpen, setDeleteMatchConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const analyticsTimerRef = useRef<number | null>(null);
  const analyticsStaleRef = useRef<boolean>(false);
  const analyticsTabRef = useRef(analyticsTab);

  useEffect(() => {
    analyticsTabRef.current = analyticsTab;
  }, [analyticsTab]);

  useEffect(() => {
    return () => {
      if (analyticsTimerRef.current) {
        window.clearTimeout(analyticsTimerRef.current);
      }
    };
  }, []);

  const applyMatchPayload = useCallback(
    (m: CricketMatch) => {
      setMatch(m);
      setProbHistory(m.probability_history || m.prediction_history || []);
      if (m.deep_analysis !== undefined) setDeepAnalysis(m.deep_analysis || null);
      if (m.deep_ai_meta !== undefined) setDeepAiMeta(m.deep_ai_meta || null);
      const inn =
        m.innings?.find((i) => i.innings_number === (m.current_innings || 1)) ||
        m.innings?.[m.innings.length - 1];
      if (inn) {
        setManRuns(String(inn.total_runs));
        setManWickets(String(inn.wickets));
        setManOvers(String(inn.overs));
        setManBalls(String(inn.balls));
        setManTarget(inn.target ? String(inn.target) : '');
      }
      patchActiveMatch(m);
    },
    [patchActiveMatch],
  );

  const scheduleAnalyticsRefresh = useCallback((matchId: string) => {
    analyticsStaleRef.current = true;
    if (analyticsTimerRef.current) {
      window.clearTimeout(analyticsTimerRef.current);
    }
    if (analyticsTabRef.current === 'ai_deep') {
      return;
    }
    analyticsTimerRef.current = window.setTimeout(() => {
      analyticsTimerRef.current = null;
      analyticsStaleRef.current = false;
      void cricketApi
        .getMatchAnalytics(matchId)
        .then((an) => setAnalytics(an))
        .catch(() => null);
    }, 700);
  }, []);

  // Lazily refresh analytics when user switches from AI tab to a chart tab after scoring updates
  useEffect(() => {
    if (analyticsTab !== 'ai_deep' && analyticsStaleRef.current && match?.id) {
      analyticsStaleRef.current = false;
      void cricketApi
        .getMatchAnalytics(match.id)
        .then((an) => setAnalytics(an))
        .catch(() => null);
    }
  }, [analyticsTab, match?.id]);

  const opponents = teams.filter((t) => !t.is_primary && t.id !== primaryTeam?.id);

  const loadMatches = useCallback(async () => {
    const [ms, sqs] = await Promise.all([
      cricketApi.listMatches().catch(() => []),
      primaryTeam?.id ? cricketApi.listSquads(primaryTeam.id).catch(() => []) : Promise.resolve([]),
    ]);
    setMatches(ms);
    setSquads(sqs);
    const paramId = searchParams.get('match');
    const chosenId = paramId || ms.find((m) => m.status === 'live')?.id || ms[0]?.id;
    if (chosenId) void loadMatchDetail(chosenId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [primaryTeam?.id]);

  const loadMatchDetail = useCallback(
    async (id: string) => {
      const [m, an] = await Promise.all([
        cricketApi.getMatch(id),
        cricketApi.getMatchAnalytics(id).catch(() => null),
      ]);
      applyMatchPayload(m);
      setAnalytics(an);
      analyticsStaleRef.current = false;
    },
    [applyMatchPayload],
  );

  useEffect(() => {
    void loadMatches();
  }, [loadMatches]);

  useEffect(() => {
    if (opponents.length > 0 && !newOpponentId) setNewOpponentId(opponents[0].id);
  }, [opponents, newOpponentId]);

  useEffect(() => {
    if (match?.id) {
      setAnalyticsInnings(match.current_innings === 2 ? 2 : 1);
    }
  }, [match?.id, match?.current_innings]);

  const inn1 = match?.innings?.find((i) => i.innings_number === 1);
  const inn2 = match?.innings?.find((i) => i.innings_number === 2);
  const activeInn =
    match?.innings?.find((i) => i.innings_number === (match.current_innings || 1)) ||
    match?.innings?.[match.innings.length - 1];

  const livePred = match?.latest_prediction as LivePredictionResult | null | undefined;
  const hasRealProb =
    livePred?.pbks_win_prob !== undefined && livePred?.pbks_win_prob !== null
      ? true
      : probHistory.length > 0;
  const pbksProb = livePred?.pbks_win_prob ?? probHistory[probHistory.length - 1]?.pbks_win_prob ?? 50;
  const oppCode = match?.opponent_code || 'OPP';
  const pbksCode = match?.pbks_code || teamCode;
  const isPbksBatting = activeInn
    ? (Boolean(activeInn.batting_team_id && match?.pbks_team_id) &&
        activeInn.batting_team_id === match?.pbks_team_id) ||
      activeInn.batting_team_code === pbksCode
    : true;
  const battingCode = activeInn?.batting_team_code || (isPbksBatting ? pbksCode : oppCode);
  const battingName =
    activeInn?.batting_team_name ||
    (isPbksBatting ? match?.pbks_name || teamName : match?.opponent_name || oppCode);
  const bowlingCode = activeInn?.bowling_team_code || (isPbksBatting ? oppCode : pbksCode);
  const otherInningsNumber: 1 | 2 = (activeInn?.innings_number ?? 1) === 1 ? 2 : 1;

  const oversLimit = match?.overs_limit || (match?.format === 'ODI' ? 50 : 20);
  const ballsBowled = (activeInn?.overs ?? 0) * 6 + (activeInn?.balls ?? 0);
  const ballsRemaining = Math.max(0, oversLimit * 6 - ballsBowled);
  const displayCrr = ballsBowled > 0 ? (activeInn?.total_runs ?? 0) / (ballsBowled / 6) : 0;
  const displayRunsNeeded =
    activeInn?.target !== null && activeInn?.target !== undefined
      ? Math.max(0, activeInn.target - (activeInn?.total_runs ?? 0))
      : null;
  const displayRrr =
    displayRunsNeeded !== null && ballsRemaining > 0
      ? displayRunsNeeded / (ballsRemaining / 6)
      : null;
  const displayProjected =
    ballsBowled > 0 && activeInn?.innings_number === 1
      ? Math.round(displayCrr * oversLimit)
      : livePred?.projected_score;

  const filteredOverByOver = (analytics?.over_by_over || []).filter(
    (o) => !o.innings || o.innings === analyticsInnings,
  );
  const filteredBowlingByOver = (analytics?.bowling_by_over || []).filter(
    (o) => !o.innings || o.innings === analyticsInnings,
  );
  const filteredRrVsRrr = (analytics?.rr_vs_rrr || []).filter(
    (r) => !r.innings || r.innings === analyticsInnings,
  );
  const wormData =
    analytics?.worm_comparison && analytics.worm_comparison.length > 0
      ? analytics.worm_comparison
      : analytics?.run_progression || [];
  const inningsKey = String(analyticsInnings);
  const scopedBoundaryDotSummary =
    analytics?.boundary_dot_by_innings?.[inningsKey] ?? analytics?.boundary_dot_summary;
  const scopedWicketDistribution =
    analytics?.wicket_distribution_by_innings?.[inningsKey] ??
    analytics?.wicket_distribution ??
    [];
  const selectedInnCoverage = analytics?.innings_over_coverage?.find(
    (c) => c.innings === analyticsInnings,
  );
  const selectedInnObj = analyticsInnings === 1 ? inn1 : inn2;
  const selectedInnCode =
    selectedInnCoverage?.batting_team_code ||
    selectedInnObj?.batting_team_code ||
    (analyticsInnings === 1 ? pbksCode : oppCode);
  const summaryOnlyMsg = selectedInnCoverage?.summary_only
    ? `Innings ${analyticsInnings} (${selectedInnCode}) was entered as a manual total (${selectedInnCoverage.total_runs}/${selectedInnCoverage.total_wickets} in ${selectedInnCoverage.overs_display} ov). Log over-by-over or ball-by-ball updates to view per-over Manhattan bars.`
    : undefined;
  const matchOpponentTeam = teams.find((t) => t.id === match?.opponent_team_id) || null;
  const newOpponentTeam = opponents.find((t) => t.id === newOpponentId) || null;
  const readiness = match?.squad_readiness || {
    pbks_count: Number(primaryTeam?.player_count ?? 0),
    pbks_with_stats: Number(primaryTeam?.players_with_stats ?? 0),
    opponent_count: Number(matchOpponentTeam?.player_count ?? 0),
    opponent_with_stats: Number(matchOpponentTeam?.players_with_stats ?? 0),
  };

  const runDeepMatchAi = async (targetMatchId?: string) => {
    if (!isAiEnabled) return;
    const id = targetMatchId || match?.id;
    if (!id) return;
    setDeepBusy(true);
    try {
      const res = await cricketApi.runMatchDeepAnalysis(id);
      setDeepAnalysis(res.deep_analysis || null);
      setDeepAiMeta(res.ai_meta || null);
      if (res.analytics) setAnalytics(res.analytics);
      setAnalyticsTab('ai_deep');
      pushToast({
        tone: 'success',
        title: res.ai_meta?.available ? 'Gemini Deep Match Analysis ready' : 'Deep Match Analysis refreshed',
      });
      await loadMatchDetail(id);
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Deep AI Analysis needs both team files',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setDeepBusy(false);
    }
  };

  const handleMatchTeamFileUploaded = async (_res: TeamFileUploadResult) => {
    if (!match) return;
    await cricketApi.syncMatchSquads(match.id).catch(() => null);
    await loadMatchDetail(match.id);
    void refreshDashboard();
  };

  const handleCreateMatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOpponentId) return;
    setBusy(true);
    try {
      const battingFirstTeamId =
        newBattingFirst === 'PBKS' ? primaryTeam?.id : newOpponentId;
      const created = await cricketApi.createMatch({
        name: newName.trim() || `${teamCode} vs Opponent`,
        pbks_team_id: primaryTeam?.id,
        opponent_team_id: newOpponentId,
        pbks_squad_id: newPbksSquadId || null,
        venue: newVenue.trim(),
        pitch_type: newPitch,
        format: newFormat,
        overs_limit: newFormat === 'ODI' ? 50 : 20,
        dew_factor: newDew,
        batting_first_team_id: battingFirstTeamId,
      });
      const id = created.match?.id || created.id;
      await cricketApi.startMatch(id).catch(() => null);
      pushToast({ tone: 'success', title: 'Match created', description: newName });
      setCreateOpen(false);
      setSearchParams({ match: id });
      await loadMatches();
      await loadMatchDetail(id);
      void refreshDashboard();
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Failed to create match',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleBall = async (
    event: '0' | '1' | '2' | '3' | '4' | '6' | 'W' | 'Wd' | 'Nb' | 'BLB',
  ) => {
    if (!match || !activeInn) return;
    setBusy(true);
    let totalRuns = activeInn.total_runs;
    let wickets = activeInn.wickets;
    let overs = activeInn.overs;
    let balls = activeInn.balls;
    let runsDelta = 0;
    let wicketsDelta = 0;
    let extraType: string | null = null;
    let extraRuns = 0;
    let legalBall = true;

    if (event === '0') {
      runsDelta = 0;
    } else if (event === '1' || event === '2' || event === '3' || event === '4' || event === '6') {
      runsDelta = Number(event);
    } else if (event === 'W') {
      wicketsDelta = 1;
    } else if (event === 'Wd') {
      runsDelta = 1;
      extraType = 'wide';
      extraRuns = 1;
      legalBall = false;
    } else if (event === 'Nb') {
      runsDelta = 1;
      extraType = 'noball';
      extraRuns = 1;
      legalBall = false;
    } else if (event === 'BLB') {
      runsDelta = 1;
      extraType = 'bye';
      extraRuns = 1;
    }

    totalRuns += runsDelta;
    wickets = Math.min(10, wickets + wicketsDelta);
    if (legalBall) {
      balls += 1;
      if (balls >= 6) {
        overs += 1;
        balls = 0;
      }
    }

    try {
      const updated = await cricketApi.submitScoreUpdate(match.id, {
        innings_number: activeInn.innings_number,
        update_mode: 'ball_by_ball',
        total_runs: totalRuns,
        wickets,
        overs,
        balls,
        runs_delta: runsDelta,
        wickets_delta: wicketsDelta,
        is_boundary_four: event === '4',
        is_boundary_six: event === '6',
        is_dot: event === '0',
        extra_type: extraType,
        extra_runs: extraRuns,
        striker_name: striker.trim() || null,
        bowler_name: bowler.trim() || null,
        commentary: ballCommentary.trim() || `Delivery: ${event}`,
      });
      setBallCommentary('');
      applyMatchPayload(updated);
      scheduleAnalyticsRefresh(match.id);
      if (autoAiOnUpdate && isAiEnabled) void runDeepMatchAi(match.id);
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Score update rejected',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!match) return;
    setBusy(true);
    try {
      const updated = await cricketApi.submitScoreUpdate(match.id, {
        innings_number: activeInn?.innings_number || 1,
        update_mode: 'manual',
        total_runs: Number(manRuns) || 0,
        wickets: Math.max(0, Math.min(10, Number(manWickets) || 0)),
        overs: Number(manOvers) || 0,
        balls: Math.max(0, Math.min(5, Number(manBalls) || 0)),
        target: manTarget ? Number(manTarget) : undefined,
        striker_name: striker.trim() || null,
        bowler_name: bowler.trim() || null,
        commentary: manCommentary.trim() || 'Manual score update',
      });
      setManCommentary('');
      pushToast({ tone: 'success', title: 'Score & win probability updated' });
      applyMatchPayload(updated);
      scheduleAnalyticsRefresh(match.id);
      if (autoAiOnUpdate && isAiEnabled) void runDeepMatchAi(match.id);
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Update failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleUndo = async () => {
    if (!match) return;
    setBusy(true);
    try {
      const updated = await cricketApi.undoScoreUpdate(match.id);
      pushToast({ tone: 'info', title: 'Last update undone' });
      applyMatchPayload(updated);
      scheduleAnalyticsRefresh(match.id);
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Undo failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSwitchInnings = async (targetInnings?: 1 | 2) => {
    if (!match) return;
    if (targetInnings && (activeInn?.innings_number ?? 1) === targetInnings) return;
    setBusy(true);
    try {
      const updated = await cricketApi.switchInnings(
        match.id,
        targetInnings ? { innings_number: targetInnings } : undefined,
      );
      const nextNum = updated.current_innings || targetInnings || otherInningsNumber;
      const nextInn = updated.innings?.find((i) => i.innings_number === nextNum);
      pushToast({
        tone: 'success',
        title: `Switched to ${nextInn?.batting_team_code || (nextNum === 2 ? bowlingCode : battingCode)} (Innings ${nextNum})`,
      });
      applyMatchPayload(updated);
      scheduleAnalyticsRefresh(match.id);
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Cannot switch innings',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteMatch = async () => {
    if (!match) return;
    setBusy(true);
    try {
      const deletedId = match.id;
      const deletedName = match.name;
      await cricketApi.deleteMatch(deletedId);
      const remaining = matches.filter((m) => m.id !== deletedId);
      setMatches(remaining);
      setDeleteMatchConfirmOpen(false);
      pushToast({ tone: 'success', title: 'Match deleted', description: deletedName });
      if (remaining.length > 0) {
        setSearchParams({ match: remaining[0].id });
        await loadMatchDetail(remaining[0].id);
      } else {
        setMatch(null);
        setAnalytics(null);
        setProbHistory([]);
        setDeepAnalysis(null);
        setDeepAiMeta(null);
        setSearchParams({});
      }
      void refreshDashboard();
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Delete failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleResetInnings = async () => {
    if (!match || !activeInn) return;
    setBusy(true);
    try {
      const updated = await cricketApi.resetInnings(match.id, activeInn.innings_number);
      pushToast({ tone: 'warning', title: `Innings ${activeInn.innings_number} reset` });
      setResetConfirmOpen(false);
      applyMatchPayload(updated);
      scheduleAnalyticsRefresh(match.id);
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Reset failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteMatch = async () => {
    if (!match) return;
    setBusy(true);
    try {
      const updated = await cricketApi.completeMatch(match.id, {});
      pushToast({ tone: 'success', title: 'Match completed and saved' });
      applyMatchPayload(updated);
      scheduleAnalyticsRefresh(match.id);
      void refreshDashboard();
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEditUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!match || !editUpdate) return;
    setBusy(true);
    try {
      const updated = await cricketApi.editScoreUpdate(match.id, editUpdate.id, {
        total_runs: Number(editRuns) || 0,
        wickets: Number(editWickets) || 0,
        overs: Number(editOvers) || 0,
        balls: Number(editBalls) || 0,
        commentary: editComm,
      });
      setEditUpdate(null);
      pushToast({ tone: 'success', title: 'Score timeline updated & recalculated' });
      applyMatchPayload(updated);
      scheduleAnalyticsRefresh(match.id);
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Edit failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  const updates = (match?.score_updates || []).filter((u) => !u.is_reverted);

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Live Match Centre"
        subtitle="Ball-by-ball or manual score control with live DLS-inspired win-probability engine"
        action={
          match ? (
            <>
              {matches.length > 0 && (
                <select
                  value={match.id}
                  onChange={(e) => {
                    const id = e.target.value;
                    setSearchParams({ match: id });
                    void loadMatchDetail(id);
                  }}
                  aria-label="Select match"
                  className="h-9 max-w-[240px] rounded-[6px] px-2.5 text-xs"
                >
                  {matches.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.status})
                    </option>
                  ))}
                </select>
              )}
              <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
                <Plus className="h-3.5 w-3.5" />
                New Match
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={() => setDeleteMatchConfirmOpen(true)}
                disabled={busy}
                title="Delete selected match"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Match
              </Button>
            </>
          ) : undefined
        }
      />

      {!match ? (
        <div className="space-y-5">
          <EmptyState
            icon={<Activity className="h-5 w-5" />}
            title="No matches created yet"
            description="Create a PBKS match to launch the live scoreboard, manual ball-by-ball tracker, win-probability timeline, and tactical intelligence."
            action={
              <Button variant="primary" size="md" onClick={() => setCreateOpen(true)}>
                <Plus className="h-4 w-4" />
                Create Match
              </Button>
            }
          />
          <div className="grid gap-4 md:grid-cols-3">
            {[
              {
                step: '01',
                title: 'Configure XI & Conditions',
                desc: `Pick your ${teamCode} Playing XI, opponent franchise, venue, pitch type, format (T20/ODI), and dew factor.`,
              },
              {
                step: '02',
                title: 'Track Ball-by-Ball or Manual Score',
                desc: 'Record deliveries with one click or enter total score directly, with full Undo, Edit, and Reset safety.',
              },
              {
                step: '03',
                title: 'Watch Live Win Probability & Momentum',
                desc: 'Inspect DLS-inspired win % shifts, CRR vs RRR, Manhattan/Worm charts, and tactical observations.',
              },
            ].map((card) => (
              <Surface key={card.step} className="p-4">
                <div className="font-mono text-xs font-bold text-brand-crimson">{card.step}</div>
                <div className="mt-1 font-display text-lg font-bold text-ink">{card.title}</div>
                <p className="mt-1 text-xs leading-relaxed text-ink-secondary">{card.desc}</p>
              </Surface>
            ))}
          </div>
        </div>
      ) : (
        <>
          {/* Broadcast Scoreboard Strip */}
          <Surface variant="accent" className="overflow-hidden">
            <div className="relative z-10 flex flex-wrap items-center justify-between gap-4 border-b border-border-subtle bg-elevated px-5 py-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <StatusBadge status={match.status} />
                <span className="font-display text-lg font-bold text-ink">{match.name}</span>
                <span className="text-xs text-ink-muted">
                  · {match.venue || 'Venue TBD'} · {match.pitch_type || 'Balanced'} Pitch ·{' '}
                  {match.format || 'T20'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {livePred?.match_phase && <Badge tone="silver">{livePred.match_phase}</Badge>}
                {livePred?.momentum && <Badge tone="crimson">{livePred.momentum}</Badge>}
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setUploadPanelOpen((v) => !v)}
                >
                  <Upload className="h-3.5 w-3.5 text-brand-crimson" />
                  Team Files
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={!isAiEnabled || deepBusy || readiness.opponent_count === 0}
                  title={!isAiEnabled ? 'Locked in Without AI Mode' : undefined}
                  onClick={() => void runDeepMatchAi()}
                >
                  {!isAiEnabled ? (
                    <Lock className="h-3.5 w-3.5" />
                  ) : deepBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  {!isAiEnabled ? 'Deep AI Locked' : deepBusy ? 'Analyzing...' : 'Deep AI Analysis'}
                </Button>
              </div>
            </div>

            {/* Uploaded Squads Readiness Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-surface px-5 py-2 text-[11.5px]">
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-ink-secondary">
                  <strong className="text-ink">PBKS:</strong>{' '}
                  <span className="font-mono tabular-nums">{readiness.pbks_count} players</span> ({readiness.pbks_with_stats} w/ stats)
                </span>
                <span className="text-border-strong">|</span>
                <span className={readiness.opponent_count === 0 ? 'text-status-warn font-medium' : 'text-ink-secondary'}>
                  <strong className={readiness.opponent_count === 0 ? 'text-status-warn' : 'text-ink'}>{oppCode}:</strong>{' '}
                  {readiness.opponent_count > 0 ? (
                    <>
                      <span className="font-mono tabular-nums">{readiness.opponent_count} players</span> ({readiness.opponent_with_stats} w/ stats)
                    </>
                  ) : (
                    'No Excel file uploaded yet — click "Team Files"'
                  )}
                </span>
              </div>
              <label
                className={`flex items-center gap-1.5 text-[11px] ${
                  isAiEnabled ? 'cursor-pointer text-ink-muted' : 'cursor-not-allowed text-ink-muted opacity-60'
                }`}
              >
                <input
                  type="checkbox"
                  checked={isAiEnabled && autoAiOnUpdate}
                  disabled={!isAiEnabled}
                  onChange={(e) => setAutoAiOnUpdate(e.target.checked)}
                  className="accent-brand-crimson"
                />
                {!isAiEnabled && <Lock className="h-3 w-3" />}
                Auto-refresh AI on score update
              </label>
            </div>

            {/* Expandable Inline Team File Uploaders */}
            {(uploadPanelOpen || readiness.opponent_count === 0) && (
              <div className="grid gap-3 border-b border-border-subtle bg-canvas px-5 py-3.5 md:grid-cols-2">
                <TeamFileUploadCard
                  team={primaryTeam}
                  label={`${teamCode} Squad & Stats File (.xlsx/.xls)`}
                  matchId={match.id}
                  format={match.format || 'T20'}
                  compact
                  onUploaded={(res) => void handleMatchTeamFileUploaded(res)}
                />
                <TeamFileUploadCard
                  team={matchOpponentTeam}
                  label={`${oppCode} Opponent Excel File (.xlsx/.xls)`}
                  matchId={match.id}
                  format={match.format || 'T20'}
                  compact
                  onUploaded={(res) => void handleMatchTeamFileUploaded(res)}
                />
              </div>
            )}

            <div className="relative z-10 space-y-4 p-5">
              {/* Interactive 2-Team Innings Switcher Strip */}
              {(inn1 || inn2) && (
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {[inn1, inn2].map((innItem) => {
                    if (!innItem) return null;
                    const isActive = (activeInn?.innings_number ?? 1) === innItem.innings_number;
                    const innIsPbks =
                      (Boolean(innItem.batting_team_id && match.pbks_team_id) &&
                        innItem.batting_team_id === match.pbks_team_id) ||
                      innItem.batting_team_code === pbksCode;
                    const innCode = innItem.batting_team_code || (innIsPbks ? pbksCode : oppCode);
                    const innName =
                      innItem.batting_team_name ||
                      (innIsPbks ? match.pbks_name || teamName : match.opponent_name || oppCode);
                    return (
                      <button
                        key={innItem.innings_number}
                        type="button"
                        disabled={busy}
                        onClick={() => void handleSwitchInnings(innItem.innings_number as 1 | 2)}
                        className={`flex items-center justify-between gap-3 rounded-[9px] border px-3.5 py-2.5 text-left transition-control ${
                          isActive
                            ? innIsPbks
                              ? 'border-brand-crimson-border bg-brand-crimson-soft shadow-[0_0_0_1px_rgba(217,30,42,0.18)]'
                              : 'border-border-strong bg-elevated shadow-[0_0_0_1px_rgba(148,163,184,0.22)]'
                            : 'border-border-subtle bg-surface hover:border-border-strong hover:bg-elevated'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.07em] text-ink-muted">
                            <span>Inn {innItem.innings_number}</span>
                            <span>·</span>
                            <span className={isActive ? (innIsPbks ? 'text-brand-crimson' : 'text-ink') : ''}>
                              {innCode}
                            </span>
                            {isActive ? (
                              <Badge tone={innIsPbks ? 'crimson' : 'silver'}>Batting / Editing</Badge>
                            ) : (
                              <span className="text-ink-muted">Click to score</span>
                            )}
                          </div>
                          <div className="mt-0.5 truncate text-xs font-semibold text-ink">{innName}</div>
                        </div>
                        <div className="shrink-0 text-right font-mono tabular-nums">
                          <div className="text-sm font-bold text-ink">
                            {innItem.total_runs}/{innItem.wickets}
                          </div>
                          <div className="text-[11px] text-ink-secondary">
                            ({innItem.overs}.{innItem.balls})
                            {innItem.target ? ` · T:${innItem.target}` : ''}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex items-center gap-3.5">
                  <div
                    className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-[10px] font-display text-lg font-bold tracking-wide ${
                      isPbksBatting
                        ? 'bg-brand-crimson text-white shadow-[0_4px_14px_rgba(217,30,42,0.38)]'
                        : 'border border-border-strong bg-elevated text-ink'
                    }`}
                  >
                    {battingCode}
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2 font-mono text-[10.5px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
                      <span
                        className={`inline-flex h-1.5 w-1.5 rounded-full animate-live-dot ${
                          isPbksBatting ? 'bg-brand-crimson' : 'bg-status-info'
                        }`}
                      />
                      <span className="text-ink-secondary">{battingName} Batting</span>
                      <span>
                        · Innings {activeInn?.innings_number ?? 1}
                        {activeInn?.target ? ` · Chasing ${activeInn.target}` : ''}
                      </span>
                      <span>· {match.venue || 'Venue TBD'}</span>
                    </div>
                    <div className="mt-0.5 flex items-baseline gap-2.5">
                      <span className="font-display text-[52px] font-bold leading-none tabular-nums text-ink">
                        {activeInn?.total_runs ?? 0}/{activeInn?.wickets ?? 0}
                      </span>
                      <span className="font-mono text-lg font-semibold tabular-nums text-ink-secondary">
                        ({activeInn?.overs ?? 0}.{activeInn?.balls ?? 0})
                      </span>
                    </div>
                  </div>
                </div>

                {/* Stitch Telemetry Strip */}
                <div className="grid grid-cols-2 gap-px overflow-hidden rounded-[9px] border border-border-subtle bg-border-subtle sm:grid-cols-5">
                  <div className="bg-elevated px-3.5 py-2.5">
                    <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.07em] text-ink-muted">
                      CRR
                    </div>
                    <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-ink">
                      {displayCrr.toFixed(2)}
                    </div>
                  </div>
                  <div className="bg-elevated px-3.5 py-2.5">
                    <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.07em] text-ink-muted">
                      RRR
                    </div>
                    <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-status-win">
                      {displayRrr !== null ? displayRrr.toFixed(2) : '—'}
                    </div>
                  </div>
                  <div className="bg-elevated px-3.5 py-2.5">
                    <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.07em] text-ink-muted">
                      Target
                    </div>
                    <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-ink">
                      {activeInn?.target ?? '—'}
                    </div>
                  </div>
                  <div className="bg-elevated px-3.5 py-2.5">
                    <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.07em] text-ink-muted">
                      Projected
                    </div>
                    <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-brand-gold">
                      {displayProjected ?? '—'}
                    </div>
                  </div>
                  <div className="col-span-2 bg-elevated px-3.5 py-2.5 sm:col-span-1">
                    <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.07em] text-ink-muted">
                      Equation
                    </div>
                    <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-brand-crimson">
                      {displayRunsNeeded !== null
                        ? `${displayRunsNeeded} / ${ballsRemaining}b`
                        : `${10 - (activeInn?.wickets ?? 0)} wkts`}
                    </div>
                  </div>
                </div>
              </div>

              {hasRealProb ? (
                <div className="space-y-2 border-t border-border-subtle pt-3.5">
                  <WinProbSplitBar
                    pbksProb={pbksProb}
                    primaryCode={pbksCode}
                    opponentCode={oppCode}
                    heightClass="h-3"
                    eqLabel="Live Win Probability (50% Equilibrium)"
                  />
                  {livePred?.delta_pbks_prob !== undefined && livePred.delta_pbks_prob !== 0 && (
                    <div className="flex justify-end">
                      <span
                        className={`font-mono text-[11.5px] font-semibold ${
                          livePred.delta_pbks_prob > 0 ? 'text-status-win' : 'text-status-danger'
                        }`}
                      >
                        {livePred.delta_pbks_prob > 0 ? '▲' : '▼'}{' '}
                        {Math.abs(livePred.delta_pbks_prob).toFixed(1)}% PBKS shift on last ball
                      </span>
                    </div>
                  )}
                </div>
              ) : (
                <NoticeBanner tone="warning" title="Opponent Excel file needed for win probability">
                  Upload {oppCode}&apos;s Excel file above to compute real quantitative win probability and Gemini deep analysis — static placeholders are disabled.
                </NoticeBanner>
              )}
            </div>
          </Surface>

          {/* Controls + Timeline */}
          <div className="grid gap-5 lg:grid-cols-12">
            {/* Score Control Panel */}
            <Surface className="space-y-4 p-5 lg:col-span-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Tabs
                  items={[
                    { id: 'ball', label: 'Ball-by-Ball' },
                    { id: 'manual', label: 'Manual Score' },
                  ]}
                  activeId={scoreTab}
                  onChange={(id) => setScoreTab(id as 'ball' | 'manual')}
                />
              </div>

              <div
                className={`flex items-center justify-between rounded-[7px] border px-3 py-1.5 text-[11.5px] font-medium ${
                  isPbksBatting
                    ? 'border-brand-crimson-border bg-brand-crimson-soft text-ink'
                    : 'border-border-strong bg-elevated text-ink'
                }`}
              >
                <span className="truncate">
                  Updating score for: <strong>{battingName}</strong> ({battingCode})
                </span>
                <Badge tone={isPbksBatting ? 'crimson' : 'silver'}>
                  Inn {activeInn?.innings_number ?? 1}
                </Badge>
              </div>

              <div className="grid gap-2 sm:grid-cols-2">
                <input
                  type="text"
                  value={striker}
                  onChange={(e) => setStriker(e.target.value)}
                  placeholder="Striker name"
                  className="h-8 rounded-[6px] px-2.5 text-xs"
                />
                <input
                  type="text"
                  value={bowler}
                  onChange={(e) => setBowler(e.target.value)}
                  placeholder="Bowler name"
                  className="h-8 rounded-[6px] px-2.5 text-xs"
                />
              </div>

              {scoreTab === 'ball' ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-5 gap-2">
                    {(['0', '1', '2', '3', '4', '6', 'W', 'Wd', 'Nb', 'BLB'] as const).map(
                      (ev) => (
                        <button
                          key={ev}
                          type="button"
                          disabled={busy || match.status === 'completed'}
                          onClick={() => void handleBall(ev)}
                          className={`pbks-keypad-btn border ${
                            ev === 'W'
                              ? 'border-status-danger/55 bg-status-danger-soft text-status-danger hover:bg-status-danger hover:text-white'
                              : ev === '6'
                                ? 'border-brand-gold-border bg-brand-gold text-[#1f1700] hover:opacity-90'
                                : ev === '4'
                                  ? 'border-brand-crimson-border bg-brand-crimson-soft text-brand-crimson hover:bg-brand-crimson hover:text-white'
                                  : 'border-border-strong bg-elevated text-ink hover:bg-subtle'
                          }`}
                        >
                          {ev}
                        </button>
                      ),
                    )}
                  </div>
                  <input
                    type="text"
                    value={ballCommentary}
                    onChange={(e) => setBallCommentary(e.target.value)}
                    placeholder="Optional delivery note / commentary..."
                    className="h-8 w-full rounded-[6px] px-2.5 text-xs"
                  />
                </div>
              ) : (
                <form onSubmit={handleManualSubmit} className="space-y-3">
                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="text-xs">
                      <span className="mb-1 block text-ink-muted">Total Runs</span>
                      <input type="number" min={0} value={manRuns} onChange={(e) => setManRuns(e.target.value)} className="h-9 w-full rounded-[6px] px-2.5 font-mono text-sm" />
                    </label>
                    <label className="text-xs">
                      <span className="mb-1 block text-ink-muted">Wickets (0-10)</span>
                      <input type="number" min={0} max={10} value={manWickets} onChange={(e) => setManWickets(e.target.value)} className="h-9 w-full rounded-[6px] px-2.5 font-mono text-sm" />
                    </label>
                    <label className="text-xs">
                      <span className="mb-1 block text-ink-muted">Overs</span>
                      <input type="number" min={0} value={manOvers} onChange={(e) => setManOvers(e.target.value)} className="h-9 w-full rounded-[6px] px-2.5 font-mono text-sm" />
                    </label>
                    <label className="text-xs">
                      <span className="mb-1 block text-ink-muted">Balls (0-5)</span>
                      <input type="number" min={0} max={5} value={manBalls} onChange={(e) => setManBalls(e.target.value)} className="h-9 w-full rounded-[6px] px-2.5 font-mono text-sm" />
                    </label>
                  </div>
                  {(activeInn?.innings_number ?? 1) === 2 && (
                    <label className="block text-xs">
                      <span className="mb-1 block text-ink-muted">Target</span>
                      <input type="number" min={1} value={manTarget} onChange={(e) => setManTarget(e.target.value)} className="h-9 w-full rounded-[6px] px-2.5 font-mono text-sm" />
                    </label>
                  )}
                  <input
                    type="text"
                    value={manCommentary}
                    onChange={(e) => setManCommentary(e.target.value)}
                    placeholder="Commentary note..."
                    className="h-8 w-full rounded-[6px] px-2.5 text-xs"
                  />
                  <Button type="submit" variant="primary" className="w-full" disabled={busy || match.status === 'completed'}>
                    Update Score &amp; Recalculate
                  </Button>
                </form>
              )}

              {/* Safety Controls */}
              <div className="flex flex-wrap gap-2 border-t border-border-subtle pt-3">
                <Button variant="secondary" size="sm" onClick={() => void handleUndo()} disabled={busy || updates.length === 0}>
                  <Undo2 className="h-3.5 w-3.5" />
                  Undo Last
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void handleSwitchInnings(otherInningsNumber)}
                  disabled={busy || match.status === 'completed'}
                >
                  <ArrowRightLeft className="h-3.5 w-3.5" />
                  Switch to {bowlingCode} (Inn {otherInningsNumber})
                </Button>
                <Button variant="danger" size="sm" onClick={() => setResetConfirmOpen(true)} disabled={busy}>
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset Innings
                </Button>
                {match.status !== 'completed' && (
                  <Button variant="outline" size="sm" onClick={() => void handleCompleteMatch()} disabled={busy}>
                    <CheckCircle2 className="h-3.5 w-3.5 text-status-win" />
                    Complete
                  </Button>
                )}
              </div>
            </Surface>

            {/* Score Timeline */}
            <Surface className="flex max-h-[420px] flex-col overflow-hidden p-5 lg:col-span-7">
              <SectionHeader
                title="Score Timeline"
                subtitle={`${updates.length} recorded updates — click Edit to correct any entry`}
              />
              <div className="mt-3 flex-1 overflow-y-auto divide-y divide-border-subtle">
                {updates.length === 0 ? (
                  <div className="py-12 text-center text-xs text-ink-muted">
                    No score updates logged yet. Use the ball-by-ball pad or manual form.
                  </div>
                ) : (
                  [...updates].reverse().map((u) => (
                    <div key={u.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 font-mono font-semibold text-ink tabular-nums">
                          <span>Inn {u.innings_number}</span>
                          <span>{u.overs}.{u.balls}</span>
                          <span className="text-brand-crimson">
                            {u.total_runs}/{u.wickets}
                          </span>
                          {u.is_boundary_four && <Badge tone="info">4</Badge>}
                          {u.is_boundary_six && <Badge tone="crimson">6</Badge>}
                          {(u.wickets_delta ?? 0) > 0 && <Badge tone="danger">W</Badge>}
                        </div>
                        <div className="mt-0.5 truncate text-ink-muted">
                          {u.commentary || 'Score update'}
                          {u.bowler_name ? ` · Bowler: ${u.bowler_name}` : ''}
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setEditUpdate(u);
                          setEditRuns(String(u.total_runs));
                          setEditWickets(String(u.wickets));
                          setEditOvers(String(u.overs));
                          setEditBalls(String(u.balls));
                          setEditComm(u.commentary || '');
                        }}
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))
                )}
              </div>
            </Surface>
          </div>

          {/* Live Match Analytics & Tactical Intelligence */}
          <Surface className="space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <SectionHeader title="Live Match Analytics & Tactical Intelligence" />
              <Tabs
                items={[
                  {
                    id: 'ai_deep',
                    label: 'AI Deep Analysis',
                    icon: isAiEnabled ? (
                      <Sparkles className="h-3.5 w-3.5 text-brand-gold" />
                    ) : (
                      <Lock className="h-3.5 w-3.5 text-ink-muted" />
                    ),
                  },
                  { id: 'probability', label: 'Win Probability' },
                  { id: 'runrate', label: 'CRR vs RRR' },
                  { id: 'worm', label: 'Worm' },
                  { id: 'manhattan', label: 'Manhattan' },
                  { id: 'breakdown', label: 'Boundaries & Wickets' },
                  { id: 'tactics', label: 'Tactical Intel' },
                ]}
                activeId={analyticsTab}
                onChange={(id) =>
                  setAnalyticsTab(id as typeof analyticsTab)
                }
              />
            </div>

            {analyticsTab === 'ai_deep' && (
              !isAiEnabled ? (
                <AiLockedCard
                  title="Deep AI Match Analysis Locked"
                  description="Gemini tactical briefings, next-over callouts, and probability narratives are paused in Without AI Mode. Live scoring, Win Probability, Worm, Manhattan, CRR/RRR, Boundaries & Wickets, and Tactical Intel remain 100% active."
                />
              ) : deepAnalysis ? (
                deepAiMeta?.mode === 'pre_match' ? (
                  <DeepPreMatchReport
                    analysis={deepAnalysis as DeepPreMatchAiAnalysis}
                    meta={deepAiMeta}
                    primaryCode={pbksCode}
                    opponentCode={oppCode}
                  />
                ) : (
                  <DeepLiveMatchReport
                    analysis={deepAnalysis as DeepLiveMatchAiAnalysis}
                    meta={deepAiMeta}
                    primaryCode={pbksCode}
                  />
                )
              ) : (
                <EmptyState
                  icon={<Sparkles className="h-5 w-5 text-brand-gold" />}
                  title={
                    readiness.opponent_count === 0
                      ? `Upload ${oppCode} Excel file to unlock AI match analysis`
                      : 'Run Deep AI Match Analysis'
                  }
                  description={
                    readiness.opponent_count === 0
                      ? `Upload ${oppCode}'s Excel workbook in the Team Files bar above, then click Deep AI Analysis to synthesize both teams' player stats with the live scoreboard.`
                      : 'Combine BOTH teams’ uploaded rosters & stats with live score updates, run rates, momentum swings, and Gemini AI tactical guidance.'
                  }
                  action={
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={deepBusy || readiness.opponent_count === 0}
                      onClick={() => void runDeepMatchAi()}
                    >
                      {deepBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                      {deepBusy ? 'Analyzing...' : 'Generate Deep AI Analysis'}
                    </Button>
                  }
                />
              )
            )}

            {analyticsTab === 'runrate' || analyticsTab === 'manhattan' || analyticsTab === 'breakdown' ? (
              <div className="flex flex-wrap items-center gap-2 border-b border-border-subtle pb-3">
                <span className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                  Innings View:
                </span>
                {([1, 2] as const).map((innNo) => {
                  const innItem = innNo === 1 ? inn1 : inn2;
                  const code = innItem?.batting_team_code || (innNo === 1 ? pbksCode : oppCode);
                  const active = analyticsInnings === innNo;
                  return (
                    <button
                      key={innNo}
                      type="button"
                      onClick={() => setAnalyticsInnings(innNo)}
                      className={`rounded-full border px-3 py-1 text-xs font-semibold transition-control ${
                        active
                          ? 'border-brand-crimson-border bg-brand-crimson-soft text-brand-crimson'
                          : 'border-border-subtle bg-elevated text-ink-secondary hover:border-border-strong hover:text-ink'
                      }`}
                    >
                      Inn {innNo} · {code}
                      {innItem ? ` (${innItem.total_runs}/${innItem.wickets})` : ''}
                    </button>
                  );
                })}
              </div>
            ) : null}

            {analyticsTab === 'probability' && (
              <WinProbTimelineChart
                history={analytics?.win_prob_timeline?.length ? analytics.win_prob_timeline : probHistory}
                primaryCode={pbksCode}
                opponentCode={oppCode}
                height={300}
              />
            )}
            {analyticsTab === 'runrate' && (
              <RunRateComparisonChart data={filteredRrVsRrr} height={280} />
            )}
            {analyticsTab === 'worm' && (
              <WormChart data={wormData} primaryCode={pbksCode} opponentCode={oppCode} height={280} />
            )}
            {analyticsTab === 'manhattan' && (
              <ManhattanChart
                data={filteredOverByOver}
                height={280}
                emptyMessage={summaryOnlyMsg}
              />
            )}
            {analyticsTab === 'breakdown' && (
              <div className="grid gap-5 lg:grid-cols-3">
                <div>
                  <h4 className="mb-2 text-xs font-semibold text-ink-secondary">
                    Boundary &amp; Dot Split ({selectedInnCode})
                  </h4>
                  <BoundaryDotChart summary={scopedBoundaryDotSummary} />
                </div>
                <div>
                  <h4 className="mb-2 text-xs font-semibold text-ink-secondary">
                    Wickets by Phase ({selectedInnCode})
                  </h4>
                  <WicketPhaseChart data={scopedWicketDistribution} />
                </div>
                <div>
                  <h4 className="mb-2 text-xs font-semibold text-ink-secondary">
                    Bowling Economy by Over ({selectedInnCode})
                  </h4>
                  <BowlingEconomyChart
                    data={filteredBowlingByOver}
                    emptyMessage={summaryOnlyMsg}
                  />
                </div>
              </div>
            )}
            {analyticsTab === 'tactics' && (
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="grid gap-3 grid-cols-2">
                  {[
                    { label: 'Recommended Next Bowler', value: analytics?.tactical_intelligence?.recommended_next_bowler || '—' },
                    { label: 'Batter Under Pressure', value: analytics?.tactical_intelligence?.batter_under_pressure || '—' },
                    { label: 'Match Impact MVP', value: (() => {
                      const mvp = analytics?.tactical_intelligence?.top_match_impact_player;
                      if (!mvp) return '—';
                      if (typeof mvp === 'string') return mvp;
                      return mvp.name ? `${mvp.name}${mvp.summary ? ` — ${mvp.summary}` : ''}` : '—';
                    })() },
                    { label: 'Run Rate Status', value: analytics?.tactical_intelligence?.ahead_of_rrr === true ? 'Ahead of RRR' : analytics?.tactical_intelligence?.ahead_of_rrr === false ? 'Behind RRR' : '—' },
                  ].map((item) => (
                    <div key={item.label} className="rounded-[8px] border border-border-subtle bg-elevated p-3.5">
                      <div className="text-[11px] text-ink-muted">{item.label}</div>
                      <div className="mt-1 text-sm font-semibold text-ink">{item.value}</div>
                    </div>
                  ))}
                </div>
                <div className="rounded-[8px] border border-border-subtle bg-elevated p-4">
                  <h4 className="mb-2 text-xs font-semibold text-ink">Data-Backed Observations</h4>
                  {analytics?.tactical_intelligence?.observations?.length ? (
                    <ul className="list-disc pl-4 space-y-1 text-xs text-ink-secondary">
                      {analytics.tactical_intelligence.observations.map((o, i) => (
                        <li key={i}>{o}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-ink-muted">Log more overs to surface tactical observations.</p>
                  )}
                </div>
              </div>
            )}
          </Surface>
        </>
      )}

      {/* Create Match Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create New Match"
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleCreateMatch} className="space-y-3">
          <label className="block text-xs">
            <span className="mb-1 block font-medium text-ink-secondary">Match Title</span>
            <input type="text" value={newName} onChange={(e) => setNewName(e.target.value)} className="h-9 w-full rounded-[6px] px-3 text-sm" required />
          </label>
          <div className="grid gap-3 grid-cols-2">
            <label className="block text-xs">
              <span className="mb-1 block font-medium text-ink-secondary">Opponent</span>
              <select value={newOpponentId} onChange={(e) => setNewOpponentId(e.target.value)} className="h-9 w-full rounded-[6px] px-2.5 text-xs">
                {opponents.map((t) => {
                  const cnt = Number(t.player_count ?? 0);
                  return (
                    <option key={t.id} value={t.id}>
                      {t.code} — {t.name} ({cnt > 0 ? `${cnt} players` : 'No file yet'})
                    </option>
                  );
                })}
              </select>
            </label>
            <label className="block text-xs">
              <span className="mb-1 block font-medium text-ink-secondary">{teamCode} Playing XI</span>
              <select value={newPbksSquadId} onChange={(e) => setNewPbksSquadId(e.target.value)} className="h-9 w-full rounded-[6px] px-2.5 text-xs">
                <option value="">Default Squad</option>
                {squads.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </label>
            <label className="block text-xs">
              <span className="mb-1 block font-medium text-ink-secondary">Venue</span>
              <input type="text" value={newVenue} onChange={(e) => setNewVenue(e.target.value)} className="h-9 w-full rounded-[6px] px-3 text-xs leading-9" />
            </label>
            <label className="block text-xs">
              <span className="mb-1 block font-medium text-ink-secondary">Pitch Type</span>
              <select value={newPitch} onChange={(e) => setNewPitch(e.target.value)} className="h-9 w-full rounded-[6px] px-2.5 text-xs">
                <option value="Balanced">Balanced</option>
                <option value="Batting-friendly">Batting-friendly</option>
                <option value="Pace-friendly">Pace-friendly</option>
                <option value="Spin-friendly">Spin-friendly</option>
              </select>
            </label>
            <label className="block text-xs">
              <span className="mb-1 block font-medium text-ink-secondary">Format</span>
              <select value={newFormat} onChange={(e) => setNewFormat(e.target.value as 'T20' | 'ODI')} className="h-9 w-full rounded-[6px] px-2.5 text-xs">
                <option value="T20">T20 (20 Overs)</option>
                <option value="ODI">ODI (50 Overs)</option>
              </select>
            </label>
            <label className="block text-xs">
              <span className="mb-1 block font-medium text-ink-secondary">Batting First</span>
              <select value={newBattingFirst} onChange={(e) => setNewBattingFirst(e.target.value as 'PBKS' | 'OPP')} className="h-9 w-full rounded-[6px] px-2.5 text-xs">
                <option value="PBKS">{teamCode}</option>
                <option value="OPP">Opponent</option>
              </select>
            </label>
          </div>
          <label className="flex items-center gap-2 text-xs text-ink-secondary">
            <input type="checkbox" checked={newDew} onChange={(e) => setNewDew(e.target.checked)} className="accent-brand-crimson" />
            Dew factor expected in 2nd innings
          </label>
          <TeamFileUploadCard
            team={newOpponentTeam}
            label={newOpponentTeam ? `Upload ${newOpponentTeam.code} Excel File (.xlsx/.xls)` : 'Upload Opponent Excel File'}
            allowCreateTeam
            format={newFormat}
            compact
            onUploaded={(res) => setNewOpponentId(res.team.id)}
          />
          {newOpponentTeam && Number(newOpponentTeam.player_count ?? 0) === 0 && (
            <p className="text-[11px] text-status-warn">
              No players uploaded for {newOpponentTeam.code} yet. You can upload above now or inside Match Centre — win probabilities stay blank until both teams&apos; files are loaded.
            </p>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={busy}>Create &amp; Start Match</Button>
          </div>
        </form>
      </Modal>

      {/* Edit Score Update Modal */}
      <Modal
        open={Boolean(editUpdate)}
        onClose={() => setEditUpdate(null)}
        title="Edit Score Update"
        subtitle="Correcting this entry recalculates innings totals and win probabilities"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleSaveEditUpdate} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs">
              <span className="mb-1 block text-ink-muted">Total Runs</span>
              <input type="number" min={0} value={editRuns} onChange={(e) => setEditRuns(e.target.value)} className="h-9 w-full rounded-[6px] px-2.5 font-mono text-sm" />
            </label>
            <label className="text-xs">
              <span className="mb-1 block text-ink-muted">Wickets</span>
              <input type="number" min={0} max={10} value={editWickets} onChange={(e) => setEditWickets(e.target.value)} className="h-9 w-full rounded-[6px] px-2.5 font-mono text-sm" />
            </label>
            <label className="text-xs">
              <span className="mb-1 block text-ink-muted">Overs</span>
              <input type="number" min={0} value={editOvers} onChange={(e) => setEditOvers(e.target.value)} className="h-9 w-full rounded-[6px] px-2.5 font-mono text-sm" />
            </label>
            <label className="text-xs">
              <span className="mb-1 block text-ink-muted">Balls</span>
              <input type="number" min={0} max={5} value={editBalls} onChange={(e) => setEditBalls(e.target.value)} className="h-9 w-full rounded-[6px] px-2.5 font-mono text-sm" />
            </label>
          </div>
          <input
            type="text"
            value={editComm}
            onChange={(e) => setEditComm(e.target.value)}
            placeholder="Commentary"
            className="h-9 w-full rounded-[6px] px-2.5 text-xs"
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setEditUpdate(null)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={busy}>Save Correction</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={resetConfirmOpen}
        onClose={() => setResetConfirmOpen(false)}
        onConfirm={() => void handleResetInnings()}
        title={`Reset Innings ${activeInn?.innings_number ?? 1}?`}
        description="This clears all recorded score updates for the current innings and resets the score to 0/0 (0.0 overs)."
        confirmLabel="Confirm Reset"
        busy={busy}
      />

      <ConfirmDialog
        open={deleteMatchConfirmOpen}
        onClose={() => setDeleteMatchConfirmOpen(false)}
        onConfirm={() => void handleDeleteMatch()}
        title={`Delete "${match?.name || 'Match'}"?`}
        description="This permanently removes this match along with both innings, all recorded score updates, playing XIs, and its win-probability history."
        confirmLabel="Delete Match"
        busy={busy}
      />
    </div>
  );
};
