import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Download,
  Filter,
  Image as ImageIcon,
  Loader2,
  Lock,
  Play,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { useApp } from '../context/AppContext';
import { useCricket } from '../context/CricketContext';
import { AiLockedCard } from '../components/ui/AiLockedCard';
import type {
  AggregationType,
  AiExplainChartResponse,
  ChartFilter,
  ChartQueryRequest,
  ChartQueryResponse,
  ChartType,
  FilterOperator,
  RecommendedChart,
} from '../types/api';
import {
  Badge,
  Button,
  EmptyState,
  NoticeBanner,
  Skeleton,
  Surface,
} from '../components/ui/Primitives';
import { ChartRenderer } from '../components/charts/ChartRenderer';
import {
  downloadContainerPng,
  downloadContainerSvg,
  isNumericType,
} from '../utils/format';

const CHART_TYPES: Array<{ value: ChartType; label: string }> = [
  { value: 'bar', label: 'Bar' },
  { value: 'horizontal_bar', label: 'Horizontal Bar' },
  { value: 'line', label: 'Line' },
  { value: 'area', label: 'Area' },
  { value: 'pie', label: 'Pie' },
  { value: 'donut', label: 'Donut' },
  { value: 'scatter', label: 'Scatter' },
  { value: 'histogram', label: 'Histogram' },
  { value: 'box', label: 'Box Plot' },
  { value: 'heatmap', label: 'Heatmap' },
  { value: 'correlation_matrix', label: 'Correlation Matrix' },
];

const AGGREGATIONS: AggregationType[] = ['sum', 'mean', 'median', 'count', 'min', 'max'];
const OPERATORS: Array<{ value: FilterOperator; label: string }> = [
  { value: 'eq', label: '=' },
  { value: 'neq', label: '≠' },
  { value: 'gt', label: '>' },
  { value: 'gte', label: '≥' },
  { value: 'lt', label: '<' },
  { value: 'lte', label: '≤' },
  { value: 'contains', label: 'contains' },
  { value: 'in', label: 'in (comma-sep)' },
];

export const VisualizationStudioPage: React.FC = () => {
  const navigate = useNavigate();
  const { activeSession, activeSessionId, pushToast } = useApp();
  const { isAiEnabled } = useCricket();
  const chartContainerRef = useRef<HTMLDivElement | null>(null);

  const payload = activeSession?.analysis_payload;
  const columns = useMemo(() => payload?.columns || [], [payload?.columns]);
  const numericCols = useMemo(
    () => columns.filter((c) => isNumericType(c.semantic_type)).map((c) => c.name),
    [columns],
  );
  const recommendedCharts = useMemo(
    () => payload?.recommended_charts || [],
    [payload?.recommended_charts],
  );

  // Builder state
  const [chartType, setChartType] = useState<ChartType>('bar');
  const [xCol, setXCol] = useState<string>('');
  const [yCol, setYCol] = useState<string>('');
  const [groupCol, setGroupCol] = useState<string>('');
  const [aggregation, setAggregation] = useState<AggregationType>('mean');
  const [sortBy, setSortBy] = useState<'x' | 'y' | ''>('y');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [topN, setTopN] = useState<string>('15');
  const [bins, setBins] = useState<string>('20');
  const [filters, setFilters] = useState<ChartFilter[]>([]);

  const [queryLoading, setQueryLoading] = useState(false);
  const [queryError, setQueryError] = useState<string | null>(null);
  const [chartResult, setChartResult] = useState<ChartQueryResponse | null>(null);

  // AI Explain Drawer
  const [explainOpen, setExplainOpen] = useState(false);
  const [explainLoading, setExplainLoading] = useState(false);
  const [explainResult, setExplainResult] = useState<AiExplainChartResponse | null>(null);
  const [explainError, setExplainError] = useState<string | null>(null);

  const runQuery = useCallback(
    async (override?: Partial<ChartQueryRequest>) => {
      if (!activeSessionId) return;
      setQueryLoading(true);
      setQueryError(null);
      setExplainResult(null);

      const cleanFilters = (override?.filters ?? filters)
        .filter((f) => f.column && String(f.value).trim() !== '')
        .map((f) => {
          if (f.operator === 'in') {
            return {
              ...f,
              value: String(f.value)
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean),
            };
          }
          if (['gt', 'gte', 'lt', 'lte'].includes(f.operator)) {
            const num = Number(f.value);
            return { ...f, value: Number.isFinite(num) ? num : f.value };
          }
          return f;
        });

      const req: ChartQueryRequest = {
        chart_type: override?.chart_type ?? chartType,
        x_col: override?.x_col !== undefined ? override.x_col : xCol || null,
        y_col: override?.y_col !== undefined ? override.y_col : yCol || null,
        group_col: override?.group_col !== undefined ? override.group_col : groupCol || null,
        aggregation: override?.aggregation !== undefined ? override.aggregation : aggregation,
        filters: cleanFilters,
        sort_by: override?.sort_by !== undefined ? override.sort_by : sortBy || null,
        sort_dir: override?.sort_dir !== undefined ? override.sort_dir : sortDir,
        top_n:
          override?.top_n !== undefined
            ? override.top_n
            : topN.trim()
              ? Math.max(1, Number(topN) || 15)
              : null,
        bins:
          override?.bins !== undefined
            ? override.bins
            : (override?.chart_type ?? chartType) === 'histogram'
              ? Math.max(5, Math.min(100, Number(bins) || 20))
              : null,
      };

      try {
        const res = await api.queryChart(activeSessionId, req);
        setChartResult(res);
      } catch (err) {
        setQueryError(err instanceof Error ? err.message : 'Chart query failed');
      } finally {
        setQueryLoading(false);
      }
    },
    [activeSessionId, aggregation, bins, chartType, filters, groupCol, sortBy, sortDir, topN, xCol, yCol],
  );

  const unwrapRecommended = (rec: RecommendedChart) => {
    const cfg = rec.config || rec;
    const rawSort = cfg.sort_by;
    const mappedSort: 'x' | 'y' =
      rawSort === 'label' || rawSort === 'x' ? 'x' : 'y';
    return {
      chart_type: rec.chart_type,
      x_col: cfg.x_col || null,
      y_col: cfg.y_col || null,
      group_col: cfg.group_col || null,
      aggregation: cfg.aggregation || 'mean',
      sort_by: mappedSort,
      sort_dir: cfg.sort_dir || 'desc',
      top_n: cfg.top_n || 15,
      bins: cfg.bins || null,
    };
  };

  // Initialize from first recommended chart when session loads
  useEffect(() => {
    if (!activeSessionId || !payload) {
      setChartResult(null);
      return;
    }
    if (recommendedCharts.length > 0) {
      const cfg = unwrapRecommended(recommendedCharts[0]);
      setChartType(cfg.chart_type);
      setXCol(cfg.x_col || '');
      setYCol(cfg.y_col || '');
      setGroupCol(cfg.group_col || '');
      setAggregation(cfg.aggregation);
      setSortBy(cfg.sort_by);
      setSortDir(cfg.sort_dir);
      setTopN(String(cfg.top_n));
      setBins(cfg.bins ? String(cfg.bins) : '20');
      setFilters([]);
      void runQuery({ ...cfg, filters: [] });
    } else if (columns.length > 0) {
      const defX = columns[0].name;
      const defY = numericCols[0] || '';
      setChartType(defY ? 'bar' : 'bar');
      setXCol(defX);
      setYCol(defY);
      void runQuery({ chart_type: 'bar', x_col: defX, y_col: defY || null, filters: [] });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSessionId]);

  const applyRecommended = (rec: RecommendedChart) => {
    const cfg = unwrapRecommended(rec);
    setChartType(cfg.chart_type);
    setXCol(cfg.x_col || '');
    setYCol(cfg.y_col || '');
    setGroupCol(cfg.group_col || '');
    setAggregation(cfg.aggregation);
    setSortBy(cfg.sort_by);
    setSortDir(cfg.sort_dir);
    setTopN(String(cfg.top_n));
    setBins(cfg.bins ? String(cfg.bins) : '20');
    void runQuery(cfg);
  };

  const handleExportSvg = () => {
    const ok = downloadContainerSvg(chartContainerRef.current, chartResult?.title || chartType);
    pushToast(
      ok
        ? { tone: 'success', title: 'SVG downloaded' }
        : { tone: 'error', title: 'SVG export failed', description: 'No chart SVG found.' },
    );
  };

  const handleExportPng = async () => {
    const ok = await downloadContainerPng(
      chartContainerRef.current,
      chartResult?.title || chartType,
      2,
    );
    pushToast(
      ok
        ? { tone: 'success', title: 'PNG downloaded (2× resolution)' }
        : { tone: 'error', title: 'PNG export failed', description: 'Could not rasterize chart SVG.' },
    );
  };

  const handleExplainChart = async () => {
    if (!activeSessionId || !chartResult || !isAiEnabled) return;
    setExplainOpen(true);
    setExplainLoading(true);
    setExplainError(null);
    try {
      const sample = Array.isArray(chartResult.data)
        ? chartResult.data.slice(0, 40)
        : chartResult.data;
      const res = await api.explainChart(activeSessionId, {
        chart_config: {
          title: chartResult.title,
          chart_type: chartType,
          x_col: xCol || null,
          y_col: yCol || null,
          group_col: groupCol || null,
          aggregation,
          filters,
        },
        chart_data_sample: sample,
      });
      setExplainResult(res);
    } catch (err) {
      setExplainError(err instanceof Error ? err.message : 'Failed to explain chart');
    } finally {
      setExplainLoading(false);
    }
  };

  const addFilter = () => {
    if (columns.length === 0) return;
    setFilters((prev) => [...prev, { column: columns[0].name, operator: 'eq', value: '' }]);
  };

  const updateFilter = (index: number, patch: Partial<ChartFilter>) => {
    setFilters((prev) => prev.map((f, i) => (i === index ? { ...f, ...patch } : f)));
  };

  const removeFilter = (index: number) => {
    setFilters((prev) => prev.filter((_, i) => i !== index));
  };

  if (!activeSession || !payload) {
    return (
      <EmptyState
        icon={<BarChart3 className="h-5 w-5" />}
        title="No dataset selected for visualization"
        description="Import an Excel workbook or choose an active session to explore recommended charts and build custom interactive visualizations."
        action={
          <Button variant="primary" onClick={() => navigate('/import')}>
            <Upload className="h-4 w-4" />
            Import Excel Dataset
          </Button>
        }
      />
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h2 className="text-[22px] font-semibold tracking-tight text-ink">
            Visualization Studio
          </h2>
          <p className="mt-1 text-[13px] text-ink-secondary">
            Explore all 11 interactive chart types powered directly by cached Parquet queries.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" disabled={!chartResult} onClick={handleExportSvg}>
            <Download className="h-3.5 w-3.5" />
            SVG
          </Button>
          <Button size="sm" variant="secondary" disabled={!chartResult} onClick={() => void handleExportPng()}>
            <ImageIcon className="h-3.5 w-3.5" />
            PNG
          </Button>
          <Button
            size="sm"
            variant={isAiEnabled ? 'primary' : 'secondary'}
            disabled={!chartResult || !isAiEnabled}
            title={!isAiEnabled ? 'Locked in Without AI Mode' : 'Explain this chart with Gemini AI'}
            onClick={() => void handleExplainChart()}
          >
            {isAiEnabled ? (
              <Sparkles className="h-3.5 w-3.5" />
            ) : (
              <Lock className="h-3.5 w-3.5 text-ink-muted" />
            )}
            {isAiEnabled ? 'Explain with AI' : 'Explain Locked'}
          </Button>
        </div>
      </div>

      {/* Recommended Charts Strip */}
      {recommendedCharts.length > 0 && (
        <section aria-label="Recommended charts">
          <div className="mb-2 text-xs font-medium text-ink-secondary">Recommended Charts</div>
          <div className="flex gap-2.5 overflow-x-auto pb-1">
            {recommendedCharts.map((rec, idx) => (
              <button
                key={rec.id || idx}
                type="button"
                onClick={() => applyRecommended(rec)}
                className="flex min-w-[210px] max-w-[260px] shrink-0 flex-col items-start gap-1 rounded-[8px] border border-border-subtle bg-surface px-3.5 py-2.5 text-left transition-control hover:border-[#3B82F6] hover:bg-elevated"
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <Badge tone="blue">{rec.chart_type.replace('_', ' ')}</Badge>
                </div>
                <div className="line-clamp-1 w-full text-[13px] font-medium text-ink">
                  {rec.title}
                </div>
                {(rec.reason || rec.description) && (
                  <div className="line-clamp-1 w-full text-[11px] text-ink-muted">
                    {rec.reason || rec.description}
                  </div>
                )}
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Main Builder + Chart Grid */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Controls Sidebar */}
        <Surface padded className="flex flex-col gap-4 xl:col-span-3">
          <div className="text-[14px] font-semibold text-ink">Chart Configuration</div>

          <div className="space-y-3 text-xs">
            <div>
              <label htmlFor="chart-type" className="mb-1 block text-ink-secondary">
                Chart Type
              </label>
              <select
                id="chart-type"
                value={chartType}
                onChange={(e) => setChartType(e.target.value as ChartType)}
                className="h-8 w-full rounded-[6px] px-2.5"
              >
                {CHART_TYPES.map((ct) => (
                  <option key={ct.value} value={ct.value}>
                    {ct.label}
                  </option>
                ))}
              </select>
            </div>

            {chartType !== 'correlation_matrix' && (
              <div>
                <label htmlFor="x-col" className="mb-1 block text-ink-secondary">
                  X Axis {chartType === 'histogram' ? '(Numeric Column)' : ''}
                </label>
                <select
                  id="x-col"
                  value={xCol}
                  onChange={(e) => setXCol(e.target.value)}
                  className="h-8 w-full rounded-[6px] px-2.5"
                >
                  <option value="">Auto / None</option>
                  {columns.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name} ({c.semantic_type})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {chartType !== 'correlation_matrix' && chartType !== 'histogram' && (
              <div>
                <label htmlFor="y-col" className="mb-1 block text-ink-secondary">
                  Y Axis / Metric
                </label>
                <select
                  id="y-col"
                  value={yCol}
                  onChange={(e) => setYCol(e.target.value)}
                  className="h-8 w-full rounded-[6px] px-2.5"
                >
                  <option value="">Auto / Count</option>
                  {columns.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name} ({c.semantic_type})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {chartType !== 'correlation_matrix' &&
              chartType !== 'histogram' &&
              chartType !== 'pie' &&
              chartType !== 'donut' && (
                <div>
                  <label htmlFor="group-col" className="mb-1 block text-ink-secondary">
                    Group By (Optional)
                  </label>
                  <select
                    id="group-col"
                    value={groupCol}
                    onChange={(e) => setGroupCol(e.target.value)}
                    className="h-8 w-full rounded-[6px] px-2.5"
                  >
                    <option value="">None</option>
                    {columns.map((c) => (
                      <option key={c.name} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

            {['bar', 'horizontal_bar', 'line', 'area', 'pie', 'donut', 'heatmap'].includes(
              chartType,
            ) && (
              <div>
                <label htmlFor="agg-select" className="mb-1 block text-ink-secondary">
                  Aggregation
                </label>
                <select
                  id="agg-select"
                  value={aggregation}
                  onChange={(e) => setAggregation(e.target.value as AggregationType)}
                  className="h-8 w-full rounded-[6px] px-2.5 capitalize"
                >
                  {AGGREGATIONS.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {chartType === 'histogram' ? (
              <div>
                <label htmlFor="bins-input" className="mb-1 block text-ink-secondary">
                  Bins
                </label>
                <input
                  id="bins-input"
                  type="number"
                  min={5}
                  max={100}
                  value={bins}
                  onChange={(e) => setBins(e.target.value)}
                  className="h-8 w-full rounded-[6px] px-2.5 font-mono tabular-nums"
                />
              </div>
            ) : (
              chartType !== 'correlation_matrix' && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="sort-by" className="mb-1 block text-ink-secondary">
                      Sort By
                    </label>
                    <select
                      id="sort-by"
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value as 'x' | 'y' | '')}
                      className="h-8 w-full rounded-[6px] px-2"
                    >
                      <option value="">Default</option>
                      <option value="x">X Axis</option>
                      <option value="y">Y Value</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="sort-dir" className="mb-1 block text-ink-secondary">
                      Direction
                    </label>
                    <select
                      id="sort-dir"
                      value={sortDir}
                      onChange={(e) => setSortDir(e.target.value as 'asc' | 'desc')}
                      className="h-8 w-full rounded-[6px] px-2"
                    >
                      <option value="desc">Desc</option>
                      <option value="asc">Asc</option>
                    </select>
                  </div>
                </div>
              )
            )}

            {chartType !== 'correlation_matrix' && chartType !== 'histogram' && (
              <div>
                <label htmlFor="top-n" className="mb-1 block text-ink-secondary">
                  Top-N Limit
                </label>
                <input
                  id="top-n"
                  type="number"
                  min={1}
                  max={200}
                  value={topN}
                  onChange={(e) => setTopN(e.target.value)}
                  className="h-8 w-full rounded-[6px] px-2.5 font-mono tabular-nums"
                />
              </div>
            )}

            {/* Interactive Filters */}
            <div className="border-t border-border-subtle pt-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 font-medium text-ink-secondary">
                  <Filter className="h-3.5 w-3.5" />
                  Filters ({filters.length})
                </span>
                <button
                  type="button"
                  onClick={addFilter}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#60A5FA] hover:text-[#93C5FD]"
                >
                  <Plus className="h-3 w-3" />
                  Add
                </button>
              </div>
              {filters.length > 0 && (
                <div className="flex flex-col gap-2">
                  {filters.map((f, idx) => (
                    <div key={idx} className="rounded-[6px] border border-border-subtle bg-elevated p-2 space-y-1.5">
                      <div className="flex items-center gap-1">
                        <select
                          aria-label="Filter column"
                          value={f.column}
                          onChange={(e) => updateFilter(idx, { column: e.target.value })}
                          className="h-7 min-w-0 flex-1 rounded-[4px] px-1.5 text-[11px]"
                        >
                          {columns.map((c) => (
                            <option key={c.name} value={c.name}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => removeFilter(idx)}
                          aria-label="Remove filter"
                          className="p-1 text-ink-muted hover:text-[#F87171]"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                      <div className="flex gap-1.5">
                        <select
                          aria-label="Filter operator"
                          value={f.operator}
                          onChange={(e) =>
                            updateFilter(idx, { operator: e.target.value as FilterOperator })
                          }
                          className="h-7 w-24 rounded-[4px] px-1.5 text-[11px]"
                        >
                          {OPERATORS.map((op) => (
                            <option key={op.value} value={op.value}>
                              {op.label}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          aria-label="Filter value"
                          placeholder="Value"
                          value={Array.isArray(f.value) ? f.value.join(', ') : String(f.value)}
                          onChange={(e) => updateFilter(idx, { value: e.target.value })}
                          className="h-7 min-w-0 flex-1 rounded-[4px] px-2 text-[11px]"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <Button
            variant="primary"
            className="mt-1 w-full"
            disabled={queryLoading}
            onClick={() => void runQuery()}
          >
            {queryLoading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Updating...
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" />
                Render Chart
              </>
            )}
          </Button>
        </Surface>

        {/* Chart Canvas */}
        <div className="flex flex-col gap-4 xl:col-span-9">
          {chartResult?.warning && (
            <NoticeBanner tone="warning" title="Chart suitability advisory">
              {chartResult.warning}
            </NoticeBanner>
          )}
          {queryError && (
            <NoticeBanner tone="error" title="Chart query error">
              {queryError}
            </NoticeBanner>
          )}

          <Surface padded className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-3">
              <div className="min-w-0">
                <h3 className="truncate text-[15px] font-semibold text-ink">
                  {chartResult?.title || 'Chart Preview'}
                </h3>
                {chartResult && (
                  <p className="mt-0.5 text-xs text-ink-secondary">
                    {chartResult.chart_type.replace('_', ' ')}
                    {chartResult.x_label ? ` · X: ${chartResult.x_label}` : ''}
                    {chartResult.y_label ? ` · Y: ${chartResult.y_label}` : ''}
                  </p>
                )}
              </div>
              {chartResult && !chartResult.suitable && (
                <Badge tone="amber">Unsuitable combination</Badge>
              )}
            </div>

            {queryLoading ? (
              <div className="space-y-3 py-8">
                <Skeleton className="h-[340px] w-full" />
              </div>
            ) : chartResult ? (
              <div ref={chartContainerRef} className="w-full min-h-[380px]">
                <ChartRenderer response={chartResult} height={420} />
              </div>
            ) : (
              <div className="flex h-[360px] items-center justify-center text-sm text-ink-muted">
                Configure axes and click Render Chart.
              </div>
            )}
          </Surface>
        </div>
      </div>

      {/* Explain Chart with AI Drawer */}
      {explainOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/55"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setExplainOpen(false);
          }}
        >
          <aside className="flex h-full w-full max-w-md flex-col border-l border-border-strong bg-surface">
            <div className="flex items-center justify-between border-b border-border-subtle px-5 py-4">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[#3B82F6]" />
                <h3 className="text-[15px] font-semibold text-ink">AI Chart Explanation</h3>
              </div>
              <button
                type="button"
                onClick={() => setExplainOpen(false)}
                aria-label="Close explanation drawer"
                className="flex h-8 w-8 items-center justify-center rounded-[6px] text-ink-secondary hover:bg-elevated hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 space-y-4 overflow-y-auto p-5 text-[13px] leading-relaxed">
              {!isAiEnabled ? (
                <AiLockedCard
                  compact
                  title="Chart AI Explanation Locked"
                  description="All 11 interactive charts and SVG/PNG exports continue working 100% in Without AI Mode."
                />
              ) : explainLoading ? (
                <div className="space-y-3">
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-4 w-full" />
                  <Skeleton className="h-4 w-5/6" />
                  <Skeleton className="h-4 w-2/3" />
                </div>
              ) : explainError ? (
                <NoticeBanner tone="error" title="Explanation failed">
                  {explainError}
                </NoticeBanner>
              ) : explainResult ? (
                <>
                  {(explainResult.fallback || !explainResult.available) && (
                    <NoticeBanner tone="warning" title="Gemini AI unavailable — showing fallback">
                      {explainResult.error ||
                        'Deterministic statistical summary provided. Core analytics remain fully functional.'}
                    </NoticeBanner>
                  )}
                  <div className="flex items-center gap-2">
                    <Badge tone={explainResult.available && !explainResult.fallback ? 'emerald' : 'slate'}>
                      {explainResult.model || 'Statistical Fallback'}
                    </Badge>
                  </div>
                  <div className="whitespace-pre-wrap text-ink-secondary">
                    {explainResult.explanation || explainResult.answer || 'No explanation returned.'}
                  </div>
                  {explainResult.key_points && explainResult.key_points.length > 0 && (
                    <div className="border-t border-border-subtle pt-3">
                      <div className="mb-2 text-xs font-semibold text-ink">Key Observations</div>
                      <ul className="space-y-1.5 text-xs text-ink-secondary">
                        {explainResult.key_points.map((pt, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#3B82F6]" />
                            <span>{pt}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              ) : null}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
};
