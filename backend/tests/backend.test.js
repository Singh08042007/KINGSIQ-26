'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const os = require('node:os');

const {
  sanitizeFilename,
  getFileExtension,
  verifyMagicBytes,
  validateUploadedExcel,
  cleanupOrphanedUploads,
} = require('../src/services/fileValidator');
const { formatReportExport } = require('../src/services/reportExporter');
const {
  compactAnalysisContext,
  buildDeterministicAnswer,
  getGeminiStatus,
} = require('../src/services/geminiService');
const { env, ensureStorageDirs } = require('../src/config/env');
const { createApp } = require('../src/app');
const { query, closePool } = require('../src/db/pool');

function startServer(app) {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function stopServer(server) {
  return new Promise((resolve) => server.close(resolve));
}

test('sanitizeFilename removes traversal and unsafe characters', () => {
  assert.equal(sanitizeFilename('../../etc/passwd'), 'passwd');
  assert.equal(sanitizeFilename('Q4: Sales*Report?.xlsx'), 'Q4_ Sales_Report_.xlsx');
  assert.equal(sanitizeFilename(''), 'workbook.xlsx');
  assert.equal(getFileExtension('report.XLSX'), 'xlsx');
});

test('verifyMagicBytes accepts valid xlsx/xls signatures and rejects spoofed files', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kingsiq-test-'));
  try {
    const validXlsx = path.join(tmpDir, 'valid.xlsx');
    fs.writeFileSync(validXlsx, Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]));
    assert.equal(verifyMagicBytes(validXlsx, 'xlsx').valid, true);

    const validXls = path.join(tmpDir, 'valid.xls');
    fs.writeFileSync(validXls, Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00]));
    assert.equal(verifyMagicBytes(validXls, 'xls').valid, true);

    const spoofed = path.join(tmpDir, 'fake.xlsx');
    fs.writeFileSync(spoofed, Buffer.from('MZ\x90\x00not an excel file'));
    assert.equal(verifyMagicBytes(spoofed, 'xlsx').valid, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('validateUploadedExcel deletes rejected spoofed files inside UPLOAD_DIR', () => {
  ensureStorageDirs();
  const fakePath = path.join(env.UPLOAD_DIR, 'unit-test-spoofed.xlsx');
  fs.writeFileSync(fakePath, Buffer.from('plain text masquerading as xlsx'));

  const res = validateUploadedExcel({
    path: fakePath,
    originalname: 'spoofed.xlsx',
    size: 32,
  });

  assert.equal(res.ok, false);
  assert.equal(res.status, 400);
  assert.equal(fs.existsSync(fakePath), false, 'Rejected file should be deleted immediately');
});

test('cleanupOrphanedUploads removes only old unreferenced files', async () => {
  ensureStorageDirs();
  const oldOrphan = path.join(env.UPLOAD_DIR, 'test-old-orphan.xlsx');
  const referenced = path.join(env.UPLOAD_DIR, 'test-referenced.xlsx');
  fs.writeFileSync(oldOrphan, Buffer.from([0x50, 0x4b, 0x03, 0x04]));
  fs.writeFileSync(referenced, Buffer.from([0x50, 0x4b, 0x03, 0x04]));

  const past = new Date(Date.now() - 48 * 60 * 60 * 1000);
  fs.utimesSync(oldOrphan, past, past);
  fs.utimesSync(referenced, past, past);

  try {
    const result = await cleanupOrphanedUploads(new Set([referenced]), 24 * 60 * 60 * 1000);
    assert.ok(result.removed >= 1);
    assert.equal(fs.existsSync(oldOrphan), false);
    assert.equal(fs.existsSync(referenced), true);
  } finally {
    if (fs.existsSync(referenced)) fs.unlinkSync(referenced);
    if (fs.existsSync(oldOrphan)) fs.unlinkSync(oldOrphan);
  }
});

test('formatReportExport outputs valid json, md, html (escaped), and csv', () => {
  const sampleReport = {
    id: '00000000-0000-4000-8000-000000000001',
    session_id: '00000000-0000-4000-8000-000000000002',
    title: 'Q4 <Sales> "Analysis"',
    executive_summary: 'Revenue grew **12%** across regions.',
    created_at: new Date('2026-12-22T00:00:00Z'),
    included_insights: [
      {
        title: 'Strong Correlation',
        category: 'correlation',
        severity: 'high',
        description: 'Ad spend correlates with revenue, "strong".',
        evidence: { metric: 'pearson_r', value: 0.87, p_value: 0.0001, sample_size: 120 },
      },
    ],
    selected_charts: [
      { title: 'Revenue by Region', chart_type: 'bar', x_col: 'region', y_col: 'revenue', aggregation: 'sum' },
    ],
  };
  const sampleSession = {
    original_filename: 'sales.xlsx',
    sheet_name: 'Orders',
    row_count: 120,
    column_count: 8,
    quality_score: 94.5,
  };

  const jsonOut = formatReportExport(sampleReport, sampleSession, 'json');
  assert.match(jsonOut.contentType, /application\/json/);
  const parsed = JSON.parse(jsonOut.body);
  assert.equal(parsed.dataset.row_count, 120);

  const mdOut = formatReportExport(sampleReport, sampleSession, 'md');
  assert.match(mdOut.body, /# Q4 <Sales> "Analysis"/);
  assert.match(mdOut.body, /pearson_r/);

  const htmlOut = formatReportExport(sampleReport, sampleSession, 'html');
  assert.match(htmlOut.body, /<!DOCTYPE html>/);
  assert.ok(!htmlOut.body.includes('<Sales>'), 'HTML title must be escaped');
  assert.ok(htmlOut.body.includes('&lt;Sales&gt;'));

  const csvOut = formatReportExport(sampleReport, sampleSession, 'csv');
  assert.match(csvOut.body, /Section,Category,Severity,Title/);
  assert.match(csvOut.body, /pearson_r/);
});

test('compactAnalysisContext trims large payloads safely and maps nested engine shapes', () => {
  const ctx = compactAnalysisContext(
    {
      overview: { rows: 500, cols: 2 },
      quality: { score: 88, issues: [] },
      columns: Array.from({ length: 60 }, (_, i) => ({
        name: `col_${i}`,
        semantic_type: 'numeric_continuous',
        stats: { mean: 10 + i, median: 9 + i, std: 2, min: 1, max: 50, q1: 5, q3: 15, skewness: 0.4 },
      })),
      outliers: {
        univariate: [
          { column: 'col_0', iqr_count: 3, iqr_pct: 0.6, mad_count: 2, lower_fence: -5, upper_fence: 30 },
        ],
        multivariate: { method: 'isolation_forest', outlier_count: 4, outlier_pct: 0.8 },
      },
      trends: {
        has_time_series: true,
        date_column: 'OrderDate',
        granularity: 'month',
        series: [
          {
            column: 'col_0',
            slope: 1.5,
            r_squared: 0.91,
            p_value: 0.002,
            total_change_pct: 24.5,
            direction: 'increasing',
            spikes: [{ period: '2026-06' }],
          },
        ],
      },
      group_comparisons: [
        {
          category_column: 'Region',
          metric_column: 'col_0',
          test_used: 'kruskal_wallis',
          p_value: 0.01,
          is_significant: true,
          groups: [{ group: 'North', mean: 20 }],
        },
      ],
    },
    { filename: 'big.xlsx', sheet_name: 'Sheet1' }
  );
  assert.equal(ctx.columns.length, 40);
  assert.equal(ctx.columns[0].mean, 10);
  assert.equal(ctx.columns[0].q3, 15);
  assert.equal(ctx.columns[0].skewness, 0.4);
  assert.equal(ctx.outliers.univariate[0].lower_fence, -5);
  assert.equal(ctx.outliers.univariate[0].upper_fence, 30);
  assert.equal(ctx.trends.length, 1);
  assert.equal(ctx.trends[0].date_column, 'OrderDate');
  assert.equal(ctx.trends[0].metric, 'col_0');
  assert.equal(ctx.trends[0].granularity, 'month');
  assert.equal(ctx.trends[0].growth_pct, 24.5);
  assert.equal(ctx.trends[0].spike_count, 1);
  assert.equal(ctx.group_comparisons[0].category_col, 'Region');
  assert.equal(ctx.group_comparisons[0].metric_col, 'col_0');
  assert.equal(ctx.group_comparisons[0].test, 'kruskal_wallis');

  const fallbackText = buildDeterministicAnswer('Summarize Revenue', {
    summary_text: 'Revenue is summarized across 120 rows.',
    relevant_stats: {
      Revenue: { mean: 150.5, median: 140, min: 10, max: 500, missing: 2 },
      Region: { unique_count: 4, missing: 0 },
    },
  });
  assert.match(fallbackText, /\*\*Revenue\*\*.*mean=150\.5.*median=140.*range=\[10, 500\].*missing=2/);
  assert.match(fallbackText, /\*\*Region\*\*.*missing=0.*unique=4/);

  const status = getGeminiStatus();
  assert.equal(status.model, 'gemini-3.5-flash-lite');
});

test('Express API endpoints respond accurately with isolated kingsiq DB', async () => {
  const app = createApp();
  const { server, baseUrl } = await startServer(app);
  try {
    // 1. Health endpoint
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.services.database.ok, true);
    assert.equal(health.services.database.database, 'KINGSIQ-26');
    assert.equal(health.services.database.schema, 'kingsiq');
    assert.equal(health.services.gemini.model, 'gemini-3.5-flash-lite');
    assert.equal(health.services.gemini.configured, true);

    // 2. Sessions list + stats
    const sessRes = await fetch(`${baseUrl}/api/sessions`);
    assert.equal(sessRes.status, 200);
    const sessData = await sessRes.json();
    assert.ok(Array.isArray(sessData.sessions));
    assert.equal(typeof sessData.stats.total_sessions, 'number');
    assert.equal(typeof sessData.stats.total_rows_analyzed, 'number');
    assert.equal(typeof sessData.stats.completed_sessions, 'number');

    // 3. Reports list
    const repRes = await fetch(`${baseUrl}/api/reports`);
    assert.equal(repRes.status, 200);
    const repData = await repRes.json();
    assert.ok(Array.isArray(repData.reports));

    // 4. Invalid UUID returns 400
    const badIdRes = await fetch(`${baseUrl}/api/sessions/not-a-uuid`);
    assert.equal(badIdRes.status, 400);

    // 5. Missing UUID returns 404
    const missRes = await fetch(`${baseUrl}/api/sessions/00000000-0000-4000-8000-000000000099`);
    assert.equal(missRes.status, 404);

    // 6. Spoofed file upload rejected and not persisted
    const wbBeforeRes = await query(`SELECT COUNT(*)::int AS cnt FROM kingsiq.workbooks`);
    const wbBeforeCount = wbBeforeRes.rows[0].cnt;

    const fd = new FormData();
    fd.append('file', new Blob(['fake excel content']), 'malicious.xlsx');
    const upRes = await fetch(`${baseUrl}/api/workbooks/upload`, { method: 'POST', body: fd });
    assert.equal(upRes.status, 400);
    const upJson = await upRes.json();
    assert.match(upJson.error, /Invalid \.xlsx file signature/i);

    // 7. Verify no new rows added to kingsiq.workbooks from rejected upload
    const wbAfterRes = await query(`SELECT COUNT(*)::int AS cnt FROM kingsiq.workbooks`);
    assert.equal(wbAfterRes.rows[0].cnt, wbBeforeCount);

    // 8. Verify 404 for unknown API route
    const nfRes = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(nfRes.status, 404);
  } finally {
    await stopServer(server);
    await closePool();
  }
});
