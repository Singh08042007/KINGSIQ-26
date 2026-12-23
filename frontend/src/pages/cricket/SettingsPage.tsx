import React, { useCallback, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Database,
  Download,
  HardDrive,
  Lock,
  Moon,
  RefreshCw,
  RotateCcw,
  Server,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { useApp } from '../../context/AppContext';
import { useCricket } from '../../context/CricketContext';
import { cricketApi } from '../../api/cricketClient';
import type { DbSummaryResponse } from '../../types/cricket';
import { KingsIqEmblem } from '../../components/brand/KingsIqEmblem';
import { CredentialsConfigCard } from '../../components/cricket/CredentialsConfigCard';
import {
  TemplateAiPromptModal,
  downloadExcelTemplate,
} from '../../components/cricket/TemplateAiPromptModal';
import {
  Badge,
  Button,
  Modal,
  NoticeBanner,
  SectionHeader,
  Surface,
} from '../../components/ui/Primitives';

export const SettingsPage: React.FC = () => {
  const location = useLocation();
  const { theme, setTheme } = useTheme();
  const { health, refreshHealth, refreshSessions, selectSession, pushToast } = useApp();
  const {
    settings,
    primaryTeam,
    teamName,
    teamCode,
    teamLogoUrl,
    refreshAll,
    aiMode,
    isAiEnabled,
    aiModeBusy,
    setAiMode,
  } = useCricket();

  const [identityName, setIdentityName] = useState(teamName);
  const [identityCode, setIdentityCode] = useState(teamCode);
  const [identityVenue, setIdentityVenue] = useState(
    primaryTeam?.home_venue || settings.default_venue || '',
  );
  const [identityBusy, setIdentityBusy] = useState(false);

  useEffect(() => {
    setIdentityName(teamName);
    setIdentityCode(teamCode);
    setIdentityVenue(primaryTeam?.home_venue || settings.default_venue || '');
  }, [teamName, teamCode, primaryTeam?.home_venue, settings.default_venue]);

  useEffect(() => {
    if (location.hash === '#credentials') {
      const timer = window.setTimeout(() => {
        document.getElementById('credentials')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [location.hash]);

  const [logoBusy, setLogoBusy] = useState(false);
  const [histBusy, setHistBusy] = useState(false);
  const [histResult, setHistResult] = useState<string | null>(null);

  const [downloadingTpl, setDownloadingTpl] = useState<string | null>(null);
  const [promptModalOpen, setPromptModalOpen] = useState(false);
  const [downloadedFilename, setDownloadedFilename] = useState('');

  const handleDownloadTemplate = async (
    type: 'master_team' | 'squad' | 'player_stats' | 'match_logs' | 'historical_matches',
  ) => {
    setDownloadingTpl(type);
    try {
      const fname = await downloadExcelTemplate(
        cricketApi.getTemplateUrl(type),
        `KINGSIQ_${type}_template.xlsx`,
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
      setDownloadingTpl(null);
    }
  };

  const [dbSummary, setDbSummary] = useState<DbSummaryResponse | null>(null);
  const [dbLoading, setDbLoading] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);
  const [showSql, setShowSql] = useState(false);
  const [sqlCopied, setSqlCopied] = useState(false);

  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetConfirmInput, setResetConfirmInput] = useState('');
  const [keepPbksSquad, setKeepPbksSquad] = useState(false);
  const [clearFiles, setClearFiles] = useState(true);
  const [resetBusy, setResetBusy] = useState(false);

  const loadDbSummary = useCallback(async () => {
    setDbLoading(true);
    setDbError(null);
    try {
      const summary = await cricketApi.getDbSummary();
      setDbSummary(summary);
    } catch (err) {
      setDbError(err instanceof Error ? err.message : 'Unable to load database summary');
    } finally {
      setDbLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDbSummary();
  }, [loadDbSummary]);

  const handleCopySql = async () => {
    if (!dbSummary?.truncate_sql) return;
    try {
      await navigator.clipboard.writeText(dbSummary.truncate_sql);
      setSqlCopied(true);
      pushToast({ tone: 'success', title: 'Truncate SQL copied to clipboard' });
      window.setTimeout(() => setSqlCopied(false), 2500);
    } catch {
      pushToast({ tone: 'warning', title: 'Copy failed', description: 'Select the SQL text manually and copy it.' });
    }
  };

  const handleOpenResetModal = () => {
    setResetConfirmInput('');
    setKeepPbksSquad(false);
    setClearFiles(true);
    setResetModalOpen(true);
  };

  const handleConfirmReset = async () => {
    if (resetConfirmInput.trim() !== 'RESET' || resetBusy) return;
    setResetBusy(true);
    try {
      const result = await cricketApi.resetSystem({
        confirm_text: 'RESET',
        keep_pbks_squad: keepPbksSquad,
        clear_files: clearFiles,
      });
      try {
        localStorage.removeItem('kingsiq.activeSessionId');
      } catch {
        // ignore storage errors
      }
      await selectSession(null);
      await Promise.all([refreshAll(), refreshSessions(), refreshHealth(), loadDbSummary()]);
      setResetModalOpen(false);
      setResetConfirmInput('');
      pushToast({
        tone: 'success',
        title: result.mode === 'keep_pbks' ? 'Match & analysis data cleared' : 'Whole system reset complete',
        description: result.message,
      });
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'System reset failed',
        description: err instanceof Error ? err.message : 'Unknown error',
      });
    } finally {
      setResetBusy(false);
    }
  };

  const handleSaveTeamIdentity = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = identityName.trim();
    const cleanCode = identityCode.trim().toUpperCase();
    if (cleanName.length < 2) {
      pushToast({ tone: 'warning', title: 'Team name must be at least 2 characters.' });
      return;
    }
    if (!/^[A-Z0-9_-]{2,10}$/.test(cleanCode)) {
      pushToast({
        tone: 'warning',
        title: 'Team code must be 2–10 letters, numbers, hyphens, or underscores.',
      });
      return;
    }
    setIdentityBusy(true);
    try {
      await cricketApi.updateSettings({
        primary_team_name: cleanName,
        primary_team_code: cleanCode,
        default_venue: identityVenue.trim() || undefined,
      });
      await refreshAll();
      pushToast({
        tone: 'success',
        title: 'Team identity updated',
        description: `Workspace branding switched to ${cleanName} (${cleanCode}).`,
      });
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Could not update team identity',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setIdentityBusy(false);
    }
  };

  const handleRestoreDefaultTeam = async () => {
    setIdentityBusy(true);
    try {
      await cricketApi.updateSettings({ restore_default_team: true });
      await refreshAll();
      pushToast({
        tone: 'info',
        title: 'Restored default team (Punjab Kings)',
        description: 'Name, code (PBKS), home venue, and official shield crest restored.',
      });
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Could not restore default team',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setIdentityBusy(false);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setLogoBusy(true);
    try {
      await cricketApi.uploadLogo(f);
      await refreshAll();
      pushToast({ tone: 'success', title: 'Team logo updated' });
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Logo upload failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setLogoBusy(false);
    }
  };

  const handleResetLogo = async () => {
    setLogoBusy(true);
    try {
      await cricketApi.deleteLogo();
      await refreshAll();
      pushToast({ tone: 'info', title: 'Restored default Punjab Kings shield' });
    } finally {
      setLogoBusy(false);
    }
  };

  const handleHistoricalUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setHistBusy(true);
    setHistResult(null);
    try {
      const res = await cricketApi.importHistoricalMatches(f);
      const msg = `Imported ${res.rows_inserted} historical matches (${res.rows_processed} rows processed).`;
      setHistResult(msg);
      pushToast({ tone: 'success', title: 'Historical dataset imported', description: msg });
      void refreshAll();
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Import failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setHistBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Platform Settings"
        subtitle="Operating mode, dynamic credentials, theme appearance, historical ML datasets, and diagnostics"
      />

      {/* Operating Mode: With AI vs Without AI */}
      <Surface className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-xl font-bold text-ink">
              Operating Mode — With AI vs Without AI
            </h3>
            <p className="text-xs text-ink-secondary">
              Toggle between full Gemini AI intelligence and 100% local deterministic analytics instantly.
            </p>
          </div>
          <Badge tone={isAiEnabled ? 'gold' : 'neutral'}>
            {aiModeBusy ? (
              'Switching...'
            ) : isAiEnabled ? (
              <>
                <Sparkles className="h-3 w-3" />
                Live: With AI Mode
              </>
            ) : (
              <>
                <Lock className="h-3 w-3" />
                Live: Without AI Mode
              </>
            )}
          </Badge>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <button
            type="button"
            disabled={aiModeBusy}
            onClick={() => void setAiMode('without_ai')}
            className={`rounded-[10px] border bg-elevated p-4 text-left transition-control disabled:opacity-70 ${
              aiMode === 'without_ai'
                ? 'border-status-win ring-1 ring-status-win'
                : 'border-border-subtle hover:border-border-strong'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-ink">
                <Lock className="h-4 w-4 text-status-win" />
                Without AI Mode (Offline / Zero API Calls)
              </div>
              {aiMode === 'without_ai' && <CheckCircle2 className="h-4 w-4 text-status-win" />}
            </div>
            <p className="mt-1 text-xs text-ink-secondary">
              No Gemini API key required. All outbound LLM calls are locked server-side and in the UI.
            </p>
            <ul className="mt-3 space-y-1.5 text-[11.5px] text-ink-secondary">
              <li className="flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-status-win" />
                Live ball-by-ball scoring, DLS win probability &amp; tactical intel
              </li>
              <li className="flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-status-win" />
                Pre-match predictions, Monte Carlo CIs &amp; 10-axis radar
              </li>
              <li className="flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-status-win" />
                Worm, Manhattan, CRR/RRR, Excel BI, Squad Builder &amp; PDF/XLSX exports
              </li>
            </ul>
          </button>

          <button
            type="button"
            disabled={aiModeBusy}
            onClick={() => void setAiMode('with_ai')}
            className={`rounded-[10px] border bg-elevated p-4 text-left transition-control disabled:opacity-70 ${
              aiMode === 'with_ai'
                ? 'border-brand-gold ring-1 ring-brand-gold'
                : 'border-border-subtle hover:border-border-strong'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-ink">
                <Sparkles className="h-4 w-4 text-brand-gold" />
                With AI Mode (Gemini Flash + Local Engine)
              </div>
              {aiMode === 'with_ai' && <CheckCircle2 className="h-4 w-4 text-brand-gold" />}
            </div>
            <p className="mt-1 text-xs text-ink-secondary">
              Everything in Without AI Mode, plus grounded Gemini AI narratives and interactive Q&amp;A.
            </p>
            <ul className="mt-3 space-y-1.5 text-[11.5px] text-ink-secondary">
              <li className="flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-brand-gold" />
                Deep AI Match Analysis &amp; live next-over tactical briefings
              </li>
              <li className="flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-brand-gold" />
                Pre-match AI matchup narratives &amp; winning blueprints
              </li>
              <li className="flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-brand-gold" />
                Gemini Cricket Analyst chat &amp; General Excel BI executive summaries
              </li>
            </ul>
          </button>
        </div>
      </Surface>

      {/* Dynamic Credentials & Environment Configuration */}
      <CredentialsConfigCard />

      {/* Appearance: Dual Theme Switcher */}
      <Surface className="p-5 space-y-4">
        <div>
          <h3 className="font-display text-xl font-bold text-ink">Theme Appearance</h3>
          <p className="text-xs text-ink-secondary">
            Every surface, table, and chart updates instantly across PBKS Carbon Noir and PBKS Studio Light themes.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => setTheme('dark')}
            className={`rounded-[10px] border p-4 text-left transition-control ${
              theme === 'dark'
                ? 'border-brand-crimson ring-1 ring-brand-crimson'
                : 'border-border-subtle hover:border-border-strong'
            }`}
            style={{ backgroundColor: '#08090C', color: '#F1F5F9' }}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-semibold text-sm">
                <Moon className="h-4 w-4 text-[#D91E2A]" />
                PBKS Carbon Noir
              </div>
              {theme === 'dark' && <CheckCircle2 className="h-4 w-4 text-[#E9C349]" />}
            </div>
            <div className="mt-3 flex gap-2">
              <div className="h-8 flex-1 rounded bg-[#101319] border border-[#232936]" />
              <div className="h-8 w-10 rounded bg-[#D91E2A]" />
              <div className="h-8 w-10 rounded bg-[#E9C349]" />
            </div>
          </button>

          <button
            type="button"
            onClick={() => setTheme('light')}
            className={`rounded-[10px] border p-4 text-left transition-control ${
              theme === 'light'
                ? 'border-brand-crimson ring-1 ring-brand-crimson'
                : 'border-border-subtle hover:border-border-strong'
            }`}
            style={{ backgroundColor: '#F6F7F9', color: '#0F1218' }}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-semibold text-sm">
                <Sun className="h-4 w-4 text-[#B10019]" />
                PBKS Studio Light
              </div>
              {theme === 'light' && <CheckCircle2 className="h-4 w-4 text-[#8C6A00]" />}
            </div>
            <div className="mt-3 flex gap-2">
              <div className="h-8 flex-1 rounded bg-[#FFFFFF] border border-[#E2E6EE]" />
              <div className="h-8 w-10 rounded bg-[#B10019]" />
              <div className="h-8 w-10 rounded bg-[#8C6A00]" />
            </div>
          </button>
        </div>
      </Surface>

      {/* Team Identity & Branding + Historical Dataset */}
      <Surface className="p-5 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display text-xl font-bold text-ink">
                Team Identity &amp; Branding
              </h3>
              <Badge tone={settings.is_default_team ? 'crimson' : 'gold'}>
                {settings.is_default_team ? 'Default: Punjab Kings' : `Custom: ${teamCode}`}
              </Badge>
            </div>
            <p className="mt-0.5 text-xs text-ink-secondary">
              Customize your primary team name, short code, home venue, and logo across the entire dashboard, charts, browser tab, and AI analyst. Punjab Kings (PBKS) remains the default.
            </p>
          </div>
          {!settings.is_default_team && (
            <Button
              variant="secondary"
              size="sm"
              disabled={identityBusy || logoBusy}
              onClick={() => void handleRestoreDefaultTeam()}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Restore Punjab Kings Default
            </Button>
          )}
        </div>

        <div className="grid gap-6 lg:grid-cols-12">
          {/* Logo Column */}
          <div className="flex items-start gap-4 rounded-[9px] border border-border-subtle bg-elevated p-4 lg:col-span-5">
            <KingsIqEmblem size={64} logoUrl={teamLogoUrl} teamName={teamName} />
            <div className="min-w-0 space-y-1">
              <div className="truncate text-sm font-semibold text-ink">{teamName}</div>
              <div className="font-mono text-[11px] text-ink-muted">
                Code: <strong className="text-brand-crimson">{teamCode}</strong>
                {settings.logo_filename ? ` · Custom: ${settings.logo_filename}` : ' · Default Shield'}
              </div>
              <p className="text-[11.5px] leading-relaxed text-ink-muted">
                Upload a PNG, JPG, SVG, or WEBP logo (max 2MB) to override the default Punjab Kings crest.
              </p>
              <div className="flex flex-wrap gap-2 pt-2">
                <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[6px] bg-brand-crimson px-3 text-xs font-medium text-white hover:bg-brand-crimson-hover">
                  <Upload className="h-3.5 w-3.5" />
                  {logoBusy ? 'Uploading...' : 'Upload Logo'}
                  <input
                    type="file"
                    accept=".png,.jpg,.jpeg,.svg,.webp"
                    className="hidden"
                    onChange={(e) => void handleLogoUpload(e)}
                  />
                </label>
                {teamLogoUrl && (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={logoBusy}
                    onClick={() => void handleResetLogo()}
                  >
                    Remove Custom Logo
                  </Button>
                )}
              </div>
            </div>
          </div>

          {/* Name / Code / Venue Form */}
          <form onSubmit={handleSaveTeamIdentity} className="space-y-3 lg:col-span-7">
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block text-xs sm:col-span-2">
                <span className="mb-1 block font-medium text-ink-secondary">
                  Primary Team Name
                </span>
                <input
                  type="text"
                  value={identityName}
                  onChange={(e) => setIdentityName(e.target.value)}
                  placeholder="Punjab Kings"
                  minLength={2}
                  maxLength={120}
                  required
                  className="h-9 w-full rounded-[6px] px-3 text-sm"
                />
              </label>
              <label className="block text-xs">
                <span className="mb-1 block font-medium text-ink-secondary">
                  Team Code (2–10)
                </span>
                <input
                  type="text"
                  value={identityCode}
                  onChange={(e) =>
                    setIdentityCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))
                  }
                  placeholder="PBKS"
                  minLength={2}
                  maxLength={10}
                  required
                  className="h-9 w-full rounded-[6px] px-3 font-mono text-sm uppercase"
                />
              </label>
            </div>
            <label className="block text-xs">
              <span className="mb-1 block font-medium text-ink-secondary">Home Venue</span>
              <input
                type="text"
                value={identityVenue}
                onChange={(e) => setIdentityVenue(e.target.value)}
                placeholder="Maharaja Yadavindra Singh International Cricket Stadium, Mullanpur"
                maxLength={200}
                className="h-9 w-full rounded-[6px] px-3 text-xs"
              />
            </label>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-[11px] text-ink-muted">
                Changes save immediately to PostgreSQL and refresh sidebar, top bar, charts &amp; AI prompts.
              </span>
              <Button type="submit" variant="primary" size="sm" disabled={identityBusy}>
                <Check className="h-3.5 w-3.5" />
                {identityBusy ? 'Saving...' : 'Save Team Identity'}
              </Button>
            </div>
          </form>
        </div>
      </Surface>

      {/* Historical Match Dataset */}
      <Surface className="p-5 space-y-4">
          <h3 className="font-display text-xl font-bold text-ink">
            Historical Match Dataset (ML Calibration)
          </h3>
          <p className="text-xs text-ink-secondary">
            Import chronological past match outcomes (.xlsx/.xls) to train the leak-free win-probability ML model.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[7px] bg-brand-crimson px-3.5 text-xs font-semibold text-white hover:bg-brand-crimson-hover">
              <Upload className="h-3.5 w-3.5" />
              {histBusy ? 'Importing...' : 'Import Historical Excel'}
              <input
                type="file"
                accept=".xlsx,.xls"
                className="hidden"
                onChange={(e) => void handleHistoricalUpload(e)}
              />
            </label>
            <button
              type="button"
              onClick={() => void handleDownloadTemplate('historical_matches')}
              disabled={downloadingTpl === 'historical_matches'}
              className="inline-flex h-9 items-center gap-1.5 rounded-[7px] border border-border-strong bg-elevated px-3 text-xs font-medium text-ink transition-control hover:bg-subtle disabled:opacity-60 disabled:cursor-not-allowed"
            >
              <Download className="h-3.5 w-3.5 text-brand-crimson" />
              {downloadingTpl === 'historical_matches' ? 'Downloading...' : 'Download Template'}
            </button>
          </div>
          {histResult && <NoticeBanner tone="success">{histResult}</NoticeBanner>}
        </Surface>

      {/* Blank Excel Templates */}
      <Surface className="p-5 space-y-3">
        <h3 className="font-display text-xl font-bold text-ink">Download Blank Excel Templates</h3>

        <button
          type="button"
          onClick={() => void handleDownloadTemplate('master_team')}
          disabled={downloadingTpl === 'master_team'}
          className="flex w-full items-start justify-between gap-3 rounded-[9px] border border-brand-crimson-border bg-brand-crimson-soft p-4 text-left transition-control hover:border-brand-crimson disabled:opacity-60 disabled:cursor-not-allowed"
        >
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold text-ink">
                {downloadingTpl === 'master_team'
                  ? 'Downloading Master Workbook...'
                  : 'Master Team Workbook (All-in-One)'}
              </span>
              <Badge tone="crimson">Recommended</Badge>
            </div>
            <div className="mt-1 text-xs text-ink-secondary">
              Single master <span className="font-mono">.xlsx</span> for PBKS or any opponent — combines{' '}
              <span className="font-mono">TeamInfo</span>, <span className="font-mono">Squad</span>, all 52{' '}
              <span className="font-mono">PlayerStats</span> columns, <span className="font-mono">MatchLogs</span> &amp;{' '}
              <span className="font-mono">HistoricalMatches</span> in one upload.
            </div>
          </div>
          <Download className="h-5 w-5 shrink-0 text-brand-crimson" />
        </button>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { id: 'squad' as const, label: 'Squad Roster Template', desc: 'Name, Role, C/VC, Style' },
            { id: 'player_stats' as const, label: 'Player Stats Template', desc: 'Career, Phase & Matchups' },
            { id: 'match_logs' as const, label: 'Match Logs Template', desc: 'Match-by-match form data' },
            { id: 'historical_matches' as const, label: 'Historical Matches', desc: 'Chronological ML training' },
          ].map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              onClick={() => void handleDownloadTemplate(tpl.id)}
              disabled={downloadingTpl === tpl.id}
              className="flex items-start justify-between gap-2 rounded-[8px] border border-border-subtle bg-elevated p-3.5 text-left transition-control hover:border-brand-crimson disabled:opacity-60 disabled:cursor-not-allowed"
            >
              <div>
                <div className="text-xs font-semibold text-ink">
                  {downloadingTpl === tpl.id ? 'Downloading...' : tpl.label}
                </div>
                <div className="mt-0.5 text-[11px] text-ink-muted">{tpl.desc}</div>
              </div>
              <Download className="h-4 w-4 shrink-0 text-brand-crimson" />
            </button>
          ))}
        </div>
      </Surface>

      {/* Live System Health */}
      <Surface className="p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-xl font-bold text-ink">System Diagnostics</h3>
          <Button variant="secondary" size="sm" onClick={() => void refreshHealth()}>
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh Health
          </Button>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          <div className="rounded-[9px] border border-border-subtle bg-elevated p-4">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-xs font-semibold text-ink">
                <Database className="h-4 w-4 text-brand-crimson" />
                PostgreSQL
              </span>
              <Badge tone={health?.services?.database?.ok ? 'win' : 'danger'}>
                {health?.services?.database?.ok ? 'Online' : 'Offline'}
              </Badge>
            </div>
            <div className="mt-2 font-mono text-[11px] text-ink-muted">
              DB: {health?.services?.database?.database || 'KINGSIQ-26'} · Schema:{' '}
              {health?.services?.database?.schema || 'kingsiq'}
            </div>
          </div>

          <div className="rounded-[9px] border border-border-subtle bg-elevated p-4">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-xs font-semibold text-ink">
                <Server className="h-4 w-4 text-status-info" />
                Python Engine
              </span>
              <Badge tone={health?.services?.python_engine?.ok ? 'win' : 'danger'}>
                {health?.services?.python_engine?.ok ? 'Online' : 'Offline'}
              </Badge>
            </div>
            <div className="mt-2 font-mono text-[11px] text-ink-muted">
              Python {health?.services?.python_engine?.versions?.python || '—'} · pandas{' '}
              {health?.services?.python_engine?.versions?.pandas || '—'}
            </div>
          </div>

          <div className="rounded-[9px] border border-border-subtle bg-elevated p-4">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-xs font-semibold text-ink">
                {!isAiEnabled || health?.services?.gemini?.locked ? (
                  <Lock className="h-4 w-4 text-ink-muted" />
                ) : (
                  <Sparkles className="h-4 w-4 text-status-warn" />
                )}
                Gemini AI
              </span>
              <Badge
                tone={
                  !isAiEnabled || health?.services?.gemini?.locked
                    ? 'neutral'
                    : health?.services?.gemini?.ok
                      ? 'win'
                      : 'warn'
                }
              >
                {!isAiEnabled || health?.services?.gemini?.locked
                  ? 'Locked'
                  : health?.services?.gemini?.ok
                    ? 'Online'
                    : 'Fallback'}
              </Badge>
            </div>
            <div className="mt-2 font-mono text-[11px] text-ink-muted">
              Model: {health?.services?.gemini?.model || 'gemini-3.5-flash-lite'}
              {health?.services?.gemini?.fallback_models?.length
                ? ` · ${health.services.gemini.fallback_models.length} fallback(s)`
                : ''}
            </div>
          </div>
        </div>
      </Surface>

      {/* Database Location & Live Tables */}
      <Surface className="p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 font-display text-xl font-bold text-ink">
              <HardDrive className="h-5 w-5 text-brand-crimson" />
              Database Location &amp; Live Tables
            </h3>
            <p className="mt-0.5 text-xs text-ink-secondary">
              KINGSIQ stores all tables inside the isolated{' '}
              <span className="font-mono font-semibold text-ink">kingsiq</span> schema (not{' '}
              <span className="font-mono">public</span>) inside your local PostgreSQL database.
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void loadDbSummary()}
            disabled={dbLoading}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${dbLoading ? 'animate-spin' : ''}`} />
            {dbLoading ? 'Scanning...' : 'Refresh Tables'}
          </Button>
        </div>

        {dbError && <NoticeBanner tone="error">{dbError}</NoticeBanner>}

        {dbSummary && (
          <>
            {/* Connection Details */}
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-[8px] border border-border-subtle bg-elevated p-3">
                <div className="text-[11px] font-medium text-ink-muted">Host &amp; Port</div>
                <div className="mt-1 font-mono text-xs font-semibold text-ink">
                  {dbSummary.connection.host}:{dbSummary.connection.port}
                </div>
              </div>
              <div className="rounded-[8px] border border-border-subtle bg-elevated p-3">
                <div className="text-[11px] font-medium text-ink-muted">Database / User</div>
                <div className="mt-1 font-mono text-xs font-semibold text-ink">
                  {dbSummary.connection.database} · {dbSummary.connection.user}
                </div>
              </div>
              <div className="rounded-[8px] border border-brand-crimson-border bg-brand-crimson-soft p-3">
                <div className="text-[11px] font-medium text-brand-crimson">Schema (Check Here in pgAdmin)</div>
                <div className="mt-1 font-mono text-xs font-bold text-ink">
                  {dbSummary.connection.schema} ({dbSummary.table_count} tables)
                </div>
              </div>
              <div className="rounded-[8px] border border-border-subtle bg-elevated p-3">
                <div className="text-[11px] font-medium text-ink-muted">Staged Files on Disk</div>
                <div className="mt-1 font-mono text-xs font-semibold text-ink tabular-nums">
                  {dbSummary.connection.disk_files_count} file(s)
                </div>
              </div>
            </div>

            <div className="space-y-2 rounded-[8px] border border-border-subtle bg-elevated p-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-ink">pgAdmin 4 Navigation Path</span>
                <span className="font-mono text-[11px] text-ink-secondary">
                  {dbSummary.connection.pgadmin_path}
                </span>
              </div>
              {dbSummary.connection.data_directory && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-2">
                  <span className="font-semibold text-ink">PostgreSQL Data Directory</span>
                  <span className="font-mono text-[11px] text-ink-secondary break-all">
                    {dbSummary.connection.data_directory}
                  </span>
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-2">
                <span className="font-semibold text-ink">Row Totals</span>
                <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                  <Badge tone="crimson">{dbSummary.user_data_rows} user data rows</Badge>
                  <Badge tone="neutral">{dbSummary.total_rows} total rows incl. team shells</Badge>
                </div>
              </div>
            </div>

            {/* Live Table Row Counts */}
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {dbSummary.tables.map((tbl) => (
                <div
                  key={tbl.table_name}
                  className="flex items-center justify-between gap-2 rounded-[7px] border border-border-subtle bg-elevated px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="truncate font-mono text-[11.5px] font-medium text-ink">
                      {dbSummary.connection.schema}.{tbl.table_name}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Badge tone={tbl.category === 'cricket' ? 'info' : 'neutral'}>
                      {tbl.category === 'cricket' ? 'Cricket' : 'BI'}
                    </Badge>
                    <span className="w-8 text-right font-mono text-xs font-semibold tabular-nums text-ink">
                      {tbl.row_count}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {/* Collapsible pgAdmin Truncate SQL */}
            <div className="overflow-hidden rounded-[8px] border border-border-subtle bg-elevated">
              <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
                <button
                  type="button"
                  onClick={() => setShowSql((prev) => !prev)}
                  className="inline-flex items-center gap-2 text-xs font-semibold text-ink hover:text-brand-crimson"
                >
                  {showSql ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                  pgAdmin 4 Safe Truncate SQL
                </button>
                <Button variant="secondary" size="sm" onClick={() => void handleCopySql()}>
                  {sqlCopied ? <Check className="h-3.5 w-3.5 text-status-win" /> : <Copy className="h-3.5 w-3.5" />}
                  {sqlCopied ? 'Copied' : 'Copy SQL'}
                </Button>
              </div>
              {showSql && (
                <pre className="overflow-x-auto border-t border-border-subtle bg-subtle p-3.5 font-mono text-[11px] leading-relaxed text-ink-secondary">
                  {dbSummary.truncate_sql}
                </pre>
              )}
            </div>
          </>
        )}
      </Surface>

      {/* Danger Zone: Reset Whole System */}
      <Surface className="border-status-danger/40 p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl space-y-1">
            <h3 className="flex items-center gap-2 font-display text-xl font-bold text-status-danger">
              <AlertTriangle className="h-5 w-5" />
              Danger Zone — Reset Whole System
            </h3>
            <p className="text-xs leading-relaxed text-ink-secondary">
              Cleanly truncates all 18 <span className="font-mono font-semibold text-ink">kingsiq.*</span>{' '}
              tables, removes uploaded Excel workbooks and cache files from disk, and re-seeds the 10 empty IPL team shells so dropdowns work immediately. Your{' '}
              <span className="font-mono font-semibold text-ink">KINGSIQ-26</span> database, table schemas, and{' '}
              <span className="font-mono">public</span> schema are never dropped or modified.
            </p>
          </div>
          <Button
            variant="danger"
            size="md"
            onClick={handleOpenResetModal}
            className="shrink-0"
          >
            <Trash2 className="h-4 w-4" />
            Reset Whole System &amp; Clear All Data
          </Button>
        </div>
      </Surface>

      {/* Confirm Reset Modal */}
      <Modal
        open={resetModalOpen}
        onClose={() => !resetBusy && setResetModalOpen(false)}
        title="Confirm System Reset"
        subtitle="Truncates KINGSIQ data inside schema kingsiq and restores empty IPL team shells"
        maxWidthClass="max-w-lg"
      >
        <div className="space-y-4">
          <NoticeBanner tone="warning" title="This action clears persisted data permanently">
            Currently stored:{' '}
            <strong className="text-ink tabular-nums">
              {dbSummary ? dbSummary.user_data_rows : '—'} user data row(s)
            </strong>{' '}
            across {dbSummary ? dbSummary.table_count : 18} tables and{' '}
            <strong className="text-ink tabular-nums">
              {dbSummary ? dbSummary.connection.disk_files_count : '—'} staged file(s)
            </strong>{' '}
            on disk.
          </NoticeBanner>

          <div className="space-y-2.5 rounded-[8px] border border-border-subtle bg-elevated p-3.5 text-xs">
            <label className="flex cursor-pointer items-start gap-2.5">
              <input
                type="checkbox"
                checked={keepPbksSquad}
                onChange={(e) => setKeepPbksSquad(e.target.checked)}
                disabled={resetBusy}
                className="mt-0.5 h-4 w-4 accent-brand-crimson"
              />
              <div>
                <div className="font-semibold text-ink">
                  Keep {teamCode} squad players &amp; statistics
                </div>
                <div className="text-ink-muted">
                  Only clear opponents, matches, predictions, reports, AI history, and general BI workbooks.
                </div>
              </div>
            </label>

            <label className="flex cursor-pointer items-start gap-2.5 border-t border-border-subtle pt-2.5">
              <input
                type="checkbox"
                checked={clearFiles}
                onChange={(e) => setClearFiles(e.target.checked)}
                disabled={resetBusy}
                className="mt-0.5 h-4 w-4 accent-brand-crimson"
              />
              <div>
                <div className="font-semibold text-ink">
                  Also delete uploaded Excel files &amp; temporary cache on disk
                </div>
                <div className="text-ink-muted">
                  Prevents old uploaded workbooks (like <span className="font-mono">KINGSIQ_Players.xlsx</span>) from auto-syncing back on reload.
                </div>
              </div>
            </label>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="reset-confirm-input" className="block text-xs font-semibold text-ink">
              Type <span className="font-mono text-status-danger">RESET</span> to confirm
            </label>
            <input
              id="reset-confirm-input"
              type="text"
              value={resetConfirmInput}
              onChange={(e) => setResetConfirmInput(e.target.value)}
              placeholder="RESET"
              disabled={resetBusy}
              autoComplete="off"
              className="h-9 w-full rounded-[7px] border border-border-strong bg-elevated px-3 font-mono text-sm text-ink placeholder:text-ink-muted focus:border-status-danger focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button
              variant="secondary"
              onClick={() => setResetModalOpen(false)}
              disabled={resetBusy}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => void handleConfirmReset()}
              disabled={resetConfirmInput.trim() !== 'RESET' || resetBusy}
            >
              <RotateCcw className={`h-4 w-4 ${resetBusy ? 'animate-spin' : ''}`} />
              {resetBusy ? 'Resetting System...' : 'Confirm System Reset'}
            </Button>
          </div>
        </div>
      </Modal>

      <TemplateAiPromptModal
        open={promptModalOpen}
        onClose={() => setPromptModalOpen(false)}
        filename={downloadedFilename}
      />
    </div>
  );
};
