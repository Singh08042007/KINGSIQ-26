import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  Loader2,
  Play,
  RefreshCw,
  Table2,
  Upload,
} from 'lucide-react';
import { api } from '../api/client';
import { useApp } from '../context/AppContext';
import type { UploadWorkbookResponse, WorkbookPreviewResponse } from '../types/api';
import {
  Badge,
  Button,
  NoticeBanner,
  ProgressBar,
  Skeleton,
  Surface,
} from '../components/ui/Primitives';
import {
  formatBytes,
  formatInteger,
  formatPercent,
  semanticTypeLabel,
  semanticTypeTone,
} from '../utils/format';

const MAX_SIZE_BYTES = 100 * 1024 * 1024; // 100 MB
const ALLOWED_EXTS = ['.xlsx', '.xls'];
const PAGE_SIZE = 20;

export const DataImportPage: React.FC = () => {
  const navigate = useNavigate();
  const { refreshSessions, selectSession, pushToast } = useApp();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const [dragActive, setDragActive] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);

  const [workbook, setWorkbook] = useState<UploadWorkbookResponse | null>(null);
  const [selectedSheet, setSelectedSheet] = useState<string>('');
  const [headerRowOverride, setHeaderRowOverride] = useState<string>('');

  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [preview, setPreview] = useState<WorkbookPreviewResponse | null>(null);
  const [previewPage, setPreviewPage] = useState(0);

  const [running, setRunning] = useState(false);
  const [runProgress, setRunProgress] = useState(0);
  const [runStage, setRunStage] = useState<string>('');
  const [runError, setRunError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (pollTimerRef.current) window.clearTimeout(pollTimerRef.current);
    };
  }, []);

  const loadPreview = useCallback(
    async (wbId: string, sheetName: string, headerOverride?: number | null) => {
      setPreviewLoading(true);
      setPreviewError(null);
      setPreviewPage(0);
      try {
        const res = await api.previewWorkbook(wbId, {
          sheet_name: sheetName,
          header_row: headerOverride ?? undefined,
          limit: 100,
        });
        setPreview(res);
        if (headerOverride === undefined || headerOverride === null) {
          setHeaderRowOverride(String(res.detected_header_row ?? 0));
        }
      } catch (err) {
        setPreview(null);
        setPreviewError(err instanceof Error ? err.message : 'Failed to preview worksheet');
      } finally {
        setPreviewLoading(false);
      }
    },
    [],
  );

  const validateAndUpload = async (file: File) => {
    setUploadError(null);
    setRunError(null);
    const lower = file.name.toLowerCase();
    const validExt = ALLOWED_EXTS.some((ext) => lower.endsWith(ext));
    if (!validExt) {
      setUploadError(
        `Unsupported file format for "${file.name}". Please upload a valid Excel workbook (.xlsx or .xls).`,
      );
      return;
    }
    if (file.size === 0) {
      setUploadError('The selected file is empty (0 bytes).');
      return;
    }
    if (file.size > MAX_SIZE_BYTES) {
      setUploadError(
        `File exceeds maximum allowed size of 100 MB (selected file is ${formatBytes(file.size)}).`,
      );
      return;
    }

    setUploading(true);
    setUploadProgress(0);
    setPreview(null);
    setWorkbook(null);

    try {
      const res = await api.uploadWorkbook(file, (pct) => setUploadProgress(pct));
      setWorkbook(res);
      const firstNonEmpty =
        res.sheets.find((s) => !s.is_empty)?.name || res.sheets[0]?.name || '';
      setSelectedSheet(firstNonEmpty);
      setHeaderRowOverride('');
      pushToast({
        tone: 'success',
        title: 'Workbook uploaded',
        description: `Detected ${res.sheet_count} worksheet${res.sheet_count === 1 ? '' : 's'}.`,
      });
      if (firstNonEmpty) {
        void loadPreview(res.workbook_id, firstNonEmpty, null);
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void validateAndUpload(file);
  };

  const handleSheetSelect = (sheetName: string) => {
    if (!workbook || sheetName === selectedSheet) return;
    setSelectedSheet(sheetName);
    setHeaderRowOverride('');
    void loadPreview(workbook.workbook_id, sheetName, null);
  };

  const handleApplyHeaderRow = () => {
    if (!workbook || !selectedSheet) return;
    const parsed = Number(headerRowOverride);
    if (!Number.isInteger(parsed) || parsed < 0) {
      setPreviewError('Header row index must be a non-negative integer (0-based).');
      return;
    }
    void loadPreview(workbook.workbook_id, selectedSheet, parsed);
  };

  const pollSessionUntilDone = useCallback(
    async (sessionId: string) => {
      try {
        const status = await api.getSessionStatus(sessionId);
        setRunProgress(status.progress ?? 0);
        setRunStage(status.stage || status.status);

        if (status.status === 'completed') {
          setRunning(false);
          setRunProgress(100);
          await refreshSessions();
          await selectSession(sessionId);
          pushToast({
            tone: 'success',
            title: 'Analysis complete',
            description: 'Dataset profiling, statistics, and insights are ready.',
          });
          navigate(`/workspace/${sessionId}`);
          return;
        }
        if (status.status === 'failed') {
          setRunning(false);
          setRunError(status.error_message || 'Analysis engine reported a failure.');
          return;
        }

        pollTimerRef.current = window.setTimeout(() => {
          void pollSessionUntilDone(sessionId);
        }, 1200);
      } catch (err) {
        setRunning(false);
        setRunError(err instanceof Error ? err.message : 'Lost connection while polling analysis job');
      }
    },
    [navigate, pushToast, refreshSessions, selectSession],
  );

  const handleRunAnalysis = async () => {
    if (!workbook || !selectedSheet) return;
    setRunning(true);
    setRunError(null);
    setRunProgress(5);
    setRunStage('Initializing analysis session...');

    const headerVal =
      headerRowOverride.trim() !== '' && Number.isInteger(Number(headerRowOverride))
        ? Number(headerRowOverride)
        : undefined;

    try {
      const res = await api.createSession({
        workbook_id: workbook.workbook_id,
        sheet_name: selectedSheet,
        header_row: headerVal,
      });

      if (res.status === 'completed') {
        setRunning(false);
        setRunProgress(100);
        await refreshSessions();
        await selectSession(res.session_id);
        pushToast({
          tone: 'success',
          title: 'Analysis complete',
          description: `Loaded ${selectedSheet} into Analysis Workspace.`,
        });
        navigate(`/workspace/${res.session_id}`);
      } else {
        setRunStage(res.session?.stage || 'Processing dataset in Python engine...');
        setRunProgress(res.session?.progress || 15);
        void pollSessionUntilDone(res.session_id);
      }
    } catch (err) {
      setRunning(false);
      setRunError(err instanceof Error ? err.message : 'Failed to start analysis');
    }
  };

  const pagedRows = useMemo(() => {
    if (!preview?.rows) return [];
    const start = previewPage * PAGE_SIZE;
    return preview.rows.slice(start, start + PAGE_SIZE);
  }, [preview, previewPage]);

  const totalPages = preview?.rows ? Math.max(1, Math.ceil(preview.rows.length / PAGE_SIZE)) : 1;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-[22px] font-semibold tracking-tight text-ink">Data Import</h2>
        <p className="mt-1 text-[13px] text-ink-secondary">
          Upload an Excel workbook (.xlsx or .xls), inspect detected schema and data quality, then
          launch the full Python statistical analysis pipeline.
        </p>
      </div>

      {/* Drag & drop upload zone */}
      <Surface className="p-6">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={handleDrop}
          onClick={() => !uploading && fileInputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if ((e.key === 'Enter' || e.key === ' ') && !uploading) {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          aria-label="Upload Excel file"
          className={`flex cursor-pointer flex-col items-center justify-center rounded-[8px] border border-dashed px-6 py-10 text-center transition-control ${
            dragActive
              ? 'border-[#3B82F6] bg-[rgba(59,130,246,0.08)]'
              : 'border-border-strong bg-elevated hover:border-[#3B82F6] hover:bg-[#111827]'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void validateAndUpload(file);
              e.target.value = '';
            }}
          />
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-[8px] border border-border-strong bg-elevated text-[#3B82F6]">
            {uploading ? <Loader2 className="h-5 w-5 animate-spin" /> : <Upload className="h-5 w-5" />}
          </div>
          <div className="text-[14px] font-semibold text-ink">
            {uploading ? 'Uploading and inspecting workbook...' : 'Drop Excel file here or click to browse'}
          </div>
          <div className="mt-1 text-xs text-ink-secondary">
            Supports .xlsx and .xls up to 100 MB. Files are validated server-side via magic bytes.
          </div>

          {uploading && (
            <div className="mt-5 w-full max-w-md">
              <ProgressBar value={uploadProgress} tone="blue" showLabel heightClass="h-2" />
            </div>
          )}
        </div>

        {uploadError && (
          <NoticeBanner tone="error" title="Upload rejected" className="mt-4">
            {uploadError}
          </NoticeBanner>
        )}
      </Surface>

      {/* Workbook summary bar & Worksheet selector */}
      {workbook && (
        <div className="flex flex-col gap-6">
          <Surface padded className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border-subtle pb-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[6px] bg-[rgba(16,185,129,0.14)] text-[#34D399]">
                  <FileSpreadsheet className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="truncate text-[14px] font-semibold text-ink">
                    {workbook.filename}
                  </div>
                  <div className="mt-0.5 font-mono text-xs tabular-nums text-ink-secondary">
                    {formatBytes(workbook.file_size_bytes)} · {workbook.sheet_count} worksheet
                    {workbook.sheet_count === 1 ? '' : 's'}
                  </div>
                </div>
              </div>

              <Button
                variant="primary"
                size="md"
                disabled={running || !selectedSheet || previewLoading}
                onClick={() => void handleRunAnalysis()}
              >
                {running ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Analyzing...
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4" />
                    Run Full Analysis
                  </>
                )}
              </Button>
            </div>

            {/* Worksheet tabs/cards */}
            <div>
              <div className="mb-2 text-xs font-medium text-ink-secondary">Select Worksheet</div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                {workbook.sheets.map((sheet) => {
                  const active = sheet.name === selectedSheet;
                  return (
                    <button
                      key={sheet.name}
                      type="button"
                      onClick={() => handleSheetSelect(sheet.name)}
                      className={`flex flex-col items-start gap-1 rounded-[6px] border px-3.5 py-2.5 text-left transition-control ${
                        active
                          ? 'border-[#3B82F6] bg-[rgba(59,130,246,0.1)]'
                          : 'border-border-subtle bg-elevated hover:border-border-strong hover:bg-subtle'
                      }`}
                    >
                      <div className="flex w-full items-center justify-between gap-2">
                        <span className="truncate text-[13px] font-medium text-ink">
                          {sheet.name}
                        </span>
                        {sheet.is_empty && <Badge tone="rose">Empty</Badge>}
                      </div>
                      <span className="font-mono text-[11px] tabular-nums text-ink-secondary">
                        ~{formatInteger(sheet.estimated_rows)} rows × {formatInteger(sheet.estimated_cols)} cols
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Running analysis progress */}
            {running && (
              <div className="rounded-[6px] border border-[rgba(59,130,246,0.3)] bg-[rgba(59,130,246,0.06)] p-4">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="font-medium text-ink">
                    {runStage || 'Running statistical pipeline...'}
                  </span>
                  <span className="font-mono tabular-nums text-[#60A5FA]">{runProgress}%</span>
                </div>
                <ProgressBar value={runProgress} tone="blue" heightClass="h-2" />
              </div>
            )}

            {runError && (
              <NoticeBanner tone="error" title="Analysis failed">
                {runError}
              </NoticeBanner>
            )}
          </Surface>

          {/* Live Worksheet Preview */}
          {previewLoading ? (
            <Surface padded className="space-y-4">
              <Skeleton className="h-6 w-48" />
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
              </div>
              <Skeleton className="h-56 w-full" />
            </Surface>
          ) : previewError ? (
            <NoticeBanner tone="error" title="Worksheet preview failed">
              {previewError}
            </NoticeBanner>
          ) : preview ? (
            <div className="flex flex-col gap-5">
              {/* Header row override + Quality Pre-scan */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                <Surface padded className="flex flex-col gap-3">
                  <div className="text-xs font-medium text-ink-secondary">Header Row Detection</div>
                  <div className="flex items-end gap-2">
                    <div className="flex-1">
                      <label htmlFor="header-row-input" className="mb-1 block text-[11px] text-ink-muted">
                        0-based row index (auto-detected: {preview.detected_header_row})
                      </label>
                      <input
                        id="header-row-input"
                        type="number"
                        min={0}
                        step={1}
                        value={headerRowOverride}
                        onChange={(e) => setHeaderRowOverride(e.target.value)}
                        className="h-8 w-full rounded-[6px] px-2.5 font-mono text-xs tabular-nums"
                      />
                    </div>
                    <Button size="sm" variant="secondary" onClick={handleApplyHeaderRow}>
                      <RefreshCw className="h-3.5 w-3.5" />
                      Re-scan
                    </Button>
                  </div>
                  <div className="font-mono text-xs tabular-nums text-ink-secondary">
                    Parsed shape: <span className="text-ink">{formatInteger(preview.total_rows)}</span> rows ×{' '}
                    <span className="text-ink">{formatInteger(preview.total_cols)}</span> columns
                  </div>
                </Surface>

                <Surface padded className="lg:col-span-2 flex flex-col justify-between gap-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-ink-secondary">
                      Data Quality Pre-Scan
                    </span>
                    {preview.quality_preview.warnings.length === 0 ? (
                      <Badge tone="emerald">
                        <CheckCircle2 className="h-3 w-3" />
                        No major warnings
                      </Badge>
                    ) : (
                      <Badge tone="amber">
                        <AlertTriangle className="h-3 w-3" />
                        {preview.quality_preview.warnings.length} warning
                        {preview.quality_preview.warnings.length === 1 ? '' : 's'}
                      </Badge>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-4 border-y border-border-subtle py-2.5 font-mono tabular-nums">
                    <div>
                      <div className="text-[11px] text-ink-muted">Empty rows</div>
                      <div className="mt-0.5 text-[15px] font-semibold text-ink">
                        {formatInteger(preview.quality_preview.empty_rows)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-ink-muted">Duplicate rows</div>
                      <div className="mt-0.5 text-[15px] font-semibold text-ink">
                        {formatInteger(preview.quality_preview.duplicate_rows)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-ink-muted">Missing cells</div>
                      <div className="mt-0.5 text-[15px] font-semibold text-ink">
                        {formatPercent(preview.quality_preview.missing_pct)}
                      </div>
                    </div>
                  </div>

                  {preview.quality_preview.warnings.length > 0 && (
                    <ul className="space-y-1 text-xs text-[#FBBF24]">
                      {preview.quality_preview.warnings.map((w, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <span className="mt-1 h-1 w-1 shrink-0 rounded-full bg-[#F59E0B]" />
                          <span>{w}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </Surface>
              </div>

              {/* Detected Column Schema */}
              <Surface className="overflow-hidden">
                <div className="flex items-center justify-between border-b border-border-subtle px-4 py-3">
                  <h3 className="text-[14px] font-semibold text-ink">
                    Detected Column Schema ({preview.columns.length})
                  </h3>
                </div>
                <div className="max-h-[280px] overflow-auto">
                  <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                    <thead className="sticky top-0 z-10 bg-elevated text-ink-secondary">
                      <tr className="border-b border-border-subtle">
                        <th className="px-4 py-2.5 font-medium">Column</th>
                        <th className="px-4 py-2.5 font-medium">Semantic Type</th>
                        <th className="px-4 py-2.5 text-right font-medium">Missing %</th>
                        <th className="px-4 py-2.5 text-right font-medium">Unique</th>
                        <th className="px-4 py-2.5 text-right font-medium">Invalid</th>
                        <th className="px-4 py-2.5 font-medium">Sample Values</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle">
                      {preview.columns.map((col) => (
                        <tr key={col.name} className="hover:bg-subtle">
                          <td className="px-4 py-2 font-medium text-ink">{col.name}</td>
                          <td className="px-4 py-2">
                            <Badge tone={semanticTypeTone(col.semantic_type)}>
                              {semanticTypeLabel(col.semantic_type)}
                            </Badge>
                          </td>
                          <td
                            className={`px-4 py-2 text-right font-mono tabular-nums ${
                              col.missing_pct > 25 ? 'text-[#F87171]' : 'text-ink-secondary'
                            }`}
                          >
                            {formatPercent(col.missing_pct)}
                          </td>
                          <td className="px-4 py-2 text-right font-mono tabular-nums text-ink-secondary">
                            {formatInteger(col.unique_count)}
                          </td>
                          <td
                            className={`px-4 py-2 text-right font-mono tabular-nums ${
                              (col.invalid_count ?? 0) > 0 ? 'text-[#FBBF24]' : 'text-ink-muted'
                            }`}
                          >
                            {formatInteger(col.invalid_count ?? 0)}
                          </td>
                          <td className="max-w-[260px] truncate px-4 py-2 font-mono text-[11px] text-ink-secondary">
                            {col.sample_values?.slice(0, 3).map((v) => String(v ?? 'null')).join(', ') || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Surface>

              {/* Raw data preview table (100 rows paginated) */}
              <Surface className="overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-4 py-3">
                  <div className="flex items-center gap-2">
                    <Table2 className="h-4 w-4 text-ink-muted" />
                    <h3 className="text-[14px] font-semibold text-ink">
                      Data Preview (first {preview.rows.length} rows)
                    </h3>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-ink-secondary">
                    <span className="font-mono tabular-nums">
                      Page {previewPage + 1} / {totalPages}
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={previewPage === 0}
                      onClick={() => setPreviewPage((p) => Math.max(0, p - 1))}
                      aria-label="Previous preview page"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={previewPage >= totalPages - 1}
                      onClick={() => setPreviewPage((p) => Math.min(totalPages - 1, p + 1))}
                      aria-label="Next preview page"
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
                <div className="max-h-[420px] overflow-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="sticky top-0 z-10 bg-elevated text-ink-secondary">
                      <tr className="border-b border-border-subtle">
                        <th className="w-12 px-3 py-2 text-right font-mono font-medium">#</th>
                        {preview.columns.map((c) => (
                          <th key={c.name} className="whitespace-nowrap px-3 py-2 font-medium">
                            {c.name}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle">
                      {pagedRows.map((row, idx) => (
                        <tr key={idx} className="hover:bg-subtle">
                          <td className="px-3 py-1.5 text-right font-mono tabular-nums text-ink-muted">
                            {previewPage * PAGE_SIZE + idx + 1}
                          </td>
                          {preview.columns.map((c) => {
                            const val = row[c.name];
                            const isNull = val === null || val === undefined || val === '';
                            return (
                              <td
                                key={c.name}
                                className={`max-w-[220px] truncate whitespace-nowrap px-3 py-1.5 font-mono tabular-nums ${
                                  isNull ? 'italic text-ink-muted' : 'text-ink-secondary'
                                }`}
                                title={isNull ? 'null' : String(val)}
                              >
                                {isNull ? 'null' : String(val)}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Surface>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
};
