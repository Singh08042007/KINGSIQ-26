'use strict';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeCsvCell(value) {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function safeDownloadBase(title) {
  return (
    String(title || 'kingsiq-report')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'kingsiq-report'
  );
}

function markdownToSimpleHtml(md) {
  const escaped = escapeHtml(md || '');
  return escaped
    .split(/\r?\n\r?\n/)
    .map((block) => {
      const trimmed = block.trim();
      if (!trimmed) return '';
      if (trimmed.startsWith('### ')) return `<h3>${trimmed.slice(4)}</h3>`;
      if (trimmed.startsWith('## ')) return `<h2>${trimmed.slice(3)}</h2>`;
      if (trimmed.startsWith('# ')) return `<h1>${trimmed.slice(2)}</h1>`;
      if (trimmed.split(/\r?\n/).every((l) => l.trim().startsWith('- '))) {
        const items = trimmed
          .split(/\r?\n/)
          .map((l) => `<li>${formatInlineMd(l.trim().slice(2))}</li>`)
          .join('');
        return `<ul>${items}</ul>`;
      }
      return `<p>${formatInlineMd(trimmed).replace(/\r?\n/g, '<br/>')}</p>`;
    })
    .filter(Boolean)
    .join('\n');
}

function formatInlineMd(escapedText) {
  return escapedText
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
}

function buildReportData(report, session) {
  const insights = Array.isArray(report.included_insights) ? report.included_insights : [];
  const charts = Array.isArray(report.selected_charts) ? report.selected_charts : [];
  const overview = session?.analysis_payload?.overview || {};
  const quality = session?.analysis_payload?.quality || {};

  return {
    id: report.id,
    session_id: report.session_id,
    title: report.title,
    created_at: report.created_at,
    dataset: {
      filename: session?.original_filename || null,
      sheet_name: session?.sheet_name || null,
      row_count: session?.row_count ?? overview.row_count ?? overview.rows ?? null,
      column_count: session?.column_count ?? overview.column_count ?? overview.cols ?? null,
      quality_score: session?.quality_score ?? quality.score ?? quality.overall_score ?? null,
    },
    executive_summary: report.executive_summary || '',
    included_insights: insights,
    selected_charts: charts,
  };
}

function exportReportJson(report, session) {
  const data = buildReportData(report, session);
  return {
    filename: `${safeDownloadBase(report.title)}.json`,
    contentType: 'application/json; charset=utf-8',
    body: JSON.stringify(data, null, 2),
  };
}

function exportReportMarkdown(report, session) {
  const data = buildReportData(report, session);
  const lines = [
    `# ${data.title}`,
    ``,
    `- **Report ID:** \`${data.id}\``,
    `- **Dataset:** ${data.dataset.filename || 'N/A'} (${data.dataset.sheet_name || 'N/A'})`,
    `- **Dimensions:** ${data.dataset.row_count ?? 'N/A'} rows × ${data.dataset.column_count ?? 'N/A'} columns`,
    `- **Data Quality Score:** ${data.dataset.quality_score ?? 'N/A'}/100`,
    `- **Generated:** ${new Date(data.created_at).toISOString()}`,
    ``,
    `## Executive Summary`,
    ``,
    data.executive_summary || '_No executive summary provided._',
  ];

  if (data.included_insights.length > 0) {
    lines.push(``, `## Statistical Insights`, ``);
    for (const ins of data.included_insights) {
      const ev = ins.evidence || {};
      const evidenceParts = [];
      if (ev.metric !== undefined) evidenceParts.push(`metric=${ev.metric}`);
      if (ev.value !== undefined) evidenceParts.push(`value=${ev.value}`);
      if (ev.p_value !== undefined && ev.p_value !== null) evidenceParts.push(`p=${ev.p_value}`);
      if (ev.sample_size !== undefined && ev.sample_size !== null) evidenceParts.push(`n=${ev.sample_size}`);
      lines.push(
        `### ${ins.title || 'Insight'} (${ins.category || 'general'} · ${ins.severity || 'info'})`,
        `${ins.description || ''}`,
        evidenceParts.length ? `> Evidence: ${evidenceParts.join(', ')}` : '',
        ``
      );
    }
  }

  if (data.selected_charts.length > 0) {
    lines.push(``, `## Selected Visualizations`, ``);
    for (const chart of data.selected_charts) {
      lines.push(
        `- **${chart.title || chart.chart_type || 'Chart'}** — type: \`${chart.chart_type || 'custom'}\`${chart.x_col ? `, x: \`${chart.x_col}\`` : ''}${chart.y_col ? `, y: \`${chart.y_col}\`` : ''}${chart.aggregation ? `, agg: \`${chart.aggregation}\`` : ''}`
      );
    }
  }

  return {
    filename: `${safeDownloadBase(report.title)}.md`,
    contentType: 'text/markdown; charset=utf-8',
    body: lines.join('\n'),
  };
}

function exportReportCsv(report, session) {
  const data = buildReportData(report, session);
  const rows = [
    ['Section', 'Category', 'Severity', 'Title', 'Description', 'Metric', 'Value', 'P_Value', 'Sample_Size'],
    [
      'Overview',
      'dataset',
      'info',
      data.title,
      `File: ${data.dataset.filename || 'N/A'} | Sheet: ${data.dataset.sheet_name || 'N/A'} | Rows: ${data.dataset.row_count ?? 'N/A'} | Columns: ${data.dataset.column_count ?? 'N/A'}`,
      'quality_score',
      data.dataset.quality_score ?? '',
      '',
      data.dataset.row_count ?? '',
    ],
  ];

  for (const ins of data.included_insights) {
    const ev = ins.evidence || {};
    rows.push([
      'Insight',
      ins.category || '',
      ins.severity || '',
      ins.title || '',
      ins.description || '',
      ev.metric ?? '',
      ev.value ?? '',
      ev.p_value ?? '',
      ev.sample_size ?? '',
    ]);
  }

  for (const ch of data.selected_charts) {
    rows.push([
      'Chart',
      ch.chart_type || '',
      '',
      ch.title || '',
      `x=${ch.x_col || ''}, y=${ch.y_col || ''}, group=${ch.group_col || ''}, agg=${ch.aggregation || ''}`,
      '',
      '',
      '',
      '',
    ]);
  }

  const csv = rows.map((r) => r.map(escapeCsvCell).join(',')).join('\r\n');
  return {
    filename: `${safeDownloadBase(report.title)}.csv`,
    contentType: 'text/csv; charset=utf-8',
    body: csv,
  };
}

function exportReportHtml(report, session) {
  const data = buildReportData(report, session);
  const insightsHtml = data.included_insights
    .map((ins) => {
      const ev = ins.evidence || {};
      const severity = String(ins.severity || 'info').toLowerCase();
      const badgeColor =
        severity === 'high' || severity === 'critical'
          ? '#EF4444'
          : severity === 'medium' || severity === 'warning'
            ? '#F59E0B'
            : '#3B82F6';
      const evItems = [];
      if (ev.metric !== undefined) evItems.push(`<span>Metric: <strong>${escapeHtml(ev.metric)}</strong></span>`);
      if (ev.value !== undefined) evItems.push(`<span>Value: <strong>${escapeHtml(ev.value)}</strong></span>`);
      if (ev.p_value !== undefined && ev.p_value !== null)
        evItems.push(`<span>p-value: <strong>${escapeHtml(ev.p_value)}</strong></span>`);
      if (ev.sample_size !== undefined && ev.sample_size !== null)
        evItems.push(`<span>n: <strong>${escapeHtml(ev.sample_size)}</strong></span>`);

      return `<div class="card">
        <div class="card-head">
          <h3>${escapeHtml(ins.title || 'Insight')}</h3>
          <span class="badge" style="border-color:${badgeColor};color:${badgeColor}">${escapeHtml(ins.category || 'general')} · ${escapeHtml(ins.severity || 'info')}</span>
        </div>
        <p>${escapeHtml(ins.description || '')}</p>
        ${evItems.length ? `<div class="evidence">${evItems.join('')}</div>` : ''}
      </div>`;
    })
    .join('\n');

  const chartsHtml = data.selected_charts
    .map(
      (ch) => `<tr>
        <td>${escapeHtml(ch.title || ch.chart_type || 'Chart')}</td>
        <td><code>${escapeHtml(ch.chart_type || '')}</code></td>
        <td>${escapeHtml(ch.x_col || '—')}</td>
        <td>${escapeHtml(ch.y_col || '—')}</td>
        <td>${escapeHtml(ch.aggregation || '—')}</td>
      </tr>`
    )
    .join('\n');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(data.title)} — KINGSIQ Report</title>
<style>
  :root {
    --bg: #0A0D12; --surface: #11161F; --elevated: #171E2B;
    --border: #1E2738; --text: #F1F5F9; --muted: #94A3B8;
    --accent: #3B82F6; --green: #10B981;
  }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: Inter, system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--text); line-height: 1.55; padding: 32px 20px; }
  .container { max-width: 960px; margin: 0 auto; }
  header { border-bottom: 1px solid var(--border); padding-bottom: 20px; margin-bottom: 24px; }
  .brand { font-size: 12px; font-weight: 600; color: var(--accent); letter-spacing: 0.08em; text-transform: uppercase; }
  h1 { margin: 6px 0 8px; font-size: 28px; letter-spacing: -0.02em; }
  h2 { font-size: 18px; margin: 28px 0 12px; color: var(--text); }
  h3 { font-size: 15px; margin: 0; }
  .meta-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; margin: 20px 0; }
  .kpi { background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 14px; }
  .kpi-label { font-size: 12px; color: var(--muted); }
  .kpi-value { font-size: 20px; font-weight: 600; font-variant-numeric: tabular-nums; margin-top: 4px; }
  .summary { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 20px; }
  .card { background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 16px; margin-bottom: 12px; break-inside: avoid; }
  .card-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 6px; }
  .badge { font-size: 11px; padding: 2px 8px; border-radius: 999px; border: 1px solid var(--border); white-space: nowrap; }
  .evidence { display: flex; flex-wrap: wrap; gap: 12px; font-size: 12px; color: var(--muted); margin-top: 8px; font-family: "JetBrains Mono", ui-monospace, monospace; }
  table { width: 100%; border-collapse: collapse; background: var(--surface); border: 1px solid var(--border); border-radius: 8px; overflow: hidden; }
  th, td { padding: 10px 12px; text-align: left; border-bottom: 1px solid var(--border); font-size: 13px; }
  th { background: var(--elevated); color: var(--muted); font-weight: 600; }
  code { background: var(--elevated); padding: 2px 6px; border-radius: 4px; font-size: 12px; font-family: "JetBrains Mono", ui-monospace, monospace; }
  footer { margin-top: 40px; padding-top: 16px; border-top: 1px solid var(--border); font-size: 12px; color: var(--muted); }
  @media print {
    body { background: #ffffff; color: #0f172a; padding: 0; }
    .kpi, .summary, .card, table { background: #ffffff; border-color: #cbd5e1; }
    th { background: #f1f5f9; color: #334155; }
    code { background: #f1f5f9; color: #0f172a; }
    .kpi-label, .evidence, footer { color: #475569; }
  }
</style>
</head>
<body>
<div class="container">
  <header>
    <div class="brand">KINGSIQ Analytics Report</div>
    <h1>${escapeHtml(data.title)}</h1>
    <div style="color:var(--muted);font-size:13px;">Generated ${escapeHtml(new Date(data.created_at).toUTCString())} · Report ID <code>${escapeHtml(data.id)}</code></div>
  </header>

  <section class="meta-grid">
    <div class="kpi"><div class="kpi-label">Workbook</div><div class="kpi-value" style="font-size:15px;">${escapeHtml(data.dataset.filename || 'N/A')}</div></div>
    <div class="kpi"><div class="kpi-label">Worksheet</div><div class="kpi-value" style="font-size:15px;">${escapeHtml(data.dataset.sheet_name || 'N/A')}</div></div>
    <div class="kpi"><div class="kpi-label">Rows × Columns</div><div class="kpi-value">${escapeHtml(data.dataset.row_count ?? '—')} × ${escapeHtml(data.dataset.column_count ?? '—')}</div></div>
    <div class="kpi"><div class="kpi-label">Quality Score</div><div class="kpi-value" style="color:var(--green);">${escapeHtml(data.dataset.quality_score ?? '—')}/100</div></div>
  </section>

  <h2>Executive Summary</h2>
  <section class="summary">${markdownToSimpleHtml(data.executive_summary || 'No executive summary provided.')}</section>

  ${data.included_insights.length ? `<h2>Included Statistical Insights (${data.included_insights.length})</h2>${insightsHtml}` : ''}

  ${
    data.selected_charts.length
      ? `<h2>Selected Visualizations (${data.selected_charts.length})</h2>
      <table>
        <thead><tr><th>Title</th><th>Type</th><th>X Axis</th><th>Y Axis</th><th>Aggregation</th></tr></thead>
        <tbody>${chartsHtml}</tbody>
      </table>`
      : ''
  }

  <footer>Exported by KINGSIQ — Statistical facts verified by Python Analysis Engine.</footer>
</div>
</body>
</html>`;

  return {
    filename: `${safeDownloadBase(report.title)}.html`,
    contentType: 'text/html; charset=utf-8',
    body: html,
  };
}

function formatReportExport(report, session, format) {
  const normalized = String(format || 'json').toLowerCase();
  if (normalized === 'md' || normalized === 'markdown') {
    return exportReportMarkdown(report, session);
  }
  if (normalized === 'html' || normalized === 'pdf') {
    return exportReportHtml(report, session);
  }
  if (normalized === 'csv') {
    return exportReportCsv(report, session);
  }
  return exportReportJson(report, session);
}

module.exports = { formatReportExport };
