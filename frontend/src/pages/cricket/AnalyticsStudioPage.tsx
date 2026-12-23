import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  BarChart3,
  FileSpreadsheet,
  FlaskConical,
  Lock,
  Send,
  Sparkles,
  Upload,
} from 'lucide-react';
import { cricketApi } from '../../api/cricketClient';
import { useCricket } from '../../context/CricketContext';
import { AiLockedCard } from '../../components/ui/AiLockedCard';
import {
  Badge,
  Button,
  EmptyState,
  NoticeBanner,
  SectionHeader,
  Surface,
  Tabs,
} from '../../components/ui/Primitives';
import {
  BattingBowlingContributionChart,
  PlayerRadarChart,
  RoleBreakdownChart,
} from '../../components/cricket/CricketCharts';
import { DataImportPage } from '../DataImportPage';
import { AnalysisWorkspacePage } from '../AnalysisWorkspacePage';
import { VisualizationStudioPage } from '../VisualizationStudioPage';
import type { CricketAiMessage, CricketPlayer } from '../../types/cricket';

const STARTER_PROMPTS = [
  'Why is PBKS favoured in the current matchup?',
  'Which PBKS player is in the best form?',
  'Compare our two top playing XIs',
  'Analyse our bowling combination and phase balance',
  'Explain the current win probability drivers',
];

export const AnalyticsStudioPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { primaryTeam, teamName, teamCode, dashboard, isAiEnabled } = useCricket();

  const initialTab = searchParams.get('tab') || 'cricket';
  const [tab, setTab] = useState<'cricket' | 'ai' | 'excel'>(
    initialTab === 'ai' || initialTab === 'excel' ? initialTab : 'cricket',
  );
  const [excelSub, setExcelSub] = useState<'import' | 'workspace' | 'viz'>('import');

  const [players, setPlayers] = useState<CricketPlayer[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Cricket AI Chat
  const [messages, setMessages] = useState<CricketAiMessage[]>([]);
  const [question, setQuestion] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiFallback, setAiFallback] = useState<string | null>(null);

  useEffect(() => {
    const t = searchParams.get('tab');
    if (t === 'ai' || t === 'excel' || t === 'cricket') setTab(t);
  }, [searchParams]);

  useEffect(() => {
    if (primaryTeam?.id) {
      cricketApi
        .listPlayers({ team_id: primaryTeam.id, include_eval: true })
        .then((list) => {
          setPlayers(list);
          const withEval = list.filter((p) => p.evaluation?.radar?.length);
          setSelectedIds(withEval.slice(0, 3).map((p) => p.id));
        })
        .catch(() => null);
    }
    cricketApi
      .getCricketAiHistory()
      .then((h) => setMessages(h))
      .catch(() => null);
  }, [primaryTeam?.id]);

  const handleTabChange = (next: string) => {
    const val = next as 'cricket' | 'ai' | 'excel';
    setTab(val);
    setSearchParams({ tab: val });
  };

  const handleAsk = async (promptText?: string) => {
    const q = (promptText ?? question).trim();
    if (!q || aiBusy) return;
    setQuestion('');
    setAiBusy(true);
    setAiFallback(null);
    setMessages((prev) => [...prev, { role: 'user', content: q }]);
    try {
      const res = await cricketApi.askCricketAi({
        question: q,
        match_id: dashboard?.active_match?.id || null,
      });
      if (res.fallback) {
        setAiFallback(res.error || 'Gemini AI unavailable — showing grounded deterministic summary.');
      }
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: res.answer,
          model: res.model,
          fallback: res.fallback,
          grounded_facts: res.grounded_facts,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: err instanceof Error ? err.message : 'Unable to reach Cricket Analyst.',
          fallback: true,
        },
      ]);
    } finally {
      setAiBusy(false);
    }
  };

  const radarPlayers = players.filter((p) => selectedIds.includes(p.id) && p.evaluation?.radar?.length);
  const contributionData = players
    .filter(
      (p) =>
        p.evaluation?.all_rounder_metrics?.batting_contribution ||
        p.evaluation?.batting_metrics?.batting_efficiency ||
        p.evaluation?.bowling_metrics?.bowling_effectiveness,
    )
    .slice(0, 10)
    .map((p) => ({
      name: p.full_name.split(' ').slice(-1)[0],
      batting: Number(
        p.evaluation?.all_rounder_metrics?.batting_contribution ??
          p.evaluation?.batting_metrics?.batting_efficiency ??
          0,
      ),
      bowling: Number(
        p.evaluation?.all_rounder_metrics?.bowling_contribution ??
          p.evaluation?.bowling_metrics?.bowling_effectiveness ??
          0,
      ),
    }));

  const roleCounts = players.reduce<Record<string, number>>((acc, p) => {
    acc[p.role] = (acc[p.role] || 0) + 1;
    return acc;
  }, {});

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-ink-secondary">
          Multi-chart cricket analytics, Gemini Cricket Analyst, and general Excel BI workbench
        </p>
        <Tabs
          items={[
            { id: 'cricket', label: 'Cricket Visualizations', icon: <BarChart3 className="h-3.5 w-3.5" /> },
            {
              id: 'ai',
              label: 'AI Cricket Analyst',
              icon: isAiEnabled ? (
                <Sparkles className="h-3.5 w-3.5" />
              ) : (
                <Lock className="h-3.5 w-3.5 text-ink-muted" />
              ),
            },
            { id: 'excel', label: 'General Excel Workbench', icon: <FileSpreadsheet className="h-3.5 w-3.5" /> },
          ]}
          activeId={tab}
          onChange={handleTabChange}
        />
      </div>

      {tab === 'cricket' && (
        <div className="space-y-5">
          <Surface className="p-5">
            <SectionHeader
              title="Multi-Player Radar Comparison"
              subtitle="Pick up to 3 rated PBKS players to compare skill profiles"
            />
            <div className="mt-3 flex flex-wrap gap-1.5">
              {players.map((p) => {
                const rated = Boolean(p.evaluation?.radar?.length);
                const selected = selectedIds.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    disabled={!rated}
                    onClick={() =>
                      setSelectedIds((prev) =>
                        prev.includes(p.id)
                          ? prev.filter((x) => x !== p.id)
                          : prev.length < 3
                            ? [...prev, p.id]
                            : prev,
                      )
                    }
                    title={rated ? `Compare ${p.full_name}` : `${p.full_name} — no recorded stats yet`}
                    className={`inline-flex items-center gap-1.5 rounded-[6px] border px-2.5 py-1 text-xs font-medium transition-control ${
                      !rated
                        ? 'cursor-not-allowed border-border-subtle bg-subtle text-ink-secondary'
                        : selected
                          ? 'border-brand-crimson bg-brand-crimson-soft text-ink'
                          : 'border-border-subtle bg-elevated text-ink-secondary hover:text-ink'
                    }`}
                  >
                    {!rated && (
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full bg-ink-muted"
                        aria-hidden="true"
                      />
                    )}
                    {p.full_name}
                  </button>
                );
              })}
            </div>
            <div className="mt-4">
              {radarPlayers.length === 0 ? (
                <EmptyState
                  icon={<BarChart3 className="h-5 w-5" />}
                  title="No rated player profiles yet"
                  description="Import player statistics in Squad Management to unlock multi-player radar and contribution charts."
                />
              ) : (
                <PlayerRadarChart
                  series={radarPlayers.map((p) => ({
                    name: p.full_name,
                    points: p.evaluation!.radar!,
                  }))}
                  height={330}
                />
              )}
            </div>
          </Surface>

          <div className="grid gap-5 lg:grid-cols-2">
            <Surface className="p-5">
              <SectionHeader
                title="Batting vs Bowling Contribution"
                subtitle="Across PBKS squad members with recorded stats"
              />
              <div className="mt-3">
                <BattingBowlingContributionChart data={contributionData} height={270} />
              </div>
            </Surface>

            <Surface className="p-5">
              <SectionHeader
                title="PBKS Squad Composition"
                subtitle="Live breakdown by primary player role"
              />
              <div className="mt-3">
                <RoleBreakdownChart roleCounts={roleCounts} height={260} showLegend />
              </div>
            </Surface>
          </div>
        </div>
      )}

      {tab === 'ai' && (
        !isAiEnabled ? (
          <AiLockedCard
            title="Gemini Cricket Analyst Locked"
            description="Conversational AI Q&A is paused while running in Without AI Mode. Cricket Visualizations and the General Excel BI Workbench remain 100% unlocked."
          />
        ) : (
        <Surface className="flex h-[620px] flex-col overflow-hidden">
          <div className="border-b border-border-subtle px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-brand-crimson" />
              <span className="font-display text-lg font-bold text-ink">
                Gemini Cricket Analyst
              </span>
              <Badge tone="silver">gemini-3.5-flash-lite</Badge>
            </div>
            <span className="text-xs text-ink-muted">
              Grounded strictly on KINGSIQ database stats &amp; live match context
            </span>
          </div>

          {aiFallback && (
            <div className="px-5 pt-3">
              <NoticeBanner tone="warning">{aiFallback}</NoticeBanner>
            </div>
          )}

          <div className="flex-1 space-y-3 overflow-y-auto p-5">
            {messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-center">
                <Sparkles className="h-7 w-7 text-brand-crimson" />
                <h3 className="mt-3 font-display text-xl font-bold text-ink">
                  Ask anything about {teamName}
                </h3>
                <p className="mt-1 max-w-md text-xs text-ink-secondary">
                  Responses cite recorded stats, ratings, and live probability factors directly — zero hallucinated records.
                </p>
                <div className="mt-5 flex max-w-2xl flex-wrap justify-center gap-2">
                  {STARTER_PROMPTS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => void handleAsk(p)}
                      className="rounded-full border border-border-subtle bg-elevated px-3.5 py-1.5 text-xs text-ink-secondary transition-control hover:border-brand-crimson-border hover:text-ink"
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((m, i) => (
                <div
                  key={m.id || i}
                  className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[82%] rounded-[10px] px-4 py-3 text-[13px] leading-relaxed ${
                      m.role === 'user'
                        ? 'bg-brand-crimson text-white'
                        : 'border border-border-subtle bg-elevated text-ink'
                    }`}
                  >
                    <div className="whitespace-pre-wrap">{m.content}</div>
                    {m.role === 'assistant' && m.model && (
                      <div className="mt-2 flex items-center gap-2 font-mono text-[10px] text-ink-muted">
                        <span>{m.model}</span>
                        {m.fallback && <Badge tone="warn">Fallback</Badge>}
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleAsk();
            }}
            className="flex items-center gap-2 border-t border-border-subtle p-4"
          >
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder={`Ask about ${teamCode} form, Playing XI balance, opponent matchups, or win probability...`}
              className="h-10 flex-1 rounded-[8px] px-3.5 text-sm"
            />
            <Button type="submit" variant="primary" size="lg" disabled={aiBusy || !question.trim()}>
              <Send className="h-4 w-4" />
              {aiBusy ? 'Thinking...' : 'Ask'}
            </Button>
          </form>
        </Surface>
        )
      )}

      {tab === 'excel' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: 'import', label: 'Data Import', icon: <Upload className="h-3.5 w-3.5" /> },
                { id: 'workspace', label: 'Analysis Workspace', icon: <FlaskConical className="h-3.5 w-3.5" /> },
                { id: 'viz', label: 'Visualization Studio', icon: <BarChart3 className="h-3.5 w-3.5" /> },
              ].map((sub) => {
                const active = excelSub === sub.id;
                return (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => setExcelSub(sub.id as 'import' | 'workspace' | 'viz')}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-control ${
                      active
                        ? 'border-brand-crimson-border bg-brand-crimson-soft text-ink'
                        : 'border-transparent bg-subtle text-ink-secondary hover:text-ink'
                    }`}
                  >
                    {sub.icon}
                    {sub.label}
                  </button>
                );
              })}
            </div>
            <Badge tone="neutral">General Excel BI</Badge>
          </div>
          {excelSub === 'import' && <DataImportPage />}
          {excelSub === 'workspace' && <AnalysisWorkspacePage />}
          {excelSub === 'viz' && <VisualizationStudioPage />}
        </div>
      )}
    </div>
  );
};
