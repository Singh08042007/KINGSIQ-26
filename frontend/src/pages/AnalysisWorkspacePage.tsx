import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BarChart3,
  CheckCircle2,
  FlaskConical,
  Lightbulb,
  Search,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Upload,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceDot,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useApp } from '../context/AppContext';
import type {
  AutomatedInsight,
  ColumnProfile,
  CorrelationPair,
  TrendAnalysis,
  TrendMetric,
} from '../types/api';
import {
  Badge,
  Button,
  EmptyState,
  NoticeBanner,
  ProgressBar,
  Skeleton,
  Surface,
} from '../components/ui/Primitives';
import {
  correlationStrengthLabel,
  formatBytes,
  formatInteger,
  formatNumber,
  formatPValue,
  formatPercent,
  semanticTypeLabel,
  semanticTypeTone,
} from '../utils/format';
import { CorrelationMatrixSvg } from '../components/charts/CorrelationMatrixSvg';
import { MiniBoxPlot, MiniSparkHistogram } from '../components/charts/MiniVisuals';

type WorkspaceTab = 'overview' | 'quality' | 'advanced' | 'insights';
type AdvancedSubTab = 'correlations' | 'outliers' | 'distributions' | 'trends' | 'groups';

export const AnalysisWorkspacePage: React.FC = () => {
  const { sessionId } = useParams<{ sessionId?: string }>();
  const navigate = useNavigate();
  const { activeSession, activeSessionId, activeSessionLoading, activeSessionError, selectSession } =
    useApp();

  const [tab, setTab] = useState<WorkspaceTab>('overview');
  const [advTab, setAdvTab] = useState<AdvancedSubTab>('correlations');

  // Column stats table filter/sort
  const [colSearch, setColSearch] = useState('');
  const [sortCol, setSortCol] = useState<keyof ColumnProfile>('name');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  // Insights category filter
  const [insightFilter, setInsightFilter] = useState<string>('all');
  const [selectedTrendIdx, setSelectedTrendIdx] = useState(0);

  // Sync URL sessionId -> AppContext
  useEffect(() => {
    if (sessionId && sessionId !== activeSessionId) {
      void selectSession(sessionId);
    }
  }, [sessionId, activeSessionId, selectSession]);

  const payload = activeSession?.analysis_payload;

  const filteredSortedColumns = useMemo(() => {
    const cols = payload?.columns || [];
    const q = colSearch.trim().toLowerCase();
    const filtered = q
      ? cols.filter(
          (c) =>
            c.name.toLowerCase().includes(q) ||
            String(c.semantic_type).toLowerCase().includes(q),
        )
      : cols;

    const getColValue = (c: ColumnProfile, key: keyof ColumnProfile): unknown => {
      if (
        c.stats &&
        ['min', 'max', 'mean', 'median', 'std', 'variance', 'q1', 'q3', 'iqr', 'skewness', 'kurtosis', 'zeros', 'negatives'].includes(
          String(key),
        )
      ) {
        const nested = c.stats[key as keyof NonNullable<ColumnProfile['stats']>];
        if (nested !== undefined) return nested;
      }
      return c[key];
    };

    return [...filtered].sort((a, b) => {
      const av = getColValue(a, sortCol);
      const bv = getColValue(b, sortCol);
      if (av === null || av === undefined) return 1;
      if (bv === null || bv === undefined) return -1;
      let cmp = 0;
      if (typeof av === 'number' && typeof bv === 'number') {
        cmp = av - bv;
      } else {
        cmp = String(av).localeCompare(String(bv));
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [payload?.columns, colSearch, sortCol, sortDir]);

  const toggleSort = (key: keyof ColumnProfile) => {
    if (sortCol === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortCol(key);
      setSortDir('asc');
    }
  };

  const trendMetrics: TrendMetric[] = useMemo(() => {
    const tr = payload?.trends;
    if (!tr) return [];
    if (Array.isArray(tr)) return tr;
    const obj = tr as TrendAnalysis;
    return obj.metrics || obj.series || [];
  }, [payload?.trends]);

  const trendDatetimeCol = useMemo(() => {
    const tr = payload?.trends;
    if (!tr || Array.isArray(tr)) return trendMetrics[0]?.datetime_column || null;
    return tr.date_column || tr.datetime_column || trendMetrics[0]?.datetime_column || null;
  }, [payload?.trends, trendMetrics]);

  const trendParentGranularity = useMemo(() => {
    const tr = payload?.trends;
    if (!tr || Array.isArray(tr)) return null;
    return tr.granularity || null;
  }, [payload?.trends]);

  const insightsList: AutomatedInsight[] = payload?.insights || [];
  const insightCategories = useMemo(() => {
    const cats = Array.from(new Set(insightsList.map((i) => i.category)));
    return ['all', ...cats];
  }, [insightsList]);

  const filteredInsights = useMemo(() => {
    if (insightFilter === 'all') return insightsList;
    return insightsList.filter((i) => i.category === insightFilter);
  }, [insightsList, insightFilter]);

  if (activeSessionLoading) {
    return (
      <div className="flex flex-col gap-5">
        <Skeleton className="h-8 w-64" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
        <Skeleton className="h-80 w-full" />
      </div>
    );
  }

  if (activeSessionError) {
    return (
      <NoticeBanner tone="error" title="Could not load analysis session">
        {activeSessionError}
      </NoticeBanner>
    );
  }

  if (!activeSession || !payload) {
    return (
      <EmptyState
        icon={<FlaskConical className="h-5 w-5" />}
        title="No active analysis session"
        description="Import an Excel dataset or select a completed session from the top dataset switcher to inspect statistical profiles, correlations, anomalies, and insights."
        action={
          <Button variant="primary" onClick={() => navigate('/import')}>
            <Upload className="h-4 w-4" />
            Import Excel Dataset
          </Button>
        }
      />
    );
  }

  const ov = payload.overview;
  const quality = payload.quality;
  const corr = payload.correlations;
  const sigPairs: CorrelationPair[] = corr?.significant_pairs || [];
  const univariateOutliers = payload.outliers?.univariate || [];
  const multivariate = payload.outliers?.multivariate;
  const flaggedRows = multivariate?.flagged_rows || multivariate?.sample_rows || [];
  const distributions = payload.distributions || [];
  const groupComparisons = payload.group_comparisons || [];

  const fileName = activeSession.original_filename || activeSession.filename || 'Workbook';

  const SortIcon = ({ col }: { col: keyof ColumnProfile }) => {
    if (sortCol !== col) return <ArrowUpDown className="h-3 w-3 opacity-40" />;
    return sortDir === 'asc' ? (
      <ArrowUp className="h-3 w-3 text-[#60A5FA]" />
    ) : (
      <ArrowDown className="h-3 w-3 text-[#60A5FA]" />
    );
  };

  const activeTrend = trendMetrics[selectedTrendIdx] || trendMetrics[0];
  const trendSeries = (activeTrend?.series || activeTrend?.points || []).map((pt) => ({
    label: String(pt.period ?? pt.date ?? ''),
    value: pt.value ?? null,
    moving_avg: pt.moving_avg ?? pt.ma ?? null,
    is_spike: Boolean(pt.is_spike),
  }));

  return (
    <div className="flex flex-col gap-5">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate text-[22px] font-semibold tracking-tight text-ink">
              {fileName}
            </h2>
            <Badge tone="blue">{activeSession.sheet_name}</Badge>
          </div>
          <p className="mt-1 font-mono text-xs tabular-nums text-ink-secondary">
            {formatInteger(ov.row_count ?? ov.rows)} rows × {formatInteger(ov.column_count ?? ov.cols)} columns
            {ov.memory_bytes ? ` · ${formatBytes(ov.memory_bytes)}` : ''}
            {ov.memory_mb ? ` · ${formatNumber(ov.memory_mb, 2)} MB` : ''}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => navigate('/visualizations')}>
            <BarChart3 className="h-3.5 w-3.5" />
            Charts
          </Button>
          <Button variant="primary" size="sm" onClick={() => navigate('/ai-insights')}>
            <Sparkles className="h-3.5 w-3.5" />
            Ask AI
          </Button>
        </div>
      </div>

      {/* Primary Sub-tabs */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-border-subtle">
        {[
          { id: 'overview', label: 'Overview & Stats', icon: Activity },
          { id: 'quality', label: 'Data Quality', icon: ShieldCheck },
          { id: 'advanced', label: 'Advanced Analysis', icon: TrendingUp },
          {
            id: 'insights',
            label: `Automated Insights (${insightsList.length})`,
            icon: Lightbulb,
          },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as WorkspaceTab)}
              className={`flex shrink-0 items-center gap-2 border-b-2 px-4 py-2.5 text-[13px] font-medium transition-control ${
                active
                  ? 'border-[#3B82F6] text-ink'
                  : 'border-transparent text-ink-secondary hover:text-ink'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: Overview & Stats */}
      {tab === 'overview' && (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
            <Surface padded>
              <div className="text-xs text-ink-secondary">Rows</div>
              <div className="mt-1.5 font-mono text-[22px] font-semibold tabular-nums text-ink">
                {formatInteger(ov.row_count ?? ov.rows)}
              </div>
            </Surface>
            <Surface padded>
              <div className="text-xs text-ink-secondary">Columns</div>
              <div className="mt-1.5 font-mono text-[22px] font-semibold tabular-nums text-ink">
                {formatInteger(ov.column_count ?? ov.cols)}
              </div>
            </Surface>
            <Surface padded>
              <div className="text-xs text-ink-secondary">Missing Cells</div>
              <div
                className={`mt-1.5 font-mono text-[22px] font-semibold tabular-nums ${
                  (ov.missing_pct ?? 0) > 10 ? 'text-[#FBBF24]' : 'text-ink'
                }`}
              >
                {formatPercent(ov.missing_pct ?? quality.missing_pct ?? 0)}
              </div>
            </Surface>
            <Surface padded>
              <div className="text-xs text-ink-secondary">Duplicate Rows</div>
              <div className="mt-1.5 font-mono text-[22px] font-semibold tabular-nums text-ink">
                {formatInteger(ov.duplicate_rows ?? quality.duplicate_rows ?? 0)}
              </div>
            </Surface>
            <Surface padded>
              <div className="text-xs text-ink-secondary">Quality Score</div>
              <div
                className={`mt-1.5 font-mono text-[22px] font-semibold tabular-nums ${
                  quality.score >= 80
                    ? 'text-[#34D399]'
                    : quality.score >= 60
                      ? 'text-[#FBBF24]'
                      : 'text-[#F87171]'
                }`}
              >
                {formatNumber(quality.score, 1)}
              </div>
            </Surface>
          </div>

          <Surface className="overflow-hidden">
            <div className="flex flex-col justify-between gap-3 border-b border-border-subtle px-4 py-3 sm:flex-row sm:items-center">
              <h3 className="text-[14px] font-semibold text-ink">
                Column Statistical Summary ({filteredSortedColumns.length})
              </h3>
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-ink-muted" />
                <input
                  type="text"
                  value={colSearch}
                  onChange={(e) => setColSearch(e.target.value)}
                  placeholder="Filter columns or type..."
                  className="h-8 w-full rounded-[6px] pl-8 pr-3 text-xs"
                />
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1040px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-border-subtle bg-elevated text-ink-secondary">
                    {[
                      { k: 'name', label: 'Column', align: 'left' },
                      { k: 'semantic_type', label: 'Type', align: 'left' },
                      { k: 'missing_pct', label: 'Missing %', align: 'right' },
                      { k: 'unique_count', label: 'Unique', align: 'right' },
                      { k: 'min', label: 'Min', align: 'right' },
                      { k: 'mean', label: 'Mean', align: 'right' },
                      { k: 'median', label: 'Median', align: 'right' },
                      { k: 'std', label: 'Std Dev', align: 'right' },
                      { k: 'q1', label: 'Q1', align: 'right' },
                      { k: 'q3', label: 'Q3', align: 'right' },
                      { k: 'max', label: 'Max', align: 'right' },
                      { k: 'skewness', label: 'Skew', align: 'right' },
                    ].map((h) => (
                      <th
                        key={h.k}
                        className={`px-3 py-2.5 font-medium ${h.align === 'right' ? 'text-right' : ''}`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleSort(h.k as keyof ColumnProfile)}
                          className={`inline-flex items-center gap-1 hover:text-ink ${
                            h.align === 'right' ? 'flex-row-reverse' : ''
                          }`}
                        >
                          {h.label}
                          <SortIcon col={h.k as keyof ColumnProfile} />
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {filteredSortedColumns.map((c) => {
                    const s = c.stats;
                    const vMin = s?.min ?? c.min;
                    const vMean = s?.mean ?? c.mean;
                    const vMedian = s?.median ?? c.median;
                    const vStd = s?.std ?? c.std;
                    const vQ1 = s?.q1 ?? c.q1;
                    const vQ3 = s?.q3 ?? c.q3;
                    const vMax = s?.max ?? c.max;
                    const vSkew = s?.skewness ?? c.skewness;
                    return (
                    <tr key={c.name} className="hover:bg-subtle">
                      <td className="max-w-[200px] truncate px-3 py-2.5 font-medium text-ink" title={c.name}>
                        {c.name}
                      </td>
                      <td className="px-3 py-2.5">
                        <Badge tone={semanticTypeTone(c.semantic_type)}>
                          {semanticTypeLabel(c.semantic_type)}
                        </Badge>
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right font-mono tabular-nums ${
                          c.missing_pct > 25
                            ? 'text-[#F87171]'
                            : c.missing_pct > 5
                              ? 'text-[#FBBF24]'
                              : 'text-ink-secondary'
                        }`}
                      >
                        {formatPercent(c.missing_pct)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-ink-secondary">
                        {formatInteger(c.unique_count)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-ink-secondary">
                        {formatNumber(vMin)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-ink">
                        {formatNumber(vMean)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-ink-secondary">
                        {formatNumber(vMedian)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-ink-secondary">
                        {formatNumber(vStd)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-ink-secondary">
                        {formatNumber(vQ1)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-ink-secondary">
                        {formatNumber(vQ3)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-ink-secondary">
                        {formatNumber(vMax)}
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right font-mono tabular-nums ${
                          vSkew !== null && vSkew !== undefined && Math.abs(vSkew) > 1
                            ? 'text-[#FBBF24]'
                            : 'text-ink-secondary'
                        }`}
                      >
                        {formatNumber(vSkew)}
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Surface>
        </div>
      )}

      {/* TAB 2: Data Quality */}
      {tab === 'quality' && (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <Surface padded className="flex flex-col justify-between gap-4">
              <div>
                <div className="text-xs font-medium text-ink-secondary">Overall Quality Score</div>
                <div className="mt-2 flex items-baseline gap-2">
                  <span
                    className={`font-mono text-[38px] font-semibold leading-none tabular-nums ${
                      quality.score >= 80
                        ? 'text-[#34D399]'
                        : quality.score >= 60
                          ? 'text-[#FBBF24]'
                          : 'text-[#F87171]'
                    }`}
                  >
                    {formatNumber(quality.score, 1)}
                  </span>
                  <span className="font-mono text-sm text-ink-muted">/ 100</span>
                </div>
              </div>
              <ProgressBar value={quality.score} tone="auto" heightClass="h-2.5" />
            </Surface>

            <Surface padded className="lg:col-span-2 grid grid-cols-2 gap-4 sm:grid-cols-4">
              <div>
                <div className="text-xs text-ink-secondary">Missing Cells</div>
                <div className="mt-1.5 font-mono text-[20px] font-semibold tabular-nums text-ink">
                  {formatInteger(quality.missing_cells ?? ov.missing_cells ?? 0)}
                </div>
                <div className="mt-0.5 font-mono text-xs text-ink-muted">
                  {formatPercent(quality.missing_pct ?? ov.missing_pct ?? 0)}
                </div>
              </div>
              <div>
                <div className="text-xs text-ink-secondary">Duplicate Rows</div>
                <div className="mt-1.5 font-mono text-[20px] font-semibold tabular-nums text-ink">
                  {formatInteger(quality.duplicate_rows ?? ov.duplicate_rows ?? 0)}
                </div>
              </div>
              <div>
                <div className="text-xs text-ink-secondary">Empty Rows</div>
                <div className="mt-1.5 font-mono text-[20px] font-semibold tabular-nums text-ink">
                  {formatInteger(quality.empty_rows ?? ov.empty_rows ?? 0)}
                </div>
              </div>
              <div>
                <div className="text-xs text-ink-secondary">Flagged Issues</div>
                <div className="mt-1.5 font-mono text-[20px] font-semibold tabular-nums text-ink">
                  {formatInteger(quality.issues?.length ?? 0)}
                </div>
              </div>
            </Surface>
          </div>

          {/* Column alerts */}
          {((quality.high_missing_columns?.length ?? 0) > 0 ||
            (quality.constant_columns?.length ?? 0) > 0 ||
            (quality.mixed_type_columns?.length ?? 0) > 0) && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {quality.high_missing_columns && quality.high_missing_columns.length > 0 && (
                <Surface padded>
                  <div className="mb-2 text-xs font-semibold text-[#F87171]">
                    High-Missing Columns ({quality.high_missing_columns.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {quality.high_missing_columns.map((c) => (
                      <Badge key={c} tone="rose">{c}</Badge>
                    ))}
                  </div>
                </Surface>
              )}
              {quality.constant_columns && quality.constant_columns.length > 0 && (
                <Surface padded>
                  <div className="mb-2 text-xs font-semibold text-[#FBBF24]">
                    Constant Columns ({quality.constant_columns.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {quality.constant_columns.map((c) => (
                      <Badge key={c} tone="amber">{c}</Badge>
                    ))}
                  </div>
                </Surface>
              )}
              {quality.mixed_type_columns && quality.mixed_type_columns.length > 0 && (
                <Surface padded>
                  <div className="mb-2 text-xs font-semibold text-[#FBBF24]">
                    Mixed-Type Columns ({quality.mixed_type_columns.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {quality.mixed_type_columns.map((c) => (
                      <Badge key={c} tone="amber">{c}</Badge>
                    ))}
                  </div>
                </Surface>
              )}
            </div>
          )}

          {/* Issue list */}
          <Surface className="overflow-hidden">
            <div className="border-b border-border-subtle px-4 py-3">
              <h3 className="text-[14px] font-semibold text-ink">Quality Issues</h3>
            </div>
            {(!quality.issues || quality.issues.length === 0) ? (
              <div className="flex items-center gap-2.5 p-6 text-sm text-[#34D399]">
                <CheckCircle2 className="h-4 w-4" />
                No data quality issues detected in this worksheet.
              </div>
            ) : (
              <ul className="divide-y divide-border-subtle">
                {quality.issues.map((issue, idx) => {
                  const sev = String(issue.severity || 'info').toLowerCase();
                  const tone =
                    sev === 'high' || sev === 'critical'
                      ? 'rose'
                      : sev === 'medium' || sev === 'warning'
                        ? 'amber'
                        : 'slate';
                  return (
                    <li key={issue.id || idx} className="flex items-start justify-between gap-4 px-4 py-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone={tone}>{issue.severity}</Badge>
                          {issue.column && (
                            <span className="font-mono text-xs text-[#60A5FA]">{issue.column}</span>
                          )}
                          <span className="text-[13px] font-medium text-ink">
                            {issue.title || issue.message || issue.category || 'Quality issue'}
                          </span>
                        </div>
                        {(issue.description || (issue.title && issue.message)) && (
                          <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                            {issue.description || issue.message}
                          </p>
                        )}
                      </div>
                      {issue.pct !== undefined && (
                        <span className="shrink-0 font-mono text-xs tabular-nums text-ink-secondary">
                          {formatPercent(issue.pct)}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Surface>
        </div>
      )}

      {/* TAB 3: Advanced Analysis */}
      {tab === 'advanced' && (
        <div className="flex flex-col gap-5">
          {/* Secondary pill switcher */}
          <div className="flex flex-wrap gap-2">
            {[
              { id: 'correlations', label: 'Correlations' },
              { id: 'outliers', label: 'Outliers & Anomalies' },
              { id: 'distributions', label: 'Distributions' },
              { id: 'trends', label: 'Time-Series Trends' },
              { id: 'groups', label: 'Group Comparisons' },
            ].map((sub) => (
              <button
                key={sub.id}
                type="button"
                onClick={() => setAdvTab(sub.id as AdvancedSubTab)}
                className={`rounded-[6px] border px-3 py-1.5 text-xs font-medium transition-control ${
                  advTab === sub.id
                    ? 'border-[#3B82F6] bg-[rgba(59,130,246,0.14)] text-ink'
                    : 'border-border-subtle bg-surface text-ink-secondary hover:border-border-strong hover:text-ink'
                }`}
              >
                {sub.label}
              </button>
            ))}
          </div>

          {advTab === 'correlations' && (
            <div className="flex flex-col gap-5">
              <Surface className="overflow-hidden">
                <div className="border-b border-border-subtle px-4 py-3">
                  <h3 className="text-[14px] font-semibold text-ink">
                    Significant Correlations ({sigPairs.length})
                  </h3>
                  <p className="mt-0.5 text-xs text-ink-secondary">
                    Pairs meeting statistical significance criteria (n ≥ 10, p &lt; 0.05, |r| ≥ 0.40).
                  </p>
                </div>
                {sigPairs.length === 0 ? (
                  <div className="p-6 text-sm text-ink-muted">
                    No statistically significant correlation pairs met the threshold.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-border-subtle bg-elevated text-ink-secondary">
                          <th className="px-4 py-2.5 font-medium">Variable A</th>
                          <th className="px-4 py-2.5 font-medium">Variable B</th>
                          <th className="px-4 py-2.5 text-right font-medium">Pearson r</th>
                          <th className="px-4 py-2.5 text-right font-medium">Spearman r</th>
                          <th className="px-4 py-2.5 text-right font-medium">p-value</th>
                          <th className="px-4 py-2.5 text-right font-medium">n</th>
                          <th className="px-4 py-2.5 font-medium">Strength</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border-subtle">
                        {sigPairs.map((pair, idx) => {
                          const a = pair.col_a || pair.column_a || pair.x || '—';
                          const b = pair.col_b || pair.column_b || pair.y || '—';
                          const pr = pair.pearson_r ?? pair.r ?? null;
                          const sr = pair.spearman_r ?? null;
                          const pv = pair.pearson_p ?? pair.p_value ?? null;
                          const nVal = pair.n ?? pair.sample_size ?? null;
                          const strength = pair.strength || correlationStrengthLabel(pr);
                          return (
                            <tr key={idx} className="hover:bg-subtle">
                              <td className="px-4 py-2.5 font-medium text-ink">{a}</td>
                              <td className="px-4 py-2.5 font-medium text-ink">{b}</td>
                              <td
                                className={`px-4 py-2.5 text-right font-mono tabular-nums font-semibold ${
                                  pr !== null && pr > 0
                                    ? 'text-[#60A5FA]'
                                    : pr !== null && pr < 0
                                      ? 'text-[#F87171]'
                                      : 'text-ink-secondary'
                                }`}
                              >
                                {pr !== null ? pr.toFixed(4) : '—'}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono tabular-nums text-ink-secondary">
                                {sr !== null ? sr.toFixed(4) : '—'}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono tabular-nums text-ink-secondary">
                                {formatPValue(pv)}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono tabular-nums text-ink-secondary">
                                {formatInteger(nVal)}
                              </td>
                              <td className="px-4 py-2.5">
                                <Badge tone={pr !== null && Math.abs(pr) >= 0.7 ? 'blue' : 'slate'}>
                                  {strength}
                                </Badge>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </Surface>

              <Surface padded>
                <h3 className="mb-3 text-[14px] font-semibold text-ink">Correlation Matrix</h3>
                <CorrelationMatrixSvg data={corr} />
              </Surface>
            </div>
          )}

          {advTab === 'outliers' && (
            <div className="flex flex-col gap-5">
              <Surface className="overflow-hidden">
                <div className="border-b border-border-subtle px-4 py-3">
                  <h3 className="text-[14px] font-semibold text-ink">
                    Univariate Outliers (IQR &amp; Modified Z-score / MAD)
                  </h3>
                </div>
                {univariateOutliers.length === 0 ? (
                  <div className="p-6 text-sm text-ink-muted">No numeric columns analyzed for outliers.</div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-border-subtle bg-elevated text-ink-secondary">
                          <th className="px-4 py-2.5 font-medium">Column</th>
                          <th className="px-4 py-2.5 text-right font-medium">IQR Outliers</th>
                          <th className="px-4 py-2.5 text-right font-medium">IQR %</th>
                          <th className="px-4 py-2.5 text-right font-medium">MAD Outliers</th>
                          <th className="px-4 py-2.5 text-right font-medium">Lower Bound</th>
                          <th className="px-4 py-2.5 text-right font-medium">Upper Bound</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border-subtle">
                        {univariateOutliers.map((row) => {
                          const iqrCount = row.iqr_count ?? row.iqr_outlier_count ?? 0;
                          const madCount = row.mad_count ?? row.mad_outlier_count ?? 0;
                          return (
                            <tr key={row.column} className="hover:bg-subtle">
                              <td className="px-4 py-2.5 font-medium text-ink">{row.column}</td>
                              <td
                                className={`px-4 py-2.5 text-right font-mono tabular-nums font-semibold ${
                                  iqrCount > 0 ? 'text-[#F87171]' : 'text-[#34D399]'
                                }`}
                              >
                                {formatInteger(iqrCount)}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono tabular-nums text-ink-secondary">
                                {formatPercent(row.iqr_pct ?? 0)}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono tabular-nums text-ink-secondary">
                                {formatInteger(madCount)}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono tabular-nums text-ink-secondary">
                                {formatNumber(row.lower_fence ?? row.lower_bound)}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono tabular-nums text-ink-secondary">
                                {formatNumber(row.upper_fence ?? row.upper_bound)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </Surface>

              <Surface className="overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-4 py-3">
                  <div>
                    <h3 className="text-[14px] font-semibold text-ink">
                      Multivariate Anomaly Detection (Isolation Forest)
                    </h3>
                    {multivariate?.columns_used && multivariate.columns_used.length > 0 && (
                      <p className="mt-0.5 text-xs text-ink-secondary">
                        Features: {multivariate.columns_used.join(', ')}
                      </p>
                    )}
                  </div>
                  {(multivariate?.count ?? multivariate?.outlier_count ?? 0) > 0 && (
                    <Badge tone="rose">
                      <AlertTriangle className="h-3 w-3" />
                      {formatInteger(multivariate?.count ?? multivariate?.outlier_count ?? 0)} flagged
                    </Badge>
                  )}
                </div>
                {flaggedRows.length === 0 ? (
                  <div className="p-6 text-sm text-ink-muted">
                    {multivariate?.reason ||
                      'No multivariate anomalies flagged (requires ≥ 2 numeric columns and ≥ 30 rows).'}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[600px] border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-border-subtle bg-elevated text-ink-secondary">
                          <th className="px-4 py-2.5 font-medium">Row Index</th>
                          <th className="px-4 py-2.5 text-right font-medium">Anomaly Score</th>
                          <th className="px-4 py-2.5 font-medium">Feature Snapshot</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border-subtle">
                        {flaggedRows.slice(0, 25).map((r, i) => {
                          const rIdx = r.row_index ?? r.index ?? i;
                          const sc = r.anomaly_score ?? r.score ?? null;
                          const vals = r.values || r;
                          const summary = Object.entries(vals)
                            .filter(([k]) => !['row_index', 'index', 'anomaly_score', 'score', 'values'].includes(k))
                            .slice(0, 6)
                            .map(([k, v]) => `${k}: ${formatNumber(v as number | string)}`)
                            .join(' · ');
                          return (
                            <tr key={i} className="hover:bg-subtle">
                              <td className="px-4 py-2 font-mono tabular-nums text-ink">#{rIdx}</td>
                              <td className="px-4 py-2 text-right font-mono tabular-nums text-[#F87171]">
                                {sc !== null ? Number(sc).toFixed(4) : '—'}
                              </td>
                              <td className="max-w-[500px] truncate px-4 py-2 font-mono text-[11px] text-ink-secondary">
                                {summary || '—'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </Surface>
            </div>
          )}

          {advTab === 'distributions' && (
            distributions.length === 0 ? (
              <Surface padded>
                <div className="text-sm text-ink-muted">No numeric distributions available for this dataset.</div>
              </Surface>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {distributions.map((dist) => {
                  const normObj =
                    dist.normality_test && typeof dist.normality_test === 'object'
                      ? dist.normality_test
                      : null;
                  const testName =
                    dist.test_name ||
                    normObj?.name ||
                    (typeof dist.normality_test === 'string' ? dist.normality_test : null) ||
                    'Normality test';
                  const pVal =
                    normObj?.p_value ?? dist.p_value ?? dist.normality_p_value ?? null;
                  const isNormal =
                    normObj?.is_normal !== undefined ? normObj.is_normal : dist.is_normal;
                  const skewLabel = dist.skew_label || dist.skewness_label || '—';
                  const hist = dist.histogram || dist.bins || [];
                  const box = dist.boxplot || dist.box_stats;
                  return (
                    <Surface key={dist.column} padded className="flex flex-col gap-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h4 className="truncate text-[14px] font-semibold text-ink">
                            {dist.column}
                          </h4>
                          <div className="mt-0.5 text-[11px] text-ink-secondary">
                            {testName} · Skew:{' '}
                            <span className="font-mono">{formatNumber(dist.skewness)}</span> ({skewLabel})
                          </div>
                        </div>
                        <Badge tone={isNormal ? 'emerald' : 'amber'}>
                          {isNormal === true
                            ? 'Normal'
                            : isNormal === false
                              ? 'Non-normal'
                              : 'Unknown'}
                        </Badge>
                      </div>

                      <MiniSparkHistogram bins={hist} />
                      <MiniBoxPlot stats={box} />

                      <div className="flex items-center justify-between border-t border-border-subtle pt-2 font-mono text-[11px] tabular-nums text-ink-secondary">
                        <span>p = {formatPValue(pVal)}</span>
                        <span>kurt = {formatNumber(dist.kurtosis)}</span>
                      </div>
                    </Surface>
                  );
                })}
              </div>
            )
          )}

          {advTab === 'trends' && (
            trendMetrics.length === 0 ? (
              <NoticeBanner tone="info" title="No time-series column detected">
                Time-series trend analysis requires a valid datetime column with sufficient ordered
                observations. All other statistical tabs remain available.
              </NoticeBanner>
            ) : (
              <div className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-ink-secondary">
                    Datetime axis:{' '}
                    <span className="font-mono font-medium text-ink">{trendDatetimeCol}</span>
                    {(activeTrend?.granularity || trendParentGranularity) && (
                      <>
                        {' '}· Granularity:{' '}
                        <span className="font-mono text-[#60A5FA]">
                          {activeTrend?.granularity || trendParentGranularity}
                        </span>
                      </>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {trendMetrics.map((m, idx) => {
                      const name = m.column || m.metric_column || m.metric || `Metric ${idx + 1}`;
                      return (
                        <button
                          key={name}
                          type="button"
                          onClick={() => setSelectedTrendIdx(idx)}
                          className={`rounded-[5px] border px-2.5 py-1 text-xs font-medium ${
                            idx === selectedTrendIdx
                              ? 'border-[#3B82F6] bg-[rgba(59,130,246,0.14)] text-ink'
                              : 'border-border-subtle bg-surface text-ink-secondary hover:text-ink'
                          }`}
                        >
                          {name}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {activeTrend && (
                  <>
                    <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                      <Surface padded>
                        <div className="text-xs text-ink-secondary">OLS Slope</div>
                        <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-ink">
                          {formatNumber(activeTrend.slope, 4)}
                        </div>
                      </Surface>
                      <Surface padded>
                        <div className="text-xs text-ink-secondary">R² Fit</div>
                        <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-ink">
                          {formatNumber(activeTrend.r_squared ?? activeTrend.r2, 4)}
                        </div>
                      </Surface>
                      <Surface padded>
                        <div className="text-xs text-ink-secondary">p-value</div>
                        <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#60A5FA]">
                          {formatPValue(activeTrend.p_value)}
                        </div>
                      </Surface>
                      <Surface padded>
                        <div className="text-xs text-ink-secondary">Total Growth</div>
                        {(() => {
                          const growth = activeTrend.total_change_pct ?? activeTrend.growth_pct;
                          return (
                            <div
                              className={`mt-1 font-mono text-lg font-semibold tabular-nums ${
                                (growth ?? 0) >= 0 ? 'text-[#34D399]' : 'text-[#F87171]'
                              }`}
                            >
                              {growth !== null && growth !== undefined
                                ? `${growth >= 0 ? '+' : ''}${formatPercent(growth)}`
                                : '—'}
                            </div>
                          );
                        })()}
                      </Surface>
                    </div>

                    <Surface padded>
                      <div className="mb-3 flex items-center justify-between">
                        <h4 className="text-[14px] font-semibold text-ink">
                          {activeTrend.column || activeTrend.metric_column || activeTrend.metric} over {trendDatetimeCol}
                        </h4>
                        <span className="text-xs text-ink-secondary">
                          Red dots mark detected spikes (|z| &gt; 2)
                        </span>
                      </div>
                      <ResponsiveContainer width="100%" height={340}>
                        <LineChart data={trendSeries} margin={{ top: 12, right: 20, left: 10, bottom: 20 }}>
                          <CartesianGrid vertical={false} stroke="var(--chart-grid)" strokeDasharray="3 3" />
                          <XAxis
                            dataKey="label"
                            tick={{ fill: 'var(--chart-tick)', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
                          />
                          <YAxis
                            tick={{ fill: 'var(--chart-tick)', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
                            tickFormatter={(v) => formatNumber(v, 1)}
                            width={62}
                          />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: 'var(--chart-tooltip-bg)',
                              border: '1px solid var(--border-strong)',
                              borderRadius: 6,
                              fontSize: 12,
                              color: 'var(--text-primary)',
                            }}
                          />
                          <Line
                            type="monotone"
                            dataKey="value"
                            name="Value"
                            stroke="#3B82F6"
                            strokeWidth={2}
                            dot={{ r: 2.5 }}
                          />
                          {trendSeries.some((p) => p.moving_avg !== null) && (
                            <Line
                              type="monotone"
                              dataKey="moving_avg"
                              name="Moving Avg"
                              stroke="#10B981"
                              strokeWidth={1.6}
                              strokeDasharray="4 4"
                              dot={false}
                            />
                          )}
                          {trendSeries
                            .filter((p) => p.is_spike && p.value !== null)
                            .map((p, i) => (
                              <ReferenceDot
                                key={i}
                                x={p.label}
                                y={p.value as number}
                                r={5}
                                fill="#EF4444"
                                stroke="var(--bg-canvas)"
                                strokeWidth={1.5}
                              />
                            ))}
                        </LineChart>
                      </ResponsiveContainer>
                    </Surface>
                  </>
                )}
              </div>
            )
          )}

          {advTab === 'groups' && (
            groupComparisons.length === 0 ? (
              <Surface padded>
                <div className="text-sm text-ink-muted">
                  No categorical group comparisons available for this dataset.
                </div>
              </Surface>
            ) : (
              <div className="flex flex-col gap-4">
                <Surface className="overflow-hidden">
                  <div className="border-b border-border-subtle px-4 py-3">
                    <h3 className="text-[14px] font-semibold text-ink">
                      ANOVA / Kruskal-Wallis Group Comparisons ({groupComparisons.length})
                    </h3>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[700px] border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-border-subtle bg-elevated text-ink-secondary">
                          <th className="px-4 py-2.5 font-medium">Category</th>
                          <th className="px-4 py-2.5 font-medium">Metric</th>
                          <th className="px-4 py-2.5 font-medium">Test</th>
                          <th className="px-4 py-2.5 text-right font-medium">Statistic</th>
                          <th className="px-4 py-2.5 text-right font-medium">p-value</th>
                          <th className="px-4 py-2.5 font-medium">Significant</th>
                          <th className="px-4 py-2.5 font-medium">Top Group</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border-subtle">
                        {groupComparisons.map((gc, idx) => (
                          <tr key={idx} className="hover:bg-subtle">
                            <td className="px-4 py-2.5 font-medium text-ink">
                              {gc.category_column || gc.group_column}
                            </td>
                            <td className="px-4 py-2.5 text-ink-secondary">
                              {gc.metric_column || gc.metric}
                            </td>
                            <td className="px-4 py-2.5 text-ink-secondary">
                              {gc.test_used || gc.test_name || gc.test || '—'}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono tabular-nums text-ink-secondary">
                              {formatNumber(gc.statistic, 3)}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono tabular-nums text-ink-secondary">
                              {formatPValue(gc.p_value)}
                            </td>
                            <td className="px-4 py-2.5">
                              <Badge tone={gc.is_significant ? 'emerald' : 'slate'}>
                                {gc.is_significant ? 'Significant' : 'Not sig.'}
                              </Badge>
                            </td>
                            <td className="px-4 py-2.5 text-[#60A5FA]">
                              {gc.top_group ||
                                gc.groups?.[0]?.group ||
                                gc.groups?.[0]?.category ||
                                '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Surface>
              </div>
            )
          )}
        </div>
      )}

      {/* TAB 4: Automated Insights */}
      {tab === 'insights' && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-2">
            {insightCategories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setInsightFilter(cat)}
                className={`rounded-[6px] border px-3 py-1.5 text-xs font-medium capitalize transition-control ${
                  insightFilter === cat
                    ? 'border-[#3B82F6] bg-[rgba(59,130,246,0.14)] text-ink'
                    : 'border-border-subtle bg-surface text-ink-secondary hover:border-border-strong hover:text-ink'
                }`}
              >
                {cat === 'all' ? `All (${insightsList.length})` : cat}
              </button>
            ))}
          </div>

          {filteredInsights.length === 0 ? (
            <Surface padded>
              <div className="text-sm text-ink-muted">No automated insights in this category.</div>
            </Surface>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {filteredInsights.map((insight) => {
                const ev = insight.evidence;
                const sev = String(insight.severity || 'info').toLowerCase();
                const sevTone =
                  sev === 'high'
                    ? 'rose'
                    : sev === 'medium' || sev === 'warning'
                      ? 'amber'
                      : sev === 'positive'
                        ? 'emerald'
                        : 'blue';

                return (
                  <Surface key={insight.id} padded className="flex flex-col justify-between gap-3">
                    <div>
                      <div className="mb-2 flex flex-wrap items-center gap-2">
                        <Badge tone="slate" className="capitalize">
                          {insight.category}
                        </Badge>
                        <Badge tone={sevTone} className="capitalize">
                          {insight.severity}
                        </Badge>
                      </div>
                      <h4 className="text-[14px] font-semibold text-ink">{insight.title}</h4>
                      <p className="mt-1.5 text-[13px] leading-relaxed text-ink-secondary">
                        {insight.description}
                      </p>
                    </div>
                    {ev && (
                      <div className="flex flex-wrap gap-3 border-t border-border-subtle pt-2.5 font-mono text-[11px] tabular-nums text-ink-secondary">
                        {ev.metric && (
                          <span>
                            metric: <span className="text-ink">{ev.metric}</span>
                          </span>
                        )}
                        {ev.value !== undefined && ev.value !== null && (
                          <span>
                            val: <span className="text-[#60A5FA]">{formatNumber(ev.value, 4)}</span>
                          </span>
                        )}
                        {ev.p_value !== undefined && ev.p_value !== null && (
                          <span>
                            p: <span className="text-ink">{formatPValue(ev.p_value)}</span>
                          </span>
                        )}
                        {(ev.sample_size ?? ev.n) !== undefined && (ev.sample_size ?? ev.n) !== null && (
                          <span>
                            n: <span className="text-ink">{formatInteger(ev.sample_size ?? ev.n)}</span>
                          </span>
                        )}
                      </div>
                    )}
                  </Surface>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
