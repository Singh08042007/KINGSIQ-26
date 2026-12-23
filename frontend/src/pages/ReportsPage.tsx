import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Download,
  Eye,
  FileBarChart2,
  FileCode2,
  FileJson,
  FileSpreadsheet,
  FileText,
  Loader2,
  Printer,
  Save,
  Sparkles,
  Upload,
} from 'lucide-react';
import { api } from '../api/client';
import { useApp } from '../context/AppContext';
import type { AutomatedInsight, ChartConfigForReport, SavedReport } from '../types/api';
import {
  Badge,
  Button,
  EmptyState,
  Modal,
  NoticeBanner,
  Skeleton,
  Surface,
} from '../components/ui/Primitives';
import { formatDate } from '../utils/format';

function extractReports(res: { reports: SavedReport[] } | SavedReport[]): SavedReport[] {
  if (Array.isArray(res)) return res;
  if (res && Array.isArray(res.reports)) return res.reports;
  return [];
}

export const ReportsPage: React.FC = () => {
  const navigate = useNavigate();
  const { activeSession, activeSessionId, pushToast } = useApp();
  const payload = activeSession?.analysis_payload;

  const [scope, setScope] = useState<'session' | 'all'>('session');
  const [reports, setReports] = useState<SavedReport[]>([]);
  const [reportsLoading, setReportsLoading] = useState(false);
  const [reportsError, setReportsError] = useState<string | null>(null);

  // Composer state
  const [title, setTitle] = useState('');
  const [execSummary, setExecSummary] = useState('');
  const [selectedInsightIds, setSelectedInsightIds] = useState<Set<string>>(new Set());
  const [selectedChartKeys, setSelectedChartKeys] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [prefillingAi, setPrefillingAi] = useState(false);

  // Preview modal
  const [previewReport, setPreviewReport] = useState<SavedReport | null>(null);

  const insights: AutomatedInsight[] = payload?.insights || [];
  const recommendedCharts = payload?.recommended_charts || [];

  // Initialize composer defaults when active session changes
  useEffect(() => {
    if (!activeSession || !payload) {
      setTitle('');
      setExecSummary('');
      setSelectedInsightIds(new Set());
      setSelectedChartKeys(new Set());
      return;
    }
    const name = activeSession.original_filename || activeSession.filename || 'Dataset';
    setTitle(`${name} — ${activeSession.sheet_name} Analysis Report`);
    setExecSummary('');
    setSelectedInsightIds(new Set(payload.insights.slice(0, 6).map((i) => i.id)));
    setSelectedChartKeys(
      new Set(payload.recommended_charts.slice(0, 4).map((c, idx) => c.id || `${c.chart_type}-${idx}`)),
    );
  }, [activeSession, payload]);

  const loadReports = useCallback(async () => {
    setReportsLoading(true);
    setReportsError(null);
    try {
      const res =
        scope === 'session' && activeSessionId
          ? await api.listSessionReports(activeSessionId)
          : await api.listAllReports();
      setReports(extractReports(res));
    } catch (err) {
      setReportsError(err instanceof Error ? err.message : 'Failed to load reports');
    } finally {
      setReportsLoading(false);
    }
  }, [activeSessionId, scope]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  const handlePrefillSummary = async () => {
    if (!activeSessionId) return;
    setPrefillingAi(true);
    try {
      const res = await api.getAiSummary(activeSessionId, false);
      const text = res.summary || res.executive_summary || '';
      if (text) {
        setExecSummary(text);
        pushToast({
          tone: 'success',
          title: 'Summary loaded',
          description: res.fallback ? 'Loaded deterministic fallback summary.' : 'Loaded Gemini executive summary.',
        });
      }
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Failed to load AI summary',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setPrefillingAi(false);
    }
  };

  const toggleInsight = (id: string) => {
    setSelectedInsightIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleChart = (key: string) => {
    setSelectedChartKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleSaveReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSessionId || !title.trim()) return;
    setSaving(true);
    try {
      const includedInsights = insights.filter((i) => selectedInsightIds.has(i.id));
      const selectedCharts: ChartConfigForReport[] = recommendedCharts
        .filter((c, idx) => selectedChartKeys.has(c.id || `${c.chart_type}-${idx}`))
        .map((c) => {
          const cfg = c.config || c;
          return {
            title: c.title,
            chart_type: c.chart_type,
            x_col: cfg.x_col || null,
            y_col: cfg.y_col || null,
            group_col: cfg.group_col || null,
            aggregation: cfg.aggregation || null,
            reason: c.reason || c.description,
          };
        });

      await api.createReport(activeSessionId, {
        title: title.trim(),
        executive_summary: execSummary.trim() || undefined,
        selected_charts: selectedCharts,
        included_insights: includedInsights,
      });

      pushToast({
        tone: 'success',
        title: 'Report saved',
        description: 'Ready for HTML/Print, Markdown, JSON, or CSV export.',
      });
      await loadReports();
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Failed to save report',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="no-print flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h2 className="text-[22px] font-semibold tracking-tight text-ink">Reports</h2>
          <p className="mt-1 text-[13px] text-ink-secondary">
            Compose, save, and export executive BI reports in HTML, Markdown, JSON, or CSV format.
          </p>
        </div>
        <Button size="sm" variant="secondary" onClick={() => window.print()}>
          <Printer className="h-3.5 w-3.5" />
          Print Current View
        </Button>
      </div>

      {/* Report Composer */}
      {!activeSession || !payload ? (
        <EmptyState
          icon={<FileBarChart2 className="h-5 w-5" />}
          title="Select a dataset to compose a report"
          description="You can still browse saved reports below, or import an Excel dataset to compose a new analytical report."
          action={
            <Button variant="primary" onClick={() => navigate('/import')}>
              <Upload className="h-4 w-4" />
              Import Excel Dataset
            </Button>
          }
          className="no-print"
        />
      ) : (
        <Surface padded className="no-print">
          <form onSubmit={handleSaveReport} className="flex flex-col gap-5">
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <h3 className="text-[15px] font-semibold text-ink">Report Composer</h3>
              <Badge tone="blue">{activeSession.sheet_name}</Badge>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="space-y-3">
                <div>
                  <label htmlFor="report-title" className="mb-1 block text-xs font-medium text-ink-secondary">
                    Report Title
                  </label>
                  <input
                    id="report-title"
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="h-9 w-full rounded-[6px] px-3 text-[13px]"
                    placeholder="Quarterly Sales & Margin Review"
                  />
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label
                      htmlFor="report-summary"
                      className="text-xs font-medium text-ink-secondary"
                    >
                      Executive Summary (Optional)
                    </label>
                    <button
                      type="button"
                      disabled={prefillingAi}
                      onClick={() => void handlePrefillSummary()}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#60A5FA] hover:text-[#93C5FD] disabled:opacity-50"
                    >
                      {prefillingAi ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Sparkles className="h-3 w-3" />
                      )}
                      Pre-fill from AI Summary
                    </button>
                  </div>
                  <textarea
                    id="report-summary"
                    rows={5}
                    value={execSummary}
                    onChange={(e) => setExecSummary(e.target.value)}
                    placeholder="Summarize key findings, anomalies, and business recommendations..."
                    className="w-full rounded-[6px] px-3 py-2 text-[13px] leading-relaxed"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {/* Insights checklist */}
                <div>
                  <div className="mb-2 text-xs font-medium text-ink-secondary">
                    Automated Insights ({selectedInsightIds.size}/{insights.length})
                  </div>
                  <div className="max-h-[210px] space-y-1.5 overflow-y-auto rounded-[6px] border border-border-subtle bg-elevated p-2.5">
                    {insights.length === 0 ? (
                      <div className="text-xs text-ink-muted">No automated insights available.</div>
                    ) : (
                      insights.map((ins) => (
                        <label
                          key={ins.id}
                          className="flex cursor-pointer items-start gap-2 rounded-[4px] p-1.5 text-xs hover:bg-subtle"
                        >
                          <input
                            type="checkbox"
                            checked={selectedInsightIds.has(ins.id)}
                            onChange={() => toggleInsight(ins.id)}
                            className="mt-0.5 accent-[#3B82F6]"
                          />
                          <span className="line-clamp-2 text-ink-secondary">{ins.title}</span>
                        </label>
                      ))
                    )}
                  </div>
                </div>

                {/* Charts checklist */}
                <div>
                  <div className="mb-2 text-xs font-medium text-ink-secondary">
                    Charts to Include ({selectedChartKeys.size}/{recommendedCharts.length})
                  </div>
                  <div className="max-h-[210px] space-y-1.5 overflow-y-auto rounded-[6px] border border-border-subtle bg-elevated p-2.5">
                    {recommendedCharts.length === 0 ? (
                      <div className="text-xs text-ink-muted">No recommended charts available.</div>
                    ) : (
                      recommendedCharts.map((ch, idx) => {
                        const key = ch.id || `${ch.chart_type}-${idx}`;
                        return (
                          <label
                            key={key}
                            className="flex cursor-pointer items-start gap-2 rounded-[4px] p-1.5 text-xs hover:bg-subtle"
                          >
                            <input
                              type="checkbox"
                              checked={selectedChartKeys.has(key)}
                              onChange={() => toggleChart(key)}
                              className="mt-0.5 accent-[#3B82F6]"
                            />
                            <span className="min-w-0">
                              <span className="block truncate text-ink-secondary">{ch.title}</span>
                              <span className="font-mono text-[10px] text-ink-muted">
                                {ch.chart_type}
                              </span>
                            </span>
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div className="flex justify-end border-t border-border-subtle pt-3">
              <Button type="submit" variant="primary" disabled={saving || !title.trim()}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                Save Report
              </Button>
            </div>
          </form>
        </Surface>
      )}

      {/* Saved Reports List */}
      <section aria-label="Saved reports">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[15px] font-semibold text-ink">Saved Reports</h3>
          <div className="no-print flex items-center gap-1 rounded-[6px] border border-border-subtle bg-elevated p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setScope('session')}
              className={`rounded-[4px] px-2.5 py-1 font-medium transition-control ${
                scope === 'session'
                  ? 'bg-elevated text-ink'
                  : 'text-ink-secondary hover:text-ink'
              }`}
            >
              Active Session
            </button>
            <button
              type="button"
              onClick={() => setScope('all')}
              className={`rounded-[4px] px-2.5 py-1 font-medium transition-control ${
                scope === 'all'
                  ? 'bg-elevated text-ink'
                  : 'text-ink-secondary hover:text-ink'
              }`}
            >
              All Sessions
            </button>
          </div>
        </div>

        {reportsError && (
          <NoticeBanner tone="error" className="mb-3">
            {reportsError}
          </NoticeBanner>
        )}

        {reportsLoading ? (
          <Surface padded className="space-y-3">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </Surface>
        ) : reports.length === 0 ? (
          <Surface padded>
            <div className="py-6 text-center text-sm text-ink-muted">
              No saved reports found for this filter. Compose and save one above to enable exports.
            </div>
          </Surface>
        ) : (
          <div className="grid grid-cols-1 gap-4">
            {reports.map((report) => (
              <Surface key={report.id} padded className="print-surface flex flex-col gap-4">
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                  <div className="min-w-0">
                    <h4 className="truncate text-[15px] font-semibold text-ink print-text-dark">
                      {report.title}
                    </h4>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-secondary print-text-muted">
                      {report.sheet_name && <Badge tone="slate">{report.sheet_name}</Badge>}
                      <span>{report.included_insights?.length || 0} insights</span>
                      <span>·</span>
                      <span>{report.selected_charts?.length || 0} charts</span>
                      <span>·</span>
                      <span className="tabular-nums">{formatDate(report.created_at)}</span>
                    </div>
                  </div>
                  <div className="no-print flex shrink-0 flex-wrap items-center gap-1.5">
                    <Button size="sm" variant="secondary" onClick={() => setPreviewReport(report)}>
                      <Eye className="h-3.5 w-3.5" />
                      Preview
                    </Button>
                    <a
                      href={api.getReportExportUrl(report.id, 'html')}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-border-strong bg-elevated px-2.5 text-xs font-medium text-ink hover:bg-subtle"
                    >
                      <FileCode2 className="h-3.5 w-3.5 text-[#3B82F6]" />
                      HTML / PDF
                    </a>
                    <a
                      href={api.getReportExportUrl(report.id, 'md')}
                      download
                      className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-border-strong bg-elevated px-2.5 text-xs font-medium text-ink hover:bg-subtle"
                    >
                      <FileText className="h-3.5 w-3.5 text-ink-secondary" />
                      .md
                    </a>
                    <a
                      href={api.getReportExportUrl(report.id, 'json')}
                      download
                      className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-border-strong bg-elevated px-2.5 text-xs font-medium text-ink hover:bg-subtle"
                    >
                      <FileJson className="h-3.5 w-3.5 text-[#F59E0B]" />
                      JSON
                    </a>
                    <a
                      href={api.getReportExportUrl(report.id, 'csv')}
                      download
                      className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-border-strong bg-elevated px-2.5 text-xs font-medium text-ink hover:bg-subtle"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5 text-[#10B981]" />
                      CSV
                    </a>
                  </div>
                </div>
                {report.executive_summary && (
                  <p className="line-clamp-2 text-[13px] leading-relaxed text-ink-secondary print-text-muted">
                    {report.executive_summary}
                  </p>
                )}
              </Surface>
            ))}
          </div>
        )}
      </section>

      {/* Report Preview Modal */}
      <Modal
        open={Boolean(previewReport)}
        onClose={() => setPreviewReport(null)}
        title={previewReport?.title || 'Report Preview'}
        subtitle={previewReport ? `Created ${formatDate(previewReport.created_at)}` : undefined}
        maxWidthClass="max-w-4xl"
      >
        {previewReport && (
          <div className="space-y-6">
            {previewReport.executive_summary && (
              <section>
                <h4 className="mb-2 text-xs font-semibold text-ink-secondary">Executive Summary</h4>
                <div className="whitespace-pre-wrap rounded-[6px] border border-border-subtle bg-elevated p-4 text-[13px] leading-relaxed text-ink-secondary">
                  {previewReport.executive_summary}
                </div>
              </section>
            )}

            <section>
              <h4 className="mb-2 text-xs font-semibold text-ink-secondary">
                Included Insights ({previewReport.included_insights?.length || 0})
              </h4>
              {(!previewReport.included_insights || previewReport.included_insights.length === 0) ? (
                <p className="text-xs text-ink-muted">No insights included.</p>
              ) : (
                <div className="space-y-2.5">
                  {previewReport.included_insights.map((ins, i) => (
                    <div
                      key={ins.id || i}
                      className="rounded-[6px] border border-border-subtle bg-elevated p-3.5"
                    >
                      <div className="mb-1 flex items-center gap-2">
                        <Badge tone="slate">{ins.category}</Badge>
                        <Badge tone="blue">{ins.severity}</Badge>
                      </div>
                      <div className="text-[13px] font-semibold text-ink">{ins.title}</div>
                      <p className="mt-1 text-xs leading-relaxed text-ink-secondary">{ins.description}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section>
              <h4 className="mb-2 text-xs font-semibold text-ink-secondary">
                Included Charts ({previewReport.selected_charts?.length || 0})
              </h4>
              {(!previewReport.selected_charts || previewReport.selected_charts.length === 0) ? (
                <p className="text-xs text-ink-muted">No charts included.</p>
              ) : (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {previewReport.selected_charts.map((ch, i) => (
                    <div
                      key={i}
                      className="rounded-[6px] border border-border-subtle bg-elevated p-3 text-xs"
                    >
                      <div className="font-semibold text-ink">{ch.title}</div>
                      <div className="mt-1 font-mono text-[11px] text-ink-secondary">
                        {ch.chart_type}
                        {ch.x_col ? ` · x=${ch.x_col}` : ''}
                        {ch.y_col ? ` · y=${ch.y_col}` : ''}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <div className="flex flex-wrap justify-end gap-2 border-t border-border-subtle pt-4">
              <a
                href={api.getReportExportUrl(previewReport.id, 'html')}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-8 items-center gap-1.5 rounded-[6px] bg-[#3B82F6] px-3 text-xs font-medium text-white hover:bg-[#2563EB]"
              >
                <Download className="h-3.5 w-3.5" />
                Open Printable HTML
              </a>
              <Button size="sm" variant="secondary" onClick={() => setPreviewReport(null)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
