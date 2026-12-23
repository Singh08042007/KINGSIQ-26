import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
} from 'lucide-react';
import { cricketApi } from '../../api/cricketClient';
import { useApp } from '../../context/AppContext';
import { Badge, Button, Modal, NoticeBanner, Tabs } from '../ui/Primitives';
import {
  TemplateAiPromptModal,
  downloadExcelTemplate,
} from './TemplateAiPromptModal';
import type {
  CricketTeam,
  ExcelPreviewResponse,
  MasterTeamPreviewResponse,
} from '../../types/cricket';

export type ExcelImportTab = 'master' | 'squad' | 'stats' | 'historical';

interface ExcelImportModalProps {
  open: boolean;
  onClose: () => void;
  defaultTab?: ExcelImportTab;
  teams: CricketTeam[];
  defaultTeamId?: string;
  onSuccess: () => void;
}

export const ExcelImportModal: React.FC<ExcelImportModalProps> = ({
  open,
  onClose,
  defaultTab = 'master',
  teams,
  defaultTeamId,
  onSuccess,
}) => {
  const { pushToast } = useApp();
  const [tab, setTab] = useState<ExcelImportTab>(defaultTab);
  const [teamId, setTeamId] = useState<string>(defaultTeamId || teams[0]?.id || '__auto__');
  const [file, setFile] = useState<File | null>(null);
  const [sheetName, setSheetName] = useState<string>('');
  const [season, setSeason] = useState('Overall');
  const [format, setFormat] = useState('T20');
  const [source, setSource] = useState('Excel Import');
  const [mode, setMode] = useState<'aggregate' | 'match_logs'>('aggregate');
  const [createMissing, setCreateMissing] = useState(false);

  const [preview, setPreview] = useState<ExcelPreviewResponse | null>(null);
  const [masterPreview, setMasterPreview] = useState<MasterTeamPreviewResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultMsg, setResultMsg] = useState<string | null>(null);

  const [downloadingTpl, setDownloadingTpl] = useState(false);
  const [promptModalOpen, setPromptModalOpen] = useState(false);
  const [downloadedFilename, setDownloadedFilename] = useState('');

  React.useEffect(() => {
    setTab(defaultTab);
    if (defaultTeamId) setTeamId(defaultTeamId);
    else if (defaultTab === 'master' && !teams.length) setTeamId('__auto__');
    setError(null);
    setResultMsg(null);
  }, [defaultTab, defaultTeamId, open, teams.length]);

  const resetFile = () => {
    setFile(null);
    setPreview(null);
    setMasterPreview(null);
    setSheetName('');
    setError(null);
    setResultMsg(null);
  };

  const handlePreview = async (selectedFile?: File, nextSheet?: string) => {
    const f = selectedFile || file;
    if (!f) return;
    setBusy(true);
    setError(null);
    setResultMsg(null);
    try {
      if (tab === 'master') {
        const res = await cricketApi.previewMasterTeamImport(f, {
          sheet_name: nextSheet || undefined,
          season,
          format,
        });
        setMasterPreview(res);
        setPreview(null);
      } else if (tab === 'squad') {
        const res = await cricketApi.previewSquadImport(f, {
          sheet_name: nextSheet || undefined,
          team_id: teamId && teamId !== '__auto__' ? teamId : undefined,
        });
        setPreview(res);
        setMasterPreview(null);
        setSheetName(res.sheet_name || '');
      } else if (tab === 'stats') {
        const res = await cricketApi.previewStatsImport(f, {
          sheet_name: nextSheet || undefined,
          season,
          format,
          mode,
        });
        setPreview(res);
        setMasterPreview(null);
        setSheetName(res.sheet_name || '');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Preview failed');
      setPreview(null);
      setMasterPreview(null);
    } finally {
      setBusy(false);
    }
  };

  const handleCommit = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    setResultMsg(null);
    try {
      if (tab === 'master') {
        const res = await cricketApi.uploadTeamFile({
          file,
          team_id: teamId && teamId !== '__auto__' ? teamId : undefined,
          season,
          format,
        });
        const parts = [
          `${res.team.code}: ${res.team.player_count ?? 0} players`,
          `${res.stats_imported} stat profile(s)`,
        ];
        if (res.logs_imported > 0) parts.push(`${res.logs_imported} match log(s)`);
        if ((res.historical_matches_imported ?? 0) > 0) {
          parts.push(`${res.historical_matches_imported} historical match(es)`);
        }
        const msg = parts.join(' · ') + ' imported cleanly in one pass.';
        setResultMsg(msg);
        pushToast({
          tone: 'success',
          title: `Master workbook imported (${res.team.code})`,
          description: msg,
        });
      } else if (tab === 'squad') {
        const res = await cricketApi.commitSquadImport({
          file,
          team_id: teamId && teamId !== '__auto__' ? teamId : teams[0]?.id || '',
          sheet_name: sheetName || undefined,
        });
        const msg = `Imported ${res.rows_processed} rows (${res.rows_inserted} added, ${res.rows_updated} updated). Existing player stats preserved.`;
        setResultMsg(msg);
        pushToast({ tone: 'success', title: 'Squad imported', description: msg });
      } else if (tab === 'stats') {
        const res = await cricketApi.commitStatsImport({
          file,
          team_id: teamId && teamId !== '__auto__' ? teamId : undefined,
          sheet_name: sheetName || undefined,
          season,
          format,
          source,
          mode,
          create_missing: createMissing,
        });
        const msg = `Processed ${res.rows_processed} rows (${res.rows_inserted} inserted, ${res.rows_updated} updated).${
          res.unmatched?.length ? ` ${res.unmatched.length} unmatched players skipped.` : ''
        }`;
        setResultMsg(msg);
        pushToast({ tone: 'success', title: 'Player statistics imported', description: msg });
      } else {
        const res = await cricketApi.importHistoricalMatches(file, sheetName || undefined);
        const msg = `Imported ${res.rows_inserted} historical matches out of ${res.rows_processed} rows.`;
        setResultMsg(msg);
        pushToast({ tone: 'success', title: 'Historical matches imported', description: msg });
      }
      onSuccess();
      resetFile();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadTemplate = async () => {
    const tplType: 'master_team' | 'squad' | 'historical_matches' | 'match_logs' | 'player_stats' =
      tab === 'master'
        ? 'master_team'
        : tab === 'squad'
          ? 'squad'
          : tab === 'historical'
            ? 'historical_matches'
            : mode === 'match_logs'
              ? 'match_logs'
              : 'player_stats';

    setDownloadingTpl(true);
    try {
      const fname = await downloadExcelTemplate(
        cricketApi.getTemplateUrl(tplType),
        `kingsiq_${tplType}_template.xlsx`,
      );
      setDownloadedFilename(fname);
      pushToast({
        tone: 'info',
        title: 'Template downloaded',
        description: 'Copy the AI research prompt to fill the workbook with verified data.',
      });
      setPromptModalOpen(true);
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Template download failed',
        description: err instanceof Error ? err.message : 'Unable to download template.',
      });
    } finally {
      setDownloadingTpl(false);
    }
  };

  const selectedTeamName =
    tab !== 'historical' && teamId !== '__auto__'
      ? teams.find((t) => t.id === teamId)?.name || ''
      : '';

  const previewRows = preview?.players || preview?.records || preview?.rows || [];
  const previewCols = previewRows.length > 0 ? Object.keys(previewRows[0]).slice(0, 7) : [];

  return (
    <>
    <Modal
      open={open}
      onClose={() => {
        if (!promptModalOpen) onClose();
      }}
      title="Cricket Excel Import Studio"
      subtitle="Upload .xlsx or .xls files with validation, preview, and safe merge protection"
      maxWidthClass="max-w-4xl"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Tabs
            items={[
              { id: 'master', label: 'Master Team (All-in-One)' },
              { id: 'squad', label: 'Squad Roster' },
              { id: 'stats', label: 'Player Stats / Logs' },
              { id: 'historical', label: 'Historical Matches' },
            ]}
            activeId={tab}
            onChange={(id) => {
              const nextTab = id as ExcelImportTab;
              setTab(nextTab);
              if (nextTab !== 'master' && teamId === '__auto__') {
                setTeamId(defaultTeamId || teams[0]?.id || '');
              }
              resetFile();
            }}
          />

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleDownloadTemplate()}
              disabled={downloadingTpl}
              className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-border-strong bg-elevated px-2.5 text-xs font-medium text-ink transition-control hover:bg-subtle disabled:opacity-60 disabled:cursor-not-allowed"
            >
              <Download className="h-3.5 w-3.5 text-brand-crimson" />
              {downloadingTpl
                ? 'Downloading...'
                : tab === 'master'
                  ? 'Download Master Team Template'
                  : 'Download Blank Template'}
            </button>
          </div>
        </div>

        {/* Options */}
        <div className="grid gap-3 rounded-[8px] border border-border-subtle bg-elevated p-3.5 sm:grid-cols-2 lg:grid-cols-4">
          {tab !== 'historical' && (
            <label className={`block w-full text-xs ${tab === 'squad' || tab === 'master' ? 'sm:col-span-2' : ''}`}>
              <span className="mb-1 block font-medium text-ink-secondary">Target Team</span>
              <select
                value={teamId}
                onChange={(e) => setTeamId(e.target.value)}
                className="h-9 w-full rounded-[6px] px-2.5 text-xs"
              >
                {tab === 'master' && (
                  <option value="__auto__">
                    Auto-detect / Create Team from Workbook (TeamInfo sheet)
                  </option>
                )}
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.code} — {t.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {tab === 'master' && (
            <>
              <label className="block text-xs">
                <span className="mb-1 block font-medium text-ink-secondary">Default Season</span>
                <input
                  type="text"
                  value={season}
                  onChange={(e) => setSeason(e.target.value)}
                  className="h-9 w-full rounded-[6px] px-2.5 text-xs"
                  placeholder="Overall / 2026"
                />
              </label>
              <label className="block text-xs">
                <span className="mb-1 block font-medium text-ink-secondary">Default Format</span>
                <select
                  value={format}
                  onChange={(e) => setFormat(e.target.value)}
                  className="h-9 w-full rounded-[6px] px-2.5 text-xs"
                >
                  <option value="T20">T20</option>
                  <option value="ODI">ODI</option>
                </select>
              </label>
            </>
          )}
          {tab === 'squad' && (
            <div className="hidden sm:block sm:col-span-2 self-end pb-2 text-xs text-ink-muted">
              Safe merge updates bio &amp; roles while preserving existing player statistics.
            </div>
          )}

          {tab === 'stats' && (
            <>
              <label className="block text-xs">
                <span className="mb-1 block font-medium text-ink-secondary">Import Mode</span>
                <select
                  value={mode}
                  onChange={(e) => setMode(e.target.value as 'aggregate' | 'match_logs')}
                  className="h-9 w-full rounded-[6px] px-2.5 text-xs"
                >
                  <option value="aggregate">Aggregate Stats</option>
                  <option value="match_logs">Match-by-Match Logs</option>
                </select>
              </label>
              <label className="block text-xs">
                <span className="mb-1 block font-medium text-ink-secondary">Season</span>
                <input
                  type="text"
                  value={season}
                  onChange={(e) => setSeason(e.target.value)}
                  className="h-9 w-full rounded-[6px] px-2.5 text-xs"
                  placeholder="2025 / Overall"
                />
              </label>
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
              <label className="block text-xs sm:col-span-2">
                <span className="mb-1 block font-medium text-ink-secondary">Data Source Provenance</span>
                <input
                  type="text"
                  value={source}
                  onChange={(e) => setSource(e.target.value)}
                  className="h-9 w-full rounded-[6px] px-2.5 text-xs"
                  placeholder="e.g., Official IPL Sheet"
                />
              </label>
              <label className="flex items-center gap-2 pt-4 text-xs text-ink-secondary sm:col-span-2">
                <input
                  type="checkbox"
                  checked={createMissing}
                  onChange={(e) => setCreateMissing(e.target.checked)}
                  className="h-3.5 w-3.5 accent-brand-crimson"
                />
                Create new player records for unmatched names
              </label>
            </>
          )}
        </div>

        {/* File Picker */}
        <label className="flex cursor-pointer flex-col items-center justify-center rounded-[10px] border-2 border-dashed border-border-strong bg-elevated px-6 py-8 text-center transition-control hover:border-brand-crimson">
          <FileSpreadsheet className="h-8 w-8 text-brand-crimson" />
          <span className="mt-2 text-sm font-semibold text-ink">
            {file ? file.name : 'Choose Excel workbook (.xlsx or .xls)'}
          </span>
          <span className="mt-1 text-xs text-ink-muted">
            {file
              ? `${(file.size / 1024).toFixed(1)} KB — ready to preview and validate`
              : tab === 'master'
                ? 'One workbook imports TeamInfo, Squad, all 52 PlayerStats columns, MatchLogs & HistoricalMatches together'
                : tab === 'squad'
                  ? 'Safe merge: updates squad info without erasing existing player stats'
                  : tab === 'stats'
                    ? 'Missing values remain unavailable — zero fabricated numbers'
                    : 'Used chronologically for leak-free win-probability ML calibration'}
          </span>
          <input
            type="file"
            accept=".xlsx,.xls"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) {
                setFile(f);
                setPreview(null);
                if (tab !== 'historical') {
                  void handlePreview(f);
                }
              }
            }}
          />
        </label>

        {error && <NoticeBanner tone="error" title="Import Error">{error}</NoticeBanner>}
        {resultMsg && (
          <NoticeBanner tone="success" title="Import Complete">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5" />
              {resultMsg}
            </span>
          </NoticeBanner>
        )}

        {/* Master Team Multi-Sheet Preview */}
        {tab === 'master' && masterPreview && (
          <div className="space-y-3 rounded-[9px] border border-border-subtle bg-elevated p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="font-semibold text-ink">Detected Sheets:</span>
                {masterPreview.sheets_analyzed.length > 0 ? (
                  masterPreview.sheets_analyzed.map((s) => (
                    <Badge key={s} tone="win">{s}</Badge>
                  ))
                ) : (
                  <Badge tone="warn">None</Badge>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge tone="crimson">{masterPreview.total_players} Players</Badge>
                <Badge tone="info">{masterPreview.stats_records.length} Stat Profiles</Badge>
                <Badge tone="neutral">{masterPreview.match_logs.length} Match Logs</Badge>
                <Badge tone="warn">{masterPreview.total_historical_matches} Historical Matches</Badge>
              </div>
            </div>

            {masterPreview.team_info && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-[7px] border border-border-subtle bg-surface px-3 py-2 text-xs">
                <span className="font-semibold text-ink">TeamInfo:</span>
                {masterPreview.team_info.team_name && (
                  <span className="text-ink-secondary">{masterPreview.team_info.team_name}</span>
                )}
                {masterPreview.team_info.team_code && (
                  <span className="font-mono font-semibold text-brand-crimson">{masterPreview.team_info.team_code}</span>
                )}
                {masterPreview.team_info.home_venue && (
                  <span className="text-ink-muted">{masterPreview.team_info.home_venue}</span>
                )}
                {masterPreview.team_info.season && (
                  <Badge tone="neutral">Season: {masterPreview.team_info.season}</Badge>
                )}
              </div>
            )}

            {masterPreview.stat_columns_detected.length > 0 && (
              <div className="space-y-1">
                <div className="text-[11px] font-medium text-ink-muted">
                  Stat columns detected ({masterPreview.stat_columns_detected.length}):
                </div>
                <div className="flex flex-wrap gap-1">
                  {masterPreview.stat_columns_detected.slice(0, 18).map((col) => (
                    <Badge key={col} tone="neutral" className="font-mono text-[10px] px-1.5 py-0">
                      {col}
                    </Badge>
                  ))}
                  {masterPreview.stat_columns_detected.length > 18 && (
                    <Badge tone="neutral" className="font-mono text-[10px] px-1.5 py-0">
                      +{masterPreview.stat_columns_detected.length - 18} more
                    </Badge>
                  )}
                </div>
              </div>
            )}

            {masterPreview.warnings && masterPreview.warnings.length > 0 && (
              <NoticeBanner tone="warning" title="Validation Warnings">
                <ul className="list-disc pl-4 text-xs">
                  {masterPreview.warnings.slice(0, 6).map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </NoticeBanner>
            )}

            {masterPreview.players.length > 0 && (
              <div className="max-h-48 overflow-auto rounded-[8px] border border-border-subtle">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-surface text-ink-secondary">
                    <tr>
                      <th className="border-b border-border-subtle px-3 py-2 font-semibold">Player Name</th>
                      <th className="border-b border-border-subtle px-3 py-2 font-semibold">Role</th>
                      <th className="border-b border-border-subtle px-3 py-2 font-semibold">Nationality</th>
                      <th className="border-b border-border-subtle px-3 py-2 font-semibold">Bowling Type</th>
                      <th className="border-b border-border-subtle px-3 py-2 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle bg-surface">
                    {masterPreview.players.slice(0, 12).map((p, i) => (
                      <tr key={i} className="hover:bg-subtle">
                        <td className="whitespace-nowrap px-3 py-1.5 font-medium text-ink">
                          {String(p.full_name || '—')}
                        </td>
                        <td className="whitespace-nowrap px-3 py-1.5 text-ink-secondary">
                          {String(p.role || '—')}
                        </td>
                        <td className="whitespace-nowrap px-3 py-1.5 text-ink-secondary">
                          {String(p.nationality || '—')}
                        </td>
                        <td className="whitespace-nowrap px-3 py-1.5 text-ink-secondary">
                          {String(p.bowling_type || '—')}
                        </td>
                        <td className="whitespace-nowrap px-3 py-1.5 text-ink-secondary">
                          {String(p.availability_status || 'Available')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Sheet picker & Warnings */}
        {tab !== 'master' && preview && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs text-ink-secondary">
                <Badge tone="crimson">{preview.total_rows} rows</Badge>
                {preview.duplicates && preview.duplicates.length > 0 && (
                  <Badge tone="warn">
                    <AlertTriangle className="h-3 w-3" />
                    {preview.duplicates.length} duplicates detected
                  </Badge>
                )}
              </div>
              {preview.sheets && preview.sheets.length > 1 && (
                <select
                  value={sheetName}
                  onChange={(e) => {
                    setSheetName(e.target.value);
                    void handlePreview(undefined, e.target.value);
                  }}
                  className="h-8 rounded-[6px] px-2 text-xs"
                >
                  {preview.sheets.map((s) => (
                    <option key={s} value={s}>
                      Sheet: {s}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {preview.warnings && preview.warnings.length > 0 && (
              <NoticeBanner tone="warning" title="Validation Warnings">
                <ul className="list-disc pl-4 text-xs">
                  {preview.warnings.slice(0, 6).map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </NoticeBanner>
            )}

            {previewRows.length > 0 && (
              <div className="max-h-56 overflow-auto rounded-[8px] border border-border-subtle">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-elevated text-ink-secondary">
                    <tr>
                      {previewCols.map((c) => (
                        <th key={c} className="whitespace-nowrap border-b border-border-subtle px-3 py-2 font-semibold">
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle bg-surface">
                    {previewRows.slice(0, 12).map((row, i) => (
                      <tr key={i} className="hover:bg-subtle">
                        {previewCols.map((c) => (
                          <td key={c} className="whitespace-nowrap px-3 py-1.5 font-mono text-[11.5px] text-ink">
                            {row[c] === null || row[c] === undefined || row[c] === ''
                              ? '—'
                              : String(row[c])}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-border-subtle pt-4">
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          {tab !== 'historical' && file && !preview && !masterPreview && (
            <Button variant="outline" onClick={() => void handlePreview()} disabled={busy}>
              Preview Workbook
            </Button>
          )}
          <Button
            variant="primary"
            onClick={() => void handleCommit()}
            disabled={!file || busy}
          >
            <Upload className="h-3.5 w-3.5" />
            {busy
              ? 'Importing...'
              : tab === 'master'
                ? 'Commit Master Workbook'
                : `Commit ${tab === 'squad' ? 'Squad' : tab === 'stats' ? 'Stats' : 'Matches'}`}
          </Button>
        </div>
      </div>
    </Modal>

    <TemplateAiPromptModal
      open={promptModalOpen}
      onClose={() => setPromptModalOpen(false)}
      filename={downloadedFilename}
      defaultTeamName={selectedTeamName}
    />
    </>
  );
};
