import React, { useCallback, useEffect, useState } from 'react';
import {
  Download,
  FileBarChart2,
  FileSpreadsheet,
  FileText,
  Plus,
  Trash2,
} from 'lucide-react';
import { cricketApi } from '../../api/cricketClient';
import { useApp } from '../../context/AppContext';
import { useCricket } from '../../context/CricketContext';
import {
  Badge,
  Button,
  EmptyState,
  SectionHeader,
  Surface,
  Tabs,
} from '../../components/ui/Primitives';
import { ReportsPage as LegacyReportsPage } from '../ReportsPage';
import type { CricketReport } from '../../types/cricket';

const REPORT_TYPES = [
  { id: 'player_performance', label: 'Player Performance' },
  { id: 'squad_analysis', label: 'Squad Analysis' },
  { id: 'opponent_comparison', label: 'Opponent Comparison' },
  { id: 'match_prediction', label: 'Match Prediction' },
  { id: 'match_summary', label: 'Match Summary' },
  { id: 'win_probability', label: 'Win-Probability Report' },
];

export const CricketReportsPage: React.FC = () => {
  const { pushToast } = useApp();
  const { teamCode } = useCricket();
  const [tab, setTab] = useState<'cricket' | 'workbook'>('cricket');
  const [reports, setReports] = useState<CricketReport[]>([]);
  const [reportType, setReportType] = useState('squad_analysis');
  const [title, setTitle] = useState(`${teamCode} Intelligence Snapshot`);
  const [summary, setSummary] = useState('');
  const [busy, setBusy] = useState(false);

  const loadReports = useCallback(async () => {
    try {
      const list = await cricketApi.listReports();
      setReports(list);
    } catch {
      setReports([]);
    }
  }, []);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    try {
      await cricketApi.createReport({
        report_type: reportType,
        title: title.trim(),
        summary: summary.trim() || undefined,
      });
      pushToast({ tone: 'success', title: 'Report generated', description: title });
      setSummary('');
      await loadReports();
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Report generation failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await cricketApi.deleteReport(id);
      await loadReports();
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
        title="Reports & Binary Exports"
        subtitle="Generate and download publication-ready PDF, Excel (.xlsx), and CSV intelligence reports"
      />

      <Tabs
        items={[
          { id: 'cricket', label: `${teamCode} Cricket Reports`, count: reports.length, icon: <FileBarChart2 className="h-3.5 w-3.5" /> },
          { id: 'workbook', label: 'Workbook Reports', icon: <FileSpreadsheet className="h-3.5 w-3.5" /> },
        ]}
        activeId={tab}
        onChange={(id) => setTab(id as 'cricket' | 'workbook')}
      />

      {tab === 'cricket' ? (
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Composer */}
          <Surface className="p-5 lg:col-span-4">
            <h3 className="font-display text-xl font-bold text-ink">Report Composer</h3>
            <form onSubmit={handleGenerate} className="mt-4 space-y-3">
              <label className="block text-xs">
                <span className="mb-1 block font-medium text-ink-secondary">Report Type</span>
                <select
                  value={reportType}
                  onChange={(e) => setReportType(e.target.value)}
                  className="h-9 w-full rounded-[6px] px-2.5 text-xs"
                >
                  {REPORT_TYPES.map((rt) => (
                    <option key={rt.id} value={rt.id}>
                      {rt.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs">
                <span className="mb-1 block font-medium text-ink-secondary">Report Title</span>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="h-9 w-full rounded-[6px] px-3 text-sm"
                  required
                />
              </label>
              <label className="block text-xs">
                <span className="mb-1 block font-medium text-ink-secondary">Executive Summary Note</span>
                <textarea
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  rows={3}
                  className="w-full rounded-[6px] px-3 py-2 text-xs"
                  placeholder="Optional tactical notes to include on the PDF cover..."
                />
              </label>
              <Button type="submit" variant="primary" className="w-full" disabled={busy}>
                <Plus className="h-4 w-4" />
                {busy ? 'Generating...' : 'Generate Report'}
              </Button>
            </form>
          </Surface>

          {/* Saved Reports */}
          <div className="space-y-3 lg:col-span-8">
            {reports.length === 0 ? (
              <EmptyState
                icon={<FileText className="h-5 w-5" />}
                title="No saved cricket reports yet"
                description="Use the Report Composer to generate Squad, Player, Opponent, Prediction, or Match reports and export them as PDF, XLSX, or CSV."
              />
            ) : (
              reports.map((r) => (
                <Surface key={r.id} className="p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone="crimson">{r.report_type.replace(/_/g, ' ')}</Badge>
                        <span className="text-[11px] text-ink-muted">
                          {r.created_at ? new Date(r.created_at).toLocaleString() : ''}
                        </span>
                      </div>
                      <h4 className="mt-1.5 font-display text-xl font-bold text-ink">{r.title}</h4>
                      {r.summary && (
                        <p className="mt-1 text-xs leading-relaxed text-ink-secondary">{r.summary}</p>
                      )}
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      {(['pdf', 'xlsx', 'csv'] as const).map((fmt) => (
                        <a
                          key={fmt}
                          href={cricketApi.getReportExportUrl(r.id, fmt)}
                          download
                          className="inline-flex h-8 items-center gap-1 rounded-[6px] border border-border-strong bg-elevated px-2.5 text-xs font-semibold uppercase text-ink transition-control hover:border-brand-crimson hover:bg-brand-crimson-soft"
                        >
                          <Download className="h-3 w-3 text-brand-crimson" />
                          {fmt}
                        </a>
                      ))}
                      <Button variant="ghost" size="sm" onClick={() => void handleDelete(r.id)}>
                        <Trash2 className="h-3.5 w-3.5 text-status-danger" />
                      </Button>
                    </div>
                  </div>
                </Surface>
              ))
            )}
          </div>
        </div>
      ) : (
        <LegacyReportsPage />
      )}
    </div>
  );
};
