import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Plus,
  Upload,
} from 'lucide-react';
import { cricketApi } from '../../api/cricketClient';
import { useCricket } from '../../context/CricketContext';
import { useApp } from '../../context/AppContext';
import { Badge } from '../ui/Primitives';
import {
  TemplateAiPromptModal,
  downloadExcelTemplate,
} from './TemplateAiPromptModal';
import type { CricketTeam, TeamFileUploadResult } from '../../types/cricket';

interface TeamFileUploadCardProps {
  team?: CricketTeam | null;
  label?: string;
  matchId?: string;
  allowCreateTeam?: boolean;
  compact?: boolean;
  season?: string;
  format?: string;
  onUploaded?: (result: TeamFileUploadResult) => void;
}

export const TeamFileUploadCard: React.FC<TeamFileUploadCardProps> = ({
  team,
  label,
  matchId,
  allowCreateTeam = false,
  compact = false,
  season = 'Overall',
  format = 'T20',
  onUploaded,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const { refreshAll } = useCricket();
  const { pushToast } = useApp();

  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [lastResult, setLastResult] = useState<TeamFileUploadResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [createMode, setCreateMode] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customCode, setCustomCode] = useState('');
  const [downloadingTpl, setDownloadingTpl] = useState(false);
  const [promptModalOpen, setPromptModalOpen] = useState(false);
  const [downloadedFilename, setDownloadedFilename] = useState('');

  const handleDownloadMasterTemplate = async () => {
    setDownloadingTpl(true);
    try {
      const fname = await downloadExcelTemplate(
        cricketApi.getTemplateUrl('master_team'),
        'kingsiq_master_team_template.xlsx',
      );
      setDownloadedFilename(fname);
      pushToast({
        tone: 'info',
        title: 'Master template downloaded',
        description: 'Copy the AI prompt to fill all 5 sheets with verified team data.',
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

  const playerCount = Number(team?.player_count ?? 0);
  const statsCount = Number(team?.players_with_stats ?? 0);
  const coveragePct =
    team?.stat_coverage_pct !== undefined && team?.stat_coverage_pct !== null
      ? Number(team.stat_coverage_pct)
      : playerCount > 0
        ? Math.round((statsCount / playerCount) * 100)
        : 0;

  const processFile = async (file: File) => {
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    if (!['xlsx', 'xls'].includes(ext)) {
      setError('Please upload a valid .xlsx or .xls Excel file.');
      return;
    }
    if (createMode && !customName.trim()) {
      setError('Enter the opponent team name before uploading.');
      return;
    }
    if (!createMode && !team?.id) {
      setError('Select a team first before uploading.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const res = await cricketApi.uploadTeamFile({
        file,
        team_id: createMode ? undefined : team?.id,
        team_name: createMode ? customName.trim() : undefined,
        team_code: createMode ? (customCode.trim() || undefined) : undefined,
        match_id: matchId,
        season,
        format,
      });
      setLastResult(res);
      setCreateMode(false);
      setCustomName('');
      setCustomCode('');
      await refreshAll();
      const histMsg =
        (res.historical_matches_imported ?? 0) > 0
          ? `, ${res.historical_matches_imported} historical match(es)`
          : '';
      pushToast({
        tone: 'success',
        title: `${res.team.code} Excel file analyzed`,
        description: `${res.team.player_count ?? 0} player(s), ${res.stats_imported} stat profile(s)${histMsg} loaded${res.match_xi_synced ? ' & Playing XI synced' : ''}.`,
      });
      if (onUploaded) onUploaded(res);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to parse team Excel file.';
      setError(msg);
      pushToast({ tone: 'error', title: 'Team Excel upload failed', description: msg });
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <>
    <div
      className={`rounded-[9px] border transition-control ${
        dragging
          ? 'border-brand-crimson bg-brand-crimson-soft'
          : 'border-border-subtle bg-elevated'
      } ${compact ? 'p-3' : 'p-3.5'}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        const f = e.dataTransfer.files?.[0];
        if (f) void processFile(f);
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <FileSpreadsheet className="h-4 w-4 shrink-0 text-brand-crimson" />
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-ink">
              {label || (team ? `${team.code} Data File` : 'Team Excel File')}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-ink-muted">
              {playerCount > 0 ? (
                <>
                  <span className="font-mono text-ink-secondary tabular-nums">
                    {playerCount} player{playerCount === 1 ? '' : 's'}
                  </span>
                  <span>·</span>
                  <span
                    className={`font-mono tabular-nums ${
                      coveragePct > 0 ? 'text-status-win' : 'text-status-warn'
                    }`}
                  >
                    {coveragePct.toFixed(0)}% stats
                  </span>
                </>
              ) : (
                <span className="text-status-warn">No squad/stats file uploaded yet</span>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={downloadingTpl}
            onClick={() => void handleDownloadMasterTemplate()}
            title="Download all-in-one Master Team Excel template"
            className="inline-flex h-7 items-center gap-1 rounded-[6px] border border-border-subtle bg-surface px-2 text-[11px] font-medium text-ink-secondary transition-control hover:border-brand-crimson hover:text-ink disabled:opacity-60"
          >
            <Download className="h-3 w-3 text-brand-crimson" />
            {downloadingTpl ? 'Saving...' : 'Master Template'}
          </button>
          {allowCreateTeam && (
            <button
              type="button"
              onClick={() => {
                setCreateMode((v) => !v);
                setError(null);
              }}
              className="inline-flex h-7 items-center gap-1 rounded-[6px] border border-border-subtle bg-surface px-2 text-[11px] font-medium text-ink-secondary transition-control hover:border-border-strong hover:text-ink"
            >
              <Plus className="h-3 w-3" />
              {createMode ? 'Cancel' : 'New Team'}
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => fileRef.current?.click()}
            className="inline-flex h-7 items-center gap-1.5 rounded-[6px] border border-brand-crimson-border bg-brand-crimson-soft px-2.5 text-[11px] font-semibold text-[color:var(--brand-crimson-text)] transition-control hover:bg-brand-crimson hover:text-white disabled:opacity-60"
          >
            {busy ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Upload className="h-3 w-3" />
            )}
            {busy ? 'Parsing...' : playerCount > 0 ? 'Upload / Update' : 'Upload .xlsx'}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx,.xls"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void processFile(f);
            }}
          />
        </div>
      </div>

      {createMode && (
        <div className="mt-2.5 grid grid-cols-3 gap-2 border-t border-border-subtle pt-2.5">
          <input
            type="text"
            value={customName}
            onChange={(e) => setCustomName(e.target.value)}
            placeholder="Team Name (e.g. Mumbai Indians)"
            className="col-span-2 h-8 rounded-[6px] px-2.5 text-xs"
          />
          <input
            type="text"
            value={customCode}
            onChange={(e) => setCustomCode(e.target.value.toUpperCase())}
            placeholder="Code (MI)"
            maxLength={8}
            className="h-8 rounded-[6px] px-2.5 font-mono text-xs uppercase"
          />
        </div>
      )}

      {!compact && !lastResult && !error && (
        <p className="mt-2 text-[11px] leading-snug text-ink-muted">
          Upload a single <span className="font-semibold text-ink-secondary">Master Team Workbook</span> (TeamInfo + Squad + Stats + MatchLogs + HistoricalMatches) or any individual <span className="font-mono">.xlsx/.xls</span> file.
        </p>
      )}

      {error && (
        <div className="mt-2 rounded-[6px] border border-status-danger/30 bg-status-danger-soft px-2.5 py-1.5 text-[11px] text-status-danger">
          {error}
        </div>
      )}

      {lastResult && !error && (
        <div className="mt-2 rounded-[6px] border border-status-win/30 bg-status-win-soft px-2.5 py-2 text-[11px] text-ink">
          <div className="flex flex-wrap items-center gap-1.5 font-semibold text-status-win">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span>
              {lastResult.team.code}: {lastResult.team.player_count ?? 0} players · {lastResult.stats_imported} stat row(s)
              {lastResult.logs_imported > 0 ? ` · ${lastResult.logs_imported} match log(s)` : ''}
              {(lastResult.historical_matches_imported ?? 0) > 0
                ? ` · ${lastResult.historical_matches_imported} historical match(es)`
                : ''}
            </span>
          </div>
          {(lastResult.stat_columns_detected?.length > 0 || lastResult.extra_columns_detected?.length > 0) && (
            <div className="mt-1 flex flex-wrap gap-1">
              {[...lastResult.stat_columns_detected, ...lastResult.extra_columns_detected]
                .slice(0, 8)
                .map((col) => (
                  <Badge key={col} tone="neutral" className="text-[10px] px-1.5 py-0 font-mono">
                    {col}
                  </Badge>
                ))}
            </div>
          )}
        </div>
      )}
    </div>

    <TemplateAiPromptModal
      open={promptModalOpen}
      onClose={() => setPromptModalOpen(false)}
      filename={downloadedFilename}
      defaultTeamName={customName.trim() || team?.name || ''}
    />
    </>
  );
};
