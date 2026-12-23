import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bot,
  Loader2,
  RefreshCw,
  Send,
  Sparkles,
  Upload,
  User,
} from 'lucide-react';
import { api } from '../api/client';
import { useApp } from '../context/AppContext';
import { useCricket } from '../context/CricketContext';
import { AiLockedCard } from '../components/ui/AiLockedCard';
import type { AiMessage, AiSummaryResponse, GroundedFact } from '../types/api';
import {
  Badge,
  Button,
  EmptyState,
  NoticeBanner,
  Skeleton,
  Surface,
} from '../components/ui/Primitives';
import { formatDate, formatNumber, formatPValue } from '../utils/format';

function normalizeFacts(facts: AiMessage['grounded_facts']): GroundedFact[] {
  if (!facts) return [];
  if (Array.isArray(facts)) return facts;
  if (typeof facts !== 'object') return [];

  const obj = facts as Record<string, unknown>;
  const out: GroundedFact[] = [];

  // relevant_stats: dict keyed by column name OR array of stat objects
  const relStats = obj.relevant_stats;
  if (relStats && typeof relStats === 'object' && !Array.isArray(relStats)) {
    for (const [col, stats] of Object.entries(relStats as Record<string, unknown>)) {
      if (!stats || typeof stats !== 'object') continue;
      const st = stats as Record<string, unknown>;
      if (typeof st.mean === 'number') {
        out.push({ label: `${col} mean`, value: st.mean });
      }
      if (typeof st.median === 'number') {
        out.push({ label: `${col} median`, value: st.median });
      }
    }
  } else if (Array.isArray(relStats)) {
    for (const item of relStats.slice(0, 4)) {
      if (!item || typeof item !== 'object') continue;
      const st = item as Record<string, unknown>;
      const col = String(st.column ?? st.name ?? 'Stat');
      if (typeof st.mean === 'number') {
        out.push({ label: `${col} mean`, value: st.mean });
      }
    }
  }

  // correlations
  if (Array.isArray(obj.correlations)) {
    for (const c of obj.correlations.slice(0, 3)) {
      if (!c || typeof c !== 'object') continue;
      const co = c as Record<string, unknown>;
      const a = String(co.col_a ?? co.column_a ?? co.x ?? '');
      const b = String(co.col_b ?? co.column_b ?? co.y ?? '');
      const r = co.pearson_r ?? co.r;
      const p = co.pearson_p ?? co.p_value;
      if (a && b && typeof r === 'number') {
        out.push({
          label: `r(${a}, ${b})`,
          value: r,
          p_value: typeof p === 'number' ? p : null,
        });
      }
    }
  }

  // anomalies
  if (Array.isArray(obj.anomalies)) {
    for (const an of obj.anomalies.slice(0, 2)) {
      if (!an || typeof an !== 'object') continue;
      const ao = an as Record<string, unknown>;
      const col = String(ao.column ?? ao.name ?? 'Outliers');
      const cnt = ao.iqr_count ?? ao.outlier_count ?? ao.count;
      if (typeof cnt === 'number') {
        out.push({ label: `${col} outliers`, value: cnt });
      }
    }
  }

  // top_groups
  if (Array.isArray(obj.top_groups)) {
    for (const g of obj.top_groups.slice(0, 3)) {
      if (!g || typeof g !== 'object') continue;
      const go = g as Record<string, unknown>;
      const label = String(go.group ?? go.category ?? go.column ?? 'Top group');
      const val = go.mean ?? go.sum ?? go.value ?? go.count;
      if (typeof val === 'number') {
        out.push({ label, value: val });
      }
    }
  }

  // Fallback for flat key/value objects (excluding prose summary_text / fallback metadata)
  if (out.length === 0) {
    for (const [key, val] of Object.entries(obj)) {
      if (['summary_text', 'fallback', 'error'].includes(key)) continue;
      if (typeof val === 'number') {
        out.push({ label: key, value: val });
      }
    }
  }

  return out;
}

export const AiInsightsPage: React.FC = () => {
  const navigate = useNavigate();
  const { activeSession, activeSessionId } = useApp();
  const { isAiEnabled } = useCricket();
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const payload = activeSession?.analysis_payload;

  const [summary, setSummary] = useState<AiSummaryResponse | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const [aiOfflineNotice, setAiOfflineNotice] = useState<string | null>(null);

  const loadSummary = useCallback(
    async (regenerate = false) => {
      if (!activeSessionId) return;
      setSummaryLoading(true);
      setSummaryError(null);
      try {
        const res = await api.getAiSummary(activeSessionId, regenerate);
        setSummary(res);
        if (res.available === false || res.fallback) {
          setAiOfflineNotice(
            res.error || 'Gemini AI is currently unavailable or rate-limited.',
          );
        } else {
          setAiOfflineNotice(null);
        }
      } catch (err) {
        setSummaryError(err instanceof Error ? err.message : 'Failed to load executive summary');
      } finally {
        setSummaryLoading(false);
      }
    },
    [activeSessionId],
  );

  const loadHistory = useCallback(async () => {
    if (!activeSessionId) return;
    setHistoryLoading(true);
    try {
      const res = await api.getAiHistory(activeSessionId);
      setMessages(Array.isArray(res.messages) ? res.messages : []);
    } catch {
      setMessages([]);
    } finally {
      setHistoryLoading(false);
    }
  }, [activeSessionId]);

  useEffect(() => {
    if (!isAiEnabled) return;
    if (!activeSessionId || !payload) {
      setSummary(null);
      setMessages([]);
      return;
    }
    void loadSummary(false);
    void loadHistory();
  }, [activeSessionId, payload, isAiEnabled, loadSummary, loadHistory]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, asking]);

  const starterQuestions = useMemo(() => {
    const base = ['What are the most important findings in this dataset?'];
    const cols = payload?.columns || [];
    const numCol = cols.find(
      (c) => c.semantic_type === 'numeric_continuous' || c.semantic_type === 'numeric_discrete',
    )?.name;
    const catCol = cols.find((c) => c.semantic_type === 'categorical')?.name;
    if (catCol && numCol) {
      base.push(`Which ${catCol} has the highest average ${numCol}?`);
    } else {
      base.push('Which category shows the strongest performance?');
    }
    if (numCol) {
      base.push(`Identify unusual values or outliers in ${numCol}.`);
    } else {
      base.push('Are there notable outliers or data quality issues?');
    }
    if (payload?.correlations?.significant_pairs?.length) {
      base.push('Explain the strongest statistically significant correlations.');
    } else {
      base.push('Summarize the overall data quality and recommended next steps.');
    }
    return base;
  }, [payload]);

  const handleAsk = async (text?: string) => {
    const q = (text ?? question).trim();
    if (!q || !activeSessionId || asking) return;
    setQuestion('');
    setAskError(null);
    setAsking(true);

    const optimisticUser: AiMessage = {
      id: `tmp-${Date.now()}`,
      role: 'user',
      content: q,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUser]);

    try {
      const res = await api.askAi(activeSessionId, q);
      if (res.available === false || res.fallback) {
        setAiOfflineNotice(res.error || 'Gemini AI returned a deterministic fallback response.');
      }
      const assistantMsg: AiMessage = {
        id: res.message_id || `asst-${Date.now()}`,
        role: 'assistant',
        content: res.answer,
        model_used: res.model || null,
        grounded_facts: res.grounded_facts || null,
        created_at: new Date().toISOString(),
        fallback: res.fallback,
        error: res.error,
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      setAskError(err instanceof Error ? err.message : 'Failed to ask AI assistant');
    } finally {
      setAsking(false);
    }
  };

  if (!isAiEnabled) {
    return (
      <div className="flex flex-col gap-6">
        <div>
          <h2 className="text-[22px] font-semibold tracking-tight text-ink">AI Insights</h2>
          <p className="mt-1 text-[13px] text-ink-secondary">
            Grounded natural-language analysis strictly backed by Python statistical computations.
          </p>
        </div>
        <AiLockedCard
          title="Dataset AI Summary & Q&A Locked"
          description="Gemini executive summaries and interactive Q&A are paused in Without AI Mode. Import, Analysis Workspace, Python statistics, and Visualization Studio continue working 100%."
        />
      </div>
    );
  }

  if (!activeSession || !payload) {
    return (
      <EmptyState
        icon={<Sparkles className="h-5 w-5" />}
        title="No active dataset for AI Insights"
        description="Import an Excel dataset or select a completed session to generate an executive summary and ask grounded statistical questions."
        action={
          <Button variant="primary" onClick={() => navigate('/import')}>
            <Upload className="h-4 w-4" />
            Import Excel Dataset
          </Button>
        }
      />
    );
  }

  const summaryText = summary?.summary || summary?.executive_summary || '';
  const showOfflineBanner =
    aiOfflineNotice || summary?.available === false || summary?.fallback === true;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h2 className="text-[22px] font-semibold tracking-tight text-ink">AI Insights</h2>
          <p className="mt-1 text-[13px] text-ink-secondary">
            Grounded natural-language analysis strictly backed by Python statistical computations.
          </p>
        </div>
        <Button
          size="sm"
          variant="secondary"
          disabled={summaryLoading}
          onClick={() => void loadSummary(true)}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${summaryLoading ? 'animate-spin' : ''}`} />
          Regenerate Summary
        </Button>
      </div>

      {showOfflineBanner && (
        <NoticeBanner tone="warning" title="Gemini AI unavailable — fallback mode active">
          {aiOfflineNotice ||
            'Gemini could not be reached or hit a rate limit. Core Python statistical analytics, visualizations, and reports remain 100% functional.'}
        </NoticeBanner>
      )}

      {/* Executive Summary Card */}
      <Surface padded className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#3B82F6]" />
            <h3 className="text-[15px] font-semibold text-ink">Executive Summary</h3>
          </div>
          {summary && (
            <Badge tone={summary.available && !summary.fallback ? 'emerald' : 'amber'}>
              {summary.model || 'Deterministic Fallback'}
            </Badge>
          )}
        </div>

        {summaryLoading ? (
          <div className="space-y-2.5">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-11/12" />
            <Skeleton className="h-4 w-4/5" />
          </div>
        ) : summaryError ? (
          <NoticeBanner tone="error" title="Could not generate summary">
            {summaryError}
          </NoticeBanner>
        ) : (
          <div className="space-y-4">
            <div className="whitespace-pre-wrap text-[13.5px] leading-relaxed text-ink-secondary">
              {summaryText || 'Click Regenerate Summary to build an executive summary for this session.'}
            </div>

            {summary?.key_takeaways && summary.key_takeaways.length > 0 && (
              <div className="border-t border-border-subtle pt-3">
                <div className="mb-2 text-xs font-semibold text-ink">Key Takeaways</div>
                <ul className="grid grid-cols-1 gap-2 md:grid-cols-2">
                  {summary.key_takeaways.map((tk, i) => (
                    <li
                      key={i}
                      className="flex items-start gap-2 text-[13px] leading-relaxed text-ink-secondary"
                    >
                      <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#10B981]" />
                      <span>{tk}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {summary?.caveats && summary.caveats.length > 0 && (
              <div className="border-t border-border-subtle pt-3">
                <div className="mb-1.5 text-xs font-semibold text-[#FBBF24]">Caveats &amp; Limitations</div>
                <ul className="space-y-1 text-xs text-ink-secondary">
                  {summary.caveats.map((cv, i) => (
                    <li key={i}>• {cv}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </Surface>

      {/* Interactive Q&A Assistant */}
      <Surface className="flex flex-col overflow-hidden">
        <div className="border-b border-border-subtle px-5 py-3.5">
          <h3 className="text-[15px] font-semibold text-ink">Dataset Q&amp;A Assistant</h3>
          <p className="mt-0.5 text-xs text-ink-secondary">
            Questions are answered using verified Python data slices alongside grounded citations.
          </p>
        </div>

        {/* Starter questions */}
        <div className="flex flex-wrap gap-2 border-b border-border-subtle bg-elevated px-5 py-3">
          {starterQuestions.map((sq) => (
            <button
              key={sq}
              type="button"
              disabled={asking}
              onClick={() => void handleAsk(sq)}
              className="rounded-full border border-border-strong bg-surface px-3 py-1 text-xs text-ink-secondary transition-control hover:border-[#3B82F6] hover:text-ink disabled:opacity-50"
            >
              {sq}
            </button>
          ))}
        </div>

        {/* Chat transcript */}
        <div className="max-h-[460px] min-h-[260px] space-y-4 overflow-y-auto p-5">
          {historyLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-12 w-2/3" />
              <Skeleton className="h-16 w-4/5" />
            </div>
          ) : messages.length === 0 ? (
            <div className="py-10 text-center text-sm text-ink-muted">
              Ask a question below or pick a starter prompt to begin exploring this dataset.
            </div>
          ) : (
            messages.map((msg, idx) => {
              const isUser = msg.role === 'user';
              const facts = normalizeFacts(msg.grounded_facts);
              return (
                <div
                  key={msg.id || idx}
                  className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  {!isUser && (
                    <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] border border-border-strong bg-elevated text-[#3B82F6]">
                      <Bot className="h-4 w-4" />
                    </div>
                  )}
                  <div
                    className={`max-w-[82%] rounded-[8px] border px-4 py-3 text-[13px] leading-relaxed ${
                      isUser
                        ? 'border-[rgba(59,130,246,0.35)] bg-[rgba(59,130,246,0.14)] text-ink'
                        : 'border-border-subtle bg-elevated text-ink-secondary'
                    }`}
                  >
                    <div className="whitespace-pre-wrap">{msg.content}</div>

                    {!isUser && facts.length > 0 && (
                      <div className="mt-3 border-t border-border-strong pt-2.5">
                        <div className="mb-1.5 text-[11px] font-medium text-ink-secondary">
                          Grounded Statistical Evidence
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {facts.slice(0, 8).map((fact, fi) => (
                            <span
                              key={fi}
                              className="inline-flex items-center gap-1.5 rounded-[4px] border border-border-strong bg-elevated px-2 py-0.5 font-mono text-[11px] tabular-nums text-ink-secondary"
                            >
                              <span className="text-ink-secondary">
                                {fact.label || fact.metric || 'Fact'}
                              </span>
                              {fact.value !== undefined && fact.value !== null && (
                                <span className="text-[#60A5FA]">{formatNumber(fact.value, 3)}</span>
                              )}
                              {fact.p_value !== undefined && fact.p_value !== null && (
                                <span>p={formatPValue(fact.p_value)}</span>
                              )}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="mt-2 flex items-center justify-between gap-4 text-[10px] text-ink-muted">
                      <span>{msg.model_used || (isUser ? 'You' : '')}</span>
                      <span>{formatDate(msg.created_at)}</span>
                    </div>
                  </div>
                  {isUser && (
                    <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] border border-border-strong bg-elevated text-ink-secondary">
                      <User className="h-4 w-4" />
                    </div>
                  )}
                </div>
              );
            })
          )}
          {asking && (
            <div className="flex items-center gap-2.5 text-xs text-ink-secondary">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#3B82F6]" />
              Querying Python data slice and generating grounded answer...
            </div>
          )}
          <div ref={chatEndRef} />
        </div>

        {askError && (
          <div className="px-5 pb-3">
            <NoticeBanner tone="error">{askError}</NoticeBanner>
          </div>
        )}

        {/* Prompt input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleAsk();
          }}
          className="flex items-center gap-2 border-t border-border-subtle bg-elevated px-4 py-3"
        >
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask a question about trends, correlations, outliers, or categories..."
            disabled={asking}
            className="h-9 min-w-0 flex-1 rounded-[6px] px-3 text-[13px]"
          />
          <Button type="submit" variant="primary" size="md" disabled={asking || !question.trim()}>
            <Send className="h-3.5 w-3.5" />
            Ask
          </Button>
        </form>
      </Surface>
    </div>
  );
};
