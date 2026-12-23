'use strict';

const { env } = require('../config/env');
const { isConfigured, generateContentWithFailover } = require('./geminiClient');

function getGeminiStatus() {
  const configured = isConfigured();
  const ai_mode = env.AI_MODE === 'with_ai' ? 'with_ai' : 'without_ai';
  const locked = ai_mode === 'without_ai';
  return {
    ok: configured && !locked,
    configured,
    model: env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    fallback_models: Array.isArray(env.GEMINI_FALLBACK_MODELS) ? [...env.GEMINI_FALLBACK_MODELS] : [],
    ai_mode,
    locked,
  };
}

function compactAnalysisContext(payload, meta = {}) {
  if (!payload || typeof payload !== 'object') {
    return { meta };
  }

  const overview = payload.overview || {};
  const quality = payload.quality || {};
  const columns = Array.isArray(payload.columns)
    ? payload.columns.slice(0, 40).map((c) => {
        const s = c.stats && typeof c.stats === 'object' ? c.stats : {};
        return {
          name: c.name,
          semantic_type: c.semantic_type,
          missing_pct: c.missing_pct,
          unique_count: c.unique_count,
          mean: s.mean ?? c.mean ?? null,
          median: s.median ?? c.median ?? null,
          std: s.std ?? c.std ?? null,
          min: s.min ?? c.min ?? null,
          max: s.max ?? c.max ?? null,
          q1: s.q1 ?? c.q1 ?? null,
          q3: s.q3 ?? c.q3 ?? null,
          skewness: s.skewness ?? c.skewness ?? null,
          top_values: Array.isArray(c.top_values) ? c.top_values.slice(0, 5) : undefined,
        };
      })
    : [];

  const significantCorrelations = Array.isArray(payload.correlations?.significant_pairs)
    ? payload.correlations.significant_pairs.slice(0, 15)
    : [];

  const outlierSummary = {
    univariate: Array.isArray(payload.outliers?.univariate)
      ? payload.outliers.univariate.slice(0, 12).map((o) => ({
          column: o.column,
          iqr_count: o.iqr_count ?? o.outlier_count,
          iqr_pct: o.iqr_pct ?? o.outlier_pct,
          mad_count: o.mad_count,
          lower_fence: o.lower_fence ?? o.lower_bound,
          upper_fence: o.upper_fence ?? o.upper_bound,
        }))
      : [],
    multivariate: payload.outliers?.multivariate
      ? {
          method: payload.outliers.multivariate.method,
          outlier_count: payload.outliers.multivariate.outlier_count,
          outlier_pct: payload.outliers.multivariate.outlier_pct,
        }
      : null,
  };

  let trends = [];
  if (Array.isArray(payload.trends)) {
    trends = payload.trends.slice(0, 8).map((t) => ({
      date_column: t.date_column,
      metric: t.metric ?? t.column,
      granularity: t.granularity,
      slope: t.slope,
      r_squared: t.r_squared,
      p_value: t.p_value,
      growth_pct: t.total_change_pct ?? t.growth_pct,
      direction: t.direction,
      spike_count: Array.isArray(t.spikes) ? t.spikes.length : 0,
    }));
  } else if (payload.trends && typeof payload.trends === 'object' && Array.isArray(payload.trends.series)) {
    const parentDateCol = payload.trends.date_column ?? null;
    const parentGranularity = payload.trends.granularity ?? null;
    trends = payload.trends.series.slice(0, 8).map((t) => ({
      date_column: t.date_column ?? parentDateCol,
      metric: t.column ?? t.metric,
      granularity: t.granularity ?? parentGranularity,
      slope: t.slope,
      r_squared: t.r_squared,
      p_value: t.p_value,
      growth_pct: t.total_change_pct ?? t.growth_pct,
      direction: t.direction,
      spike_count: Array.isArray(t.spikes) ? t.spikes.length : 0,
    }));
  }

  const groupComparisons = Array.isArray(payload.group_comparisons)
    ? payload.group_comparisons.slice(0, 10).map((g) => ({
        category_col: g.category_column ?? g.category_col,
        metric_col: g.metric_column ?? g.metric_col,
        test: g.test_used ?? g.test_name ?? g.test,
        p_value: g.p_value,
        is_significant: g.is_significant,
        top_groups: Array.isArray(g.groups) ? g.groups.slice(0, 5) : undefined,
      }))
    : [];

  const insights = Array.isArray(payload.insights)
    ? payload.insights.slice(0, 15).map((i) => ({
        category: i.category,
        severity: i.severity,
        title: i.title,
        description: i.description,
        evidence: i.evidence,
      }))
    : [];

  return {
    meta,
    overview: {
      row_count: overview.row_count ?? overview.rows,
      column_count: overview.column_count ?? overview.cols,
      duplicate_rows: overview.duplicate_rows ?? quality.duplicate_rows,
      empty_rows: overview.empty_rows ?? quality.empty_rows,
      missing_pct: overview.missing_pct ?? quality.missing_pct,
      type_counts: overview.type_counts,
    },
    quality: {
      score: quality.score ?? quality.overall_score,
      issues: Array.isArray(quality.issues) ? quality.issues.slice(0, 10) : [],
    },
    columns,
    significant_correlations: significantCorrelations,
    outliers: outlierSummary,
    trends,
    group_comparisons: groupComparisons,
    automated_insights: insights,
  };
}

function classifyGeminiError(err) {
  const msg = String(err?.message || 'Gemini request failed');
  const status = err?.status || err?.statusCode;

  if (status === 429 || /429|quota|rate limit|resource_exhausted/i.test(msg)) {
    return 'Gemini API rate limit or quota reached (429). Core analytics remain fully available.';
  }
  if (status === 503 || /503|unavailable|overloaded/i.test(msg)) {
    return 'Gemini AI service is temporarily unavailable (503). Core analytics remain fully available.';
  }
  if (status === 401 || status === 403 || /api key|unauthorized|forbidden/i.test(msg)) {
    return 'Gemini API authentication failed. Check GEMINI_API_KEY configuration.';
  }
  if (status === 404 || /not found/i.test(msg)) {
    return `Configured Gemini model "${env.GEMINI_MODEL}" was not found or is unavailable.`;
  }
  return 'Gemini AI service could not be reached. Displaying verified Python analysis summary instead.';
}

async function callGemini(systemInstruction, userPrompt, { temperature = 0.2 } = {}) {
  const res = await generateContentWithFailover({
    contents: userPrompt,
    config: {
      systemInstruction,
      temperature,
    },
    label: 'GeminiService',
  });
  if (!res.ok) {
    return {
      ok: false,
      error: res.error,
    };
  }
  return {
    ok: true,
    model: res.model,
    text: res.text,
    failoverUsed: res.failoverUsed,
  };
}

const STRICT_GROUNDING_SYSTEM_PROMPT = `You are KINGSIQ Analyst, a rigorous statistical business intelligence assistant.
Rules you MUST follow without exception:
1. Ground EVERY number, percentage, ranking, correlation, anomaly, trend, and p-value strictly in the provided Python analysis JSON.
2. NEVER invent, extrapolate, or guess statistics that are not present in the provided JSON.
3. Cite sample sizes (n) and p-values whenever they are available in the data.
4. Distinguish correlation from causation.
5. If a question cannot be answered from the provided dataset statistics, state clearly and plainly that the dataset summary does not contain sufficient evidence to answer it.
6. Write clearly, concisely, and professionally in Markdown with crisp bullet points where helpful. No fluff or emojis.`;

function buildDeterministicSummary(payload, meta = {}) {
  const ctx = compactAnalysisContext(payload, meta);
  const rows = ctx.overview?.row_count ?? 'N/A';
  const cols = ctx.overview?.column_count ?? 'N/A';
  const score = ctx.quality?.score ?? 'N/A';
  const missingPct = ctx.overview?.missing_pct ?? 0;

  const lines = [
    `### Executive Summary (Python-Verified Fallback)`,
    ``,
    `Dataset **${meta.filename || 'Uploaded workbook'}** (worksheet: **${meta.sheet_name || 'Sheet'}**) contains **${rows}** rows and **${cols}** columns with an overall data quality score of **${score}/100** (${missingPct}% missing cells).`,
  ];

  if (ctx.significant_correlations.length > 0) {
    const top = ctx.significant_correlations[0];
    lines.push(
      ``,
      `#### Key Relationships`,
      `- Strongest significant correlation: **${top.col_a || top.column_1 || top.x}** vs **${top.col_b || top.column_2 || top.y}** (r = ${top.pearson_r ?? top.r}, p = ${top.p_value ?? top.pearson_p}, n = ${top.n ?? top.sample_size}).`
    );
  }

  if (ctx.automated_insights.length > 0) {
    lines.push(``, `#### Notable Statistical Findings`);
    for (const insight of ctx.automated_insights.slice(0, 5)) {
      lines.push(`- **${insight.title}**: ${insight.description}`);
    }
  }

  if (ctx.quality?.issues?.length > 0) {
    lines.push(``, `#### Data Quality Caveats`);
    for (const issue of ctx.quality.issues.slice(0, 4)) {
      const text = typeof issue === 'string' ? issue : issue.message || issue.description || issue.title;
      if (text) lines.push(`- ${text}`);
    }
  }

  return lines.join('\n');
}

function buildDeterministicAnswer(question, querySlice) {
  const lines = [`I could not reach the Gemini AI service, so here are the verified Python statistics relevant to: "${question}"`];

  if (querySlice?.summary_text) {
    lines.push(``, querySlice.summary_text);
  }

  const rawStats = querySlice?.relevant_stats;
  let statsEntries = [];
  if (Array.isArray(rawStats)) {
    statsEntries = rawStats.map((s) => ({ column: s.column, ...s }));
  } else if (rawStats && typeof rawStats === 'object') {
    statsEntries = Object.entries(rawStats).map(([col, val]) => ({
      column: col,
      ...(val && typeof val === 'object' ? val : {}),
    }));
  }

  if (statsEntries.length > 0) {
    lines.push(``, `**Relevant Column Stats:**`);
    for (const s of statsEntries.slice(0, 6)) {
      const parts = [];
      if (s.column) parts.push(`**${s.column}**`);
      if (s.mean !== undefined && s.mean !== null) parts.push(`mean=${s.mean}`);
      if (s.median !== undefined && s.median !== null) parts.push(`median=${s.median}`);
      if (s.min !== undefined && s.min !== null && s.max !== undefined && s.max !== null) {
        parts.push(`range=[${s.min}, ${s.max}]`);
      }
      if (s.missing_pct !== undefined) parts.push(`missing=${s.missing_pct}%`);
      else if (s.missing !== undefined) parts.push(`missing=${s.missing}`);
      if (s.unique_count !== undefined && s.mean === undefined) parts.push(`unique=${s.unique_count}`);
      if (parts.length) lines.push(`- ${parts.join(' · ')}`);
    }
  }

  if (Array.isArray(querySlice?.correlations) && querySlice.correlations.length > 0) {
    lines.push(``, `**Relevant Correlations:**`);
    for (const c of querySlice.correlations.slice(0, 4)) {
      lines.push(`- ${JSON.stringify(c)}`);
    }
  }

  return lines.join('\n');
}

function buildDeterministicChartExplanation(chartConfig, chartDataSample) {
  const type = chartConfig?.chart_type || 'chart';
  const title = chartConfig?.title || `${chartConfig?.y_col || 'Values'} by ${chartConfig?.x_col || 'Category'}`;
  const sampleCount = Array.isArray(chartDataSample) ? chartDataSample.length : 0;

  return [
    `### Chart Overview (Python-Verified Fallback)`,
    ``,
    `This **${type}** visualization (**${title}**) summarizes **${sampleCount}** displayed data points.`,
    chartConfig?.aggregation
      ? `- Aggregation applied: **${chartConfig.aggregation}**${chartConfig.y_col ? ` on \`${chartConfig.y_col}\`` : ''}.`
      : null,
    chartConfig?.group_col ? `- Grouped by: \`${chartConfig.group_col}\`.` : null,
    `- Connect a valid Gemini API key (or retry later) for narrative interpretation.`,
  ]
    .filter((l) => l !== null)
    .join('\n');
}

async function generateExecutiveSummary(analysisPayload, meta = {}) {
  const context = compactAnalysisContext(analysisPayload, meta);
  const prompt = [
    `Generate a concise, executive-ready data analysis summary for this dataset.`,
    `Structure your response with:`,
    `1. **Executive Overview** (2-3 sentences: scope, quality score, key takeaway)`,
    `2. **Top Findings** (3-6 bullet points backed by exact numbers, p-values, and n)`,
    `3. **Risks, Anomalies & Data Caveats** (bullet points on missing data, outliers, or limitations)`,
    `4. **Recommended Next Actions** (2-4 concrete analytical or business actions)`,
    ``,
    `Python Analysis JSON:`,
    JSON.stringify(context, null, 2),
  ].join('\n');

  const result = await callGemini(STRICT_GROUNDING_SYSTEM_PROMPT, prompt, { temperature: 0.2 });

  if (!result.ok) {
    return {
      available: false,
      fallback: true,
      model: env.GEMINI_MODEL,
      summary: buildDeterministicSummary(analysisPayload, meta),
      error: result.error,
    };
  }

  return {
    available: true,
    fallback: false,
    model: result.model,
    summary: result.text,
  };
}

async function explainChart({ analysisPayload, chartConfig, chartDataSample, meta = {} }) {
  const compactSample = Array.isArray(chartDataSample) ? chartDataSample.slice(0, 40) : chartDataSample;
  const prompt = [
    `Explain this specific chart clearly for a business decision-maker.`,
    `Cover:`,
    `- What pattern, concentration, comparison, or anomaly stands out most`,
    `- Specific values from the chart data sample`,
    `- Any statistical caveat (e.g., small sample, outliers, correlation vs causation)`,
    ``,
    `Dataset Overview:`,
    JSON.stringify({
      filename: meta.filename,
      sheet_name: meta.sheet_name,
      rows: analysisPayload?.overview?.row_count ?? analysisPayload?.overview?.rows,
      quality_score: analysisPayload?.quality?.score ?? analysisPayload?.quality?.overall_score,
    }),
    ``,
    `Chart Configuration:`,
    JSON.stringify(chartConfig || {}, null, 2),
    ``,
    `Chart Data Sample:`,
    JSON.stringify(compactSample ?? [], null, 2),
  ].join('\n');

  const result = await callGemini(STRICT_GROUNDING_SYSTEM_PROMPT, prompt, { temperature: 0.2 });

  if (!result.ok) {
    return {
      available: false,
      fallback: true,
      model: env.GEMINI_MODEL,
      explanation: buildDeterministicChartExplanation(chartConfig, compactSample),
      error: result.error,
    };
  }

  return {
    available: true,
    fallback: false,
    model: result.model,
    explanation: result.text,
  };
}

async function answerDatasetQuestion({ question, analysisPayload, querySlice, meta = {} }) {
  const context = compactAnalysisContext(analysisPayload, meta);
  const groundedFacts = {
    summary_text: querySlice?.summary_text || '',
    relevant_stats: querySlice?.relevant_stats || [],
    top_groups: querySlice?.top_groups || [],
    correlations: querySlice?.correlations || [],
    anomalies: querySlice?.anomalies || [],
    time_trends: querySlice?.time_trends || [],
  };

  const prompt = [
    `User Question: ${question}`,
    ``,
    `Python Query-Slice Facts (highest priority — computed directly from the full dataset):`,
    JSON.stringify(groundedFacts, null, 2),
    ``,
    `Dataset Analysis Summary Context:`,
    JSON.stringify(context, null, 2),
    ``,
    `Answer the user question concisely using ONLY the facts above. Explicitly cite exact numbers, sample sizes (n), and p-values where provided. If the question cannot be answered from this data, clearly explain what is missing.`,
  ].join('\n');

  const result = await callGemini(STRICT_GROUNDING_SYSTEM_PROMPT, prompt, { temperature: 0.15 });

  if (!result.ok) {
    return {
      available: false,
      fallback: true,
      model: env.GEMINI_MODEL,
      answer: buildDeterministicAnswer(question, querySlice),
      grounded_facts: groundedFacts,
      error: result.error,
    };
  }

  return {
    available: true,
    fallback: false,
    model: result.model,
    answer: result.text,
    grounded_facts: groundedFacts,
  };
}

module.exports = {
  isConfigured,
  getGeminiStatus,
  generateExecutiveSummary,
  explainChart,
  answerDatasetQuestion,
  compactAnalysisContext,
  buildDeterministicAnswer,
};
