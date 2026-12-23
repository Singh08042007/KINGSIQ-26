// API & domain TypeScript interfaces for KINGSIQ

export type AiMode = 'with_ai' | 'without_ai';

export type SemanticType =
  | 'numeric_continuous'
  | 'numeric_discrete'
  | 'categorical'
  | 'datetime'
  | 'boolean'
  | 'text'
  | 'identifier'
  | 'empty';

export type ChartType =
  | 'bar'
  | 'horizontal_bar'
  | 'line'
  | 'area'
  | 'pie'
  | 'donut'
  | 'scatter'
  | 'histogram'
  | 'box'
  | 'heatmap'
  | 'correlation_matrix';

export type AggregationType = 'sum' | 'mean' | 'median' | 'count' | 'min' | 'max';

export type FilterOperator = 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'contains' | 'in';

export interface ChartFilter {
  column: string;
  operator: FilterOperator;
  value: string | number | string[];
}

export interface HealthResponse {
  status: string;
  services: {
    database?: {
      ok: boolean;
      database?: string;
      schema?: string;
      error?: string;
    };
    python_engine?: {
      ok: boolean;
      url?: string;
      versions?: Record<string, string>;
      error?: string;
    };
    gemini?: {
      ok: boolean;
      model?: string;
      configured?: boolean;
      ai_mode?: AiMode;
      locked?: boolean;
      fallback_models?: string[];
      error?: string;
    };
  };
}

export interface SheetMeta {
  name: string;
  estimated_rows: number;
  estimated_cols: number;
  is_empty: boolean;
}

export interface UploadWorkbookResponse {
  workbook_id: string;
  filename: string;
  file_size_bytes: number;
  sheet_count: number;
  sheets: SheetMeta[];
}

export interface PreviewColumn {
  name: string;
  semantic_type: SemanticType;
  dtype: string;
  missing_count: number;
  missing_pct: number;
  unique_count: number;
  sample_values: (string | number | boolean | null)[];
  invalid_count?: number;
}

export interface WorkbookPreviewResponse {
  sheet_name: string;
  detected_header_row: number;
  total_rows: number;
  total_cols: number;
  columns: PreviewColumn[];
  quality_preview: {
    empty_rows: number;
    duplicate_rows: number;
    missing_cells: number;
    missing_pct: number;
    warnings: string[];
  };
  rows: Record<string, unknown>[];
}

export interface HistogramBin {
  label?: string;
  bin_start?: number;
  bin_end?: number;
  x0?: number;
  x1?: number;
  count: number;
}

export interface ColumnProfile {
  name: string;
  semantic_type: SemanticType;
  dtype?: string;
  count?: number;
  non_null_count?: number;
  missing_count: number;
  missing_pct: number;
  unique_count: number;
  unique_pct?: number;
  invalid_count?: number;
  stats?: {
    min?: number | string | null;
    max?: number | string | null;
    sum?: number | null;
    mean?: number | null;
    median?: number | null;
    std?: number | null;
    variance?: number | null;
    q1?: number | null;
    q3?: number | null;
    iqr?: number | null;
    skewness?: number | null;
    kurtosis?: number | null;
    zeros?: number | null;
    negatives?: number | null;
    cv?: number | null;
  };
  min?: number | string | null;
  max?: number | string | null;
  mean?: number | null;
  median?: number | null;
  std?: number | null;
  variance?: number | null;
  q1?: number | null;
  q3?: number | null;
  iqr?: number | null;
  skewness?: number | null;
  kurtosis?: number | null;
  zeros?: number | null;
  zero_count?: number | null;
  negatives?: number | null;
  negative_count?: number | null;
  top_values?: Array<{ value: string | number | null; count: number; pct?: number }>;
  histogram?: HistogramBin[];
  min_date?: string | null;
  max_date?: string | null;
}

export interface QualityIssue {
  id?: string;
  severity: 'high' | 'medium' | 'low' | 'warning' | 'info' | 'critical' | string;
  category?: string;
  column?: string | null;
  message?: string;
  title?: string;
  description?: string;
  count?: number;
  pct?: number;
}

export interface QualitySummary {
  score: number;
  grade?: string;
  missing_cells?: number;
  missing_pct?: number;
  duplicate_rows?: number;
  duplicate_pct?: number;
  empty_rows?: number;
  constant_columns?: string[];
  high_missing_columns?: string[];
  mixed_type_columns?: string[];
  issues: QualityIssue[];
}

export interface CorrelationPair {
  col_a?: string;
  col_b?: string;
  column_a?: string;
  column_b?: string;
  x?: string;
  y?: string;
  pearson_r?: number | null;
  pearson_p?: number | null;
  spearman_r?: number | null;
  spearman_p?: number | null;
  r?: number | null;
  p_value?: number | null;
  n?: number;
  sample_size?: number;
  strength?: string;
  direction?: string;
}

export interface CorrelationAnalysis {
  columns?: string[];
  pearson_matrix?: Record<string, Record<string, number | null>>;
  spearman_matrix?: Record<string, Record<string, number | null>>;
  p_value_matrix?: Record<string, Record<string, number | null>>;
  significant_pairs?: CorrelationPair[];
  matrix?: Record<string, Record<string, number | null>>;
}

export interface UnivariateOutlier {
  column: string;
  iqr_count?: number;
  iqr_outlier_count?: number;
  iqr_pct?: number;
  lower_bound?: number | null;
  upper_bound?: number | null;
  lower_fence?: number | null;
  upper_fence?: number | null;
  mad_count?: number;
  mad_outlier_count?: number;
  mad_pct?: number;
  min_outlier?: number | null;
  max_outlier?: number | null;
  sample_values?: number[];
  sample_indices?: number[];
}

export interface MultivariateOutlierRow {
  row_index?: number;
  index?: number;
  anomaly_score?: number;
  score?: number;
  values?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface OutlierAnalysis {
  univariate?: UnivariateOutlier[];
  multivariate?: {
    method?: string;
    available?: boolean;
    count?: number;
    outlier_count?: number;
    pct?: number;
    contamination?: number;
    columns_used?: string[];
    flagged_rows?: MultivariateOutlierRow[];
    sample_rows?: MultivariateOutlierRow[];
    reason?: string;
  };
}

export interface BoxPlotStats {
  label?: string;
  column?: string;
  min?: number;
  min_whisker?: number;
  lower_whisker?: number;
  q1: number;
  median: number;
  q3: number;
  max?: number;
  max_whisker?: number;
  upper_whisker?: number;
  mean?: number | null;
  outliers?: number[];
  count?: number;
}

export interface NormalityTestResult {
  name?: string;
  statistic?: number | null;
  p_value?: number | null;
  is_normal?: boolean | null;
}

export interface DistributionProfile {
  column: string;
  test_name?: string;
  normality_test?: string | NormalityTestResult;
  statistic?: number | null;
  p_value?: number | null;
  normality_p_value?: number | null;
  is_normal?: boolean | null;
  skewness?: number | null;
  skew_label?: string;
  skewness_label?: string;
  kurtosis?: number | null;
  histogram?: HistogramBin[];
  bins?: HistogramBin[];
  boxplot?: BoxPlotStats;
  box_stats?: BoxPlotStats;
}

export interface TrendSeriesPoint {
  period?: string;
  date?: string;
  value?: number | null;
  moving_avg?: number | null;
  ma?: number | null;
  pct_change?: number | null;
  is_spike?: boolean;
  z_score?: number | null;
  [key: string]: unknown;
}

export interface TrendMetric {
  datetime_column?: string;
  column?: string;
  metric_column?: string;
  metric?: string;
  granularity?: string;
  slope?: number | null;
  r_squared?: number | null;
  r2?: number | null;
  p_value?: number | null;
  growth_pct?: number | null;
  total_change_pct?: number | null;
  direction?: string;
  is_significant?: boolean;
  spike_count?: number;
  series?: TrendSeriesPoint[];
  points?: TrendSeriesPoint[];
}

export interface TrendAnalysis {
  available?: boolean;
  has_time_series?: boolean;
  datetime_column?: string | null;
  date_column?: string | null;
  granularity?: string | null;
  metrics?: TrendMetric[];
  series?: TrendMetric[];
  reason?: string;
}

export interface GroupBreakdownItem {
  group?: string;
  category?: string;
  count?: number;
  mean?: number | null;
  median?: number | null;
  sum?: number | null;
  std?: number | null;
  min?: number | null;
  max?: number | null;
}

export interface GroupComparison {
  category_column?: string;
  group_column?: string;
  metric_column?: string;
  metric?: string;
  test_name?: string;
  test_used?: string;
  test?: string;
  statistic?: number | null;
  p_value?: number | null;
  is_significant?: boolean;
  group_count?: number;
  groups?: GroupBreakdownItem[];
  top_group?: string | null;
  bottom_group?: string | null;
}

export interface InsightEvidence {
  metric?: string;
  value?: number | string | null;
  p_value?: number | null;
  sample_size?: number | null;
  n?: number | null;
  [key: string]: unknown;
}

export interface AutomatedInsight {
  id: string;
  category: 'correlation' | 'outlier' | 'trend' | 'comparison' | 'quality' | 'distribution' | string;
  severity: 'high' | 'medium' | 'low' | 'info' | 'warning' | 'positive' | string;
  title: string;
  description: string;
  evidence?: InsightEvidence;
}

export interface RecommendedChartConfig {
  x_col?: string | null;
  y_col?: string | null;
  group_col?: string | null;
  aggregation?: AggregationType | null;
  sort_by?: 'x' | 'y' | 'label' | 'value' | null;
  sort_dir?: 'asc' | 'desc' | null;
  top_n?: number | null;
  bins?: number | null;
}

export interface RecommendedChart {
  id?: string;
  chart_type: ChartType;
  title: string;
  reason?: string;
  description?: string;
  config?: RecommendedChartConfig;
  x_col?: string | null;
  y_col?: string | null;
  group_col?: string | null;
  aggregation?: AggregationType | null;
  sort_by?: 'x' | 'y' | 'label' | 'value' | null;
  sort_dir?: 'asc' | 'desc' | null;
  top_n?: number | null;
  bins?: number | null;
}

export interface DatasetOverview {
  row_count?: number;
  column_count?: number;
  rows?: number;
  cols?: number;
  memory_bytes?: number;
  memory_mb?: number;
  missing_cells?: number;
  missing_pct?: number;
  duplicate_rows?: number;
  duplicate_pct?: number;
  empty_rows?: number;
  type_counts?: Record<string, number>;
  numeric_columns?: string[];
  categorical_columns?: string[];
  datetime_columns?: string[];
  sheet_name?: string;
  header_row?: number;
}

export interface AnalysisPayload {
  overview: DatasetOverview;
  columns: ColumnProfile[];
  quality: QualitySummary;
  correlations?: CorrelationAnalysis;
  outliers?: OutlierAnalysis;
  distributions?: DistributionProfile[];
  trends?: TrendAnalysis | TrendMetric[];
  group_comparisons?: GroupComparison[];
  insights: AutomatedInsight[];
  recommended_charts: RecommendedChart[];
}

export interface SessionRecord {
  id: string;
  workbook_id: string;
  original_filename?: string;
  filename?: string;
  sheet_name: string;
  header_row?: number | null;
  status: 'pending' | 'running' | 'completed' | 'failed' | string;
  progress: number;
  stage?: string | null;
  job_id?: string | null;
  row_count?: number | null;
  column_count?: number | null;
  quality_score?: number | null;
  analysis_payload?: AnalysisPayload | null;
  error_message?: string | null;
  created_at: string;
  completed_at?: string | null;
}

export interface SessionsStats {
  total_sessions: number;
  completed_sessions: number;
  total_rows_analyzed: number;
  avg_quality_score: number | null;
}

export interface SessionsListResponse {
  sessions: SessionRecord[];
  stats: SessionsStats;
}

export interface CreateSessionResponse {
  session_id: string;
  status: string;
  session: SessionRecord;
}

export interface SessionStatusResponse {
  id: string;
  status: string;
  progress: number;
  stage?: string | null;
  error_message?: string | null;
}

export interface ChartQueryRequest {
  chart_type: ChartType;
  x_col?: string | null;
  y_col?: string | null;
  group_col?: string | null;
  aggregation?: AggregationType | null;
  filters?: ChartFilter[];
  sort_by?: 'x' | 'y' | null;
  sort_dir?: 'asc' | 'desc' | null;
  top_n?: number | null;
  bins?: number | null;
}

export interface ChartQueryResponse {
  chart_type: ChartType;
  title: string;
  x_label?: string;
  y_label?: string;
  suitable: boolean;
  warning?: string | null;
  series_keys?: string[];
  data: unknown;
  meta?: Record<string, unknown>;
}

export interface AiSummaryResponse {
  available: boolean;
  fallback?: boolean;
  model?: string;
  summary?: string;
  executive_summary?: string;
  key_takeaways?: string[];
  caveats?: string[];
  grounded_facts?: unknown[];
  error?: string;
  cached?: boolean;
  created_at?: string;
}

export interface AiExplainChartResponse {
  available: boolean;
  fallback?: boolean;
  model?: string;
  explanation?: string;
  answer?: string;
  key_points?: string[];
  error?: string;
}

export interface GroundedFact {
  label?: string;
  metric?: string;
  value?: string | number | null;
  p_value?: number | null;
  n?: number | null;
  sample_size?: number | null;
  source?: string;
  [key: string]: unknown;
}

export interface AiMessage {
  id?: string;
  role: 'user' | 'assistant' | string;
  prompt_type?: string;
  content: string;
  model_used?: string | null;
  grounded_facts?: GroundedFact[] | Record<string, unknown> | null;
  created_at?: string;
  fallback?: boolean;
  error?: string;
}

export interface AiAskResponse {
  available: boolean;
  fallback?: boolean;
  model?: string;
  answer: string;
  grounded_facts?: GroundedFact[] | Record<string, unknown> | null;
  message_id?: string;
  error?: string;
}

export interface SavedReport {
  id: string;
  session_id: string;
  title: string;
  executive_summary?: string | null;
  selected_charts: ChartConfigForReport[];
  included_insights: AutomatedInsight[];
  created_at: string;
  original_filename?: string;
  sheet_name?: string;
}

export interface ChartConfigForReport {
  title: string;
  chart_type: ChartType;
  x_col?: string | null;
  y_col?: string | null;
  group_col?: string | null;
  aggregation?: AggregationType | null;
  reason?: string;
}
