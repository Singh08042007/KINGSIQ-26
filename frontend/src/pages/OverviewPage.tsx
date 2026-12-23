import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  Database,
  ExternalLink,
  FileSpreadsheet,
  Layers,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  Button,
  EmptyState,
  NoticeBanner,
  ProgressBar,
  Skeleton,
  StatusBadge,
  Surface,
} from '../components/ui/Primitives';
import { formatDate, formatInteger, formatNumber } from '../utils/format';

export const OverviewPage: React.FC = () => {
  const navigate = useNavigate();
  const {
    sessions,
    stats,
    sessionsLoading,
    sessionsError,
    refreshSessions,
    selectSession,
    deleteSessionById,
    pushToast,
  } = useApp();

  const [deletingId, setDeletingId] = useState<string | null>(null);

  const handleOpen = async (sessionId: string) => {
    await selectSession(sessionId);
    navigate(`/workspace/${sessionId}`);
  };

  const handleDelete = async (sessionId: string, filename: string) => {
    const confirmed = window.confirm(
      `Delete analysis session for "${filename}"?\nThis removes saved metadata, AI history, reports, and cached files for this session.`,
    );
    if (!confirmed) return;
    setDeletingId(sessionId);
    try {
      await deleteSessionById(sessionId);
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Delete failed',
        description: err instanceof Error ? err.message : 'Unable to delete session',
      });
    } finally {
      setDeletingId(null);
    }
  };

  const kpis = [
    {
      label: 'Total Sessions',
      value: sessionsLoading ? null : formatInteger(stats.total_sessions),
      icon: Layers,
      accent: '#3B82F6',
    },
    {
      label: 'Completed Analyses',
      value: sessionsLoading ? null : formatInteger(stats.completed_sessions),
      icon: CheckCircle2,
      accent: '#10B981',
    },
    {
      label: 'Total Rows Analyzed',
      value: sessionsLoading ? null : formatInteger(stats.total_rows_analyzed),
      icon: Database,
      accent: '#38BDF8',
    },
    {
      label: 'Avg Data Quality Score',
      value: sessionsLoading
        ? null
        : stats.avg_quality_score !== null && stats.avg_quality_score !== undefined
          ? `${formatNumber(stats.avg_quality_score, 1)} / 100`
          : '—',
      icon: ShieldCheck,
      accent:
        stats.avg_quality_score === null
          ? 'var(--text-muted)'
          : stats.avg_quality_score >= 80
            ? '#10B981'
            : stats.avg_quality_score >= 60
              ? '#F59E0B'
              : '#EF4444',
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      {/* Workspace header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h2 className="text-[22px] font-semibold tracking-tight text-ink">
            Analytics Workspace
          </h2>
          <p className="mt-1 text-[13px] text-ink-secondary">
            Upload Excel workbooks for automated statistical profiling, anomaly detection, interactive
            visualizations, and grounded AI summaries.
          </p>
        </div>
        <Button variant="primary" size="md" onClick={() => navigate('/import')}>
          <Upload className="h-4 w-4" />
          Import Excel Dataset
        </Button>
      </div>

      {sessionsError && (
        <NoticeBanner
          tone="error"
          title="Unable to load analysis sessions"
          action={
            <Button size="sm" variant="secondary" onClick={() => void refreshSessions()}>
              Retry
            </Button>
          }
        >
          {sessionsError}
        </NoticeBanner>
      )}

      {/* Real KPI Strip */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Workspace metrics">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <Surface key={kpi.label} padded className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-ink-secondary">{kpi.label}</span>
                <Icon className="h-4 w-4" style={{ color: kpi.accent }} />
              </div>
              {kpi.value === null ? (
                <Skeleton className="h-7 w-28" />
              ) : (
                <div className="font-mono text-[24px] font-semibold leading-none tabular-nums text-ink">
                  {kpi.value}
                </div>
              )}
            </Surface>
          );
        })}
      </section>

      {/* Recent Analysis Sessions */}
      <section aria-label="Recent analysis sessions">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-[15px] font-semibold text-ink">Recent Analysis Sessions</h3>
          {sessions.length > 0 && (
            <button
              type="button"
              onClick={() => void refreshSessions()}
              className="text-xs font-medium text-[#60A5FA] hover:text-[#93C5FD]"
            >
              Refresh
            </button>
          )}
        </div>

        {sessionsLoading && sessions.length === 0 ? (
          <Surface className="overflow-hidden">
            <div className="space-y-3 p-5">
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
            </div>
          </Surface>
        ) : sessions.length === 0 ? (
          <EmptyState
            icon={<FileSpreadsheet className="h-5 w-5" />}
            title="No datasets analyzed yet"
            description="Import an .xlsx or .xls workbook to inspect worksheets, profile column distributions, run statistical tests, and build interactive charts."
            action={
              <Button variant="primary" onClick={() => navigate('/import')}>
                <Upload className="h-4 w-4" />
                Import your first Excel workbook
                <ArrowRight className="h-4 w-4" />
              </Button>
            }
          />
        ) : (
          <Surface className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] border-collapse text-left text-[13px]">
                <thead>
                  <tr className="border-b border-border-subtle bg-elevated text-xs font-medium text-ink-secondary">
                    <th className="px-4 py-3">File Name</th>
                    <th className="px-4 py-3">Worksheet</th>
                    <th className="px-4 py-3 text-right">Dimensions</th>
                    <th className="w-[180px] px-4 py-3">Quality Score</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Created</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {sessions.map((s) => {
                    const fileName = s.original_filename || s.filename || 'Workbook';
                    const qScore =
                      s.quality_score !== null && s.quality_score !== undefined
                        ? Number(s.quality_score)
                        : null;
                    return (
                      <tr
                        key={s.id}
                        className="transition-control hover:bg-subtle"
                      >
                        <td className="max-w-[260px] truncate px-4 py-3 font-medium text-ink">
                          <div className="flex items-center gap-2">
                            <FileSpreadsheet className="h-4 w-4 shrink-0 text-[#3B82F6]" />
                            <span className="truncate" title={fileName}>
                              {fileName}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-ink-secondary">{s.sheet_name}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-ink-secondary">
                          {s.row_count !== null && s.row_count !== undefined
                            ? `${formatInteger(s.row_count)} × ${formatInteger(s.column_count)}`
                            : '—'}
                        </td>
                        <td className="px-4 py-3">
                          {qScore !== null && Number.isFinite(qScore) ? (
                            <ProgressBar value={qScore} tone="auto" showLabel />
                          ) : (
                            <span className="text-xs text-ink-muted">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={s.status} />
                        </td>
                        <td className="px-4 py-3 text-xs tabular-nums text-ink-secondary">
                          {formatDate(s.created_at)}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => void handleOpen(s.id)}
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                              Open
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Delete ${fileName}`}
                              disabled={deletingId === s.id}
                              onClick={() => void handleDelete(s.id, fileName)}
                              className="text-ink-secondary hover:bg-[rgba(239,68,68,0.12)] hover:text-[#F87171]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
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
      </section>
    </div>
  );
};
