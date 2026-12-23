'use strict';

const express = require('express');
const { z } = require('zod');
const { v4: uuidv4 } = require('uuid');
const { query } = require('../db/pool');
const { safeUnlink } = require('../services/fileValidator');
const {
  runAnalysis,
  getJobStatus,
  deleteSessionCache,
  queryChart,
  queryDataSlice,
} = require('../services/pythonClient');
const {
  generateExecutiveSummary,
  explainChart,
  answerDatasetQuestion,
} = require('../services/geminiService');
const { requireAiMode } = require('../services/configStore');

const router = express.Router();

const uuidSchema = z.string().uuid('Invalid UUID format.');

const createSessionSchema = z.object({
  workbook_id: z.string().uuid('workbook_id must be a valid UUID.'),
  sheet_name: z.string().min(1, 'sheet_name is required.').max(255),
  header_row: z.number().int().min(0).max(200).nullable().optional(),
  async_mode: z.boolean().optional(),
});

const filterSchema = z.object({
  column: z.string().min(1),
  op: z.enum(['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'contains', 'in']),
  value: z.any(),
});

const chartQuerySchema = z.object({
  chart_type: z.enum([
    'bar',
    'horizontal_bar',
    'line',
    'area',
    'pie',
    'donut',
    'scatter',
    'histogram',
    'box',
    'heatmap',
    'correlation_matrix',
  ]),
  x_col: z.string().nullable().optional(),
  y_col: z.string().nullable().optional(),
  group_col: z.string().nullable().optional(),
  aggregation: z.enum(['sum', 'mean', 'median', 'count', 'min', 'max']).nullable().optional(),
  filters: z.array(filterSchema).optional(),
  sort_by: z.string().nullable().optional(),
  sort_dir: z.enum(['asc', 'desc']).nullable().optional(),
  top_n: z.number().int().min(1).max(200).nullable().optional(),
  bins: z.number().int().min(2).max(100).nullable().optional(),
});

const explainChartSchema = z.object({
  chart_config: z.record(z.any()),
  chart_data_sample: z.any(),
});

const askSchema = z.object({
  question: z.string().trim().min(2, 'Question must be at least 2 characters.').max(2000),
  columns: z.array(z.string()).optional(),
});

const createReportSchema = z.object({
  title: z.string().trim().min(2, 'Report title is required.').max(200),
  executive_summary: z.string().max(25000).optional().default(''),
  selected_charts: z.array(z.record(z.any())).optional().default([]),
  included_insights: z.array(z.record(z.any())).optional().default([]),
});

function extractSessionMetrics(payload) {
  const overview = payload?.overview || {};
  const quality = payload?.quality || {};
  const rowCount = overview.row_count ?? overview.rows ?? null;
  const colCount = overview.column_count ?? overview.cols ?? null;
  const qualityScore = quality.score ?? quality.overall_score ?? null;
  return {
    row_count: Number.isFinite(Number(rowCount)) ? Number(rowCount) : null,
    column_count: Number.isFinite(Number(colCount)) ? Number(colCount) : null,
    quality_score: Number.isFinite(Number(qualityScore)) ? Number(qualityScore) : null,
  };
}

function serializeSessionRow(row, includePayload = true) {
  const base = {
    id: row.id,
    workbook_id: row.workbook_id,
    filename: row.original_filename || null,
    file_size_bytes: row.file_size_bytes !== undefined && row.file_size_bytes !== null ? Number(row.file_size_bytes) : null,
    sheet_name: row.sheet_name,
    header_row: row.header_row,
    status: row.status,
    progress: row.progress ?? 0,
    stage: row.stage || 'initialized',
    job_id: row.job_id || null,
    row_count: row.row_count !== null && row.row_count !== undefined ? Number(row.row_count) : null,
    column_count: row.column_count !== null && row.column_count !== undefined ? Number(row.column_count) : null,
    quality_score: row.quality_score !== null && row.quality_score !== undefined ? Number(row.quality_score) : null,
    error_message: row.error_message || null,
    created_at: row.created_at,
    completed_at: row.completed_at,
  };
  if (includePayload) {
    base.analysis_payload = row.analysis_payload || null;
  }
  return base;
}

async function fetchSessionWithWorkbook(sessionId) {
  const res = await query(
    `SELECT s.*, w.original_filename, w.stored_path, w.file_size_bytes
     FROM kingsiq.analysis_sessions s
     JOIN kingsiq.workbooks w ON w.id = s.workbook_id
     WHERE s.id = $1`,
    [sessionId]
  );
  return res.rows[0] || null;
}

// POST /api/sessions
router.post('/', async (req, res, next) => {
  try {
    const parsed = createSessionSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid session creation payload.',
        details: parsed.error.issues,
      });
    }

    const { workbook_id, sheet_name, header_row = null, async_mode } = parsed.data;

    const wbRes = await query(
      `SELECT id, original_filename, stored_path, file_size_bytes
       FROM kingsiq.workbooks
       WHERE id = $1`,
      [workbook_id]
    );
    if (wbRes.rows.length === 0) {
      return res.status(404).json({ error: 'Workbook not found.' });
    }
    const workbook = wbRes.rows[0];
    const sessionId = uuidv4();

    await query(
      `INSERT INTO kingsiq.analysis_sessions
         (id, workbook_id, sheet_name, header_row, status, progress, stage)
       VALUES ($1, $2, $3, $4, 'running', 5, 'starting')`,
      [sessionId, workbook_id, sheet_name, header_row]
    );

    try {
      const pyResult = await runAnalysis({
        sessionId,
        filePath: workbook.stored_path,
        sheetName: sheet_name,
        headerRow: header_row,
        asyncMode: async_mode,
      });

      if (pyResult?.status === 'completed' && pyResult?.result) {
        const metrics = extractSessionMetrics(pyResult.result);
        const updatedRes = await query(
          `UPDATE kingsiq.analysis_sessions
           SET status = 'completed',
               progress = 100,
               stage = 'completed',
               row_count = $2,
               column_count = $3,
               quality_score = $4,
               analysis_payload = $5::jsonb,
               completed_at = NOW(),
               error_message = NULL
           WHERE id = $1
           RETURNING *`,
          [
            sessionId,
            metrics.row_count,
            metrics.column_count,
            metrics.quality_score,
            JSON.stringify(pyResult.result),
          ]
        );

        const row = {
          ...updatedRes.rows[0],
          original_filename: workbook.original_filename,
          file_size_bytes: workbook.file_size_bytes,
        };
        return res.status(201).json({
          session_id: sessionId,
          status: 'completed',
          session: serializeSessionRow(row, true),
        });
      }

      const jobId = pyResult?.job_id || null;
      const progress = Number.isFinite(Number(pyResult?.progress)) ? Number(pyResult.progress) : 10;
      const updatedRes = await query(
        `UPDATE kingsiq.analysis_sessions
         SET status = 'running',
             job_id = $2,
             progress = $3,
             stage = 'analyzing'
         WHERE id = $1
         RETURNING *`,
        [sessionId, jobId, progress]
      );

      const row = {
        ...updatedRes.rows[0],
        original_filename: workbook.original_filename,
        file_size_bytes: workbook.file_size_bytes,
      };
      return res.status(202).json({
        session_id: sessionId,
        status: 'running',
        job_id: jobId,
        session: serializeSessionRow(row, false),
      });
    } catch (pyErr) {
      await query(
        `UPDATE kingsiq.analysis_sessions
         SET status = 'failed',
             stage = 'failed',
             error_message = $2
         WHERE id = $1`,
        [sessionId, pyErr.message || 'Analysis failed.']
      );
      return next(pyErr);
    }
  } catch (err) {
    return next(err);
  }
});

// GET /api/sessions
router.get('/', async (_req, res, next) => {
  try {
    const listRes = await query(
      `SELECT s.id, s.workbook_id, s.sheet_name, s.header_row, s.status,
              s.progress, s.stage, s.job_id, s.row_count, s.column_count,
              s.quality_score, s.error_message, s.created_at, s.completed_at,
              w.original_filename, w.file_size_bytes
       FROM kingsiq.analysis_sessions s
       JOIN kingsiq.workbooks w ON w.id = s.workbook_id
       ORDER BY s.created_at DESC`
    );

    const statsRes = await query(
      `SELECT
         COUNT(*)::int AS total_sessions,
         COUNT(*) FILTER (WHERE status = 'completed')::int AS completed_sessions,
         COALESCE(SUM(row_count) FILTER (WHERE status = 'completed'), 0)::bigint AS total_rows_analyzed,
         AVG(quality_score) FILTER (WHERE status = 'completed' AND quality_score IS NOT NULL) AS avg_quality_score
       FROM kingsiq.analysis_sessions`
    );

    const rawStats = statsRes.rows[0] || {};
    const avgScore =
      rawStats.avg_quality_score !== null && rawStats.avg_quality_score !== undefined
        ? Math.round(Number(rawStats.avg_quality_score) * 10) / 10
        : null;

    return res.status(200).json({
      sessions: listRes.rows.map((r) => serializeSessionRow(r, false)),
      stats: {
        total_sessions: Number(rawStats.total_sessions || 0),
        completed_sessions: Number(rawStats.completed_sessions || 0),
        total_rows_analyzed: Number(rawStats.total_rows_analyzed || 0),
        avg_quality_score: avgScore,
      },
    });
  } catch (err) {
    return next(err);
  }
});

// GET /api/sessions/:id
router.get('/:id', async (req, res, next) => {
  try {
    const idParsed = uuidSchema.safeParse(req.params.id);
    if (!idParsed.success) {
      return res.status(400).json({ error: idParsed.error.issues[0].message });
    }

    const row = await fetchSessionWithWorkbook(idParsed.data);
    if (!row) {
      return res.status(404).json({ error: 'Analysis session not found.' });
    }

    return res.status(200).json(serializeSessionRow(row, true));
  } catch (err) {
    return next(err);
  }
});

// GET /api/sessions/:id/status
router.get('/:id/status', async (req, res, next) => {
  try {
    const idParsed = uuidSchema.safeParse(req.params.id);
    if (!idParsed.success) {
      return res.status(400).json({ error: idParsed.error.issues[0].message });
    }

    const row = await fetchSessionWithWorkbook(idParsed.data);
    if (!row) {
      return res.status(404).json({ error: 'Analysis session not found.' });
    }

    if (row.status === 'running' && row.job_id) {
      try {
        const job = await getJobStatus(row.job_id);
        if (job?.status === 'completed' && job?.result) {
          const metrics = extractSessionMetrics(job.result);
          await query(
            `UPDATE kingsiq.analysis_sessions
             SET status = 'completed',
                 progress = 100,
                 stage = 'completed',
                 row_count = $2,
                 column_count = $3,
                 quality_score = $4,
                 analysis_payload = $5::jsonb,
                 completed_at = NOW(),
                 error_message = NULL
             WHERE id = $1`,
            [
              row.id,
              metrics.row_count,
              metrics.column_count,
              metrics.quality_score,
              JSON.stringify(job.result),
            ]
          );
          return res.status(200).json({
            id: row.id,
            status: 'completed',
            progress: 100,
            stage: 'completed',
            error_message: null,
          });
        }

        if (job?.status === 'failed') {
          const errMsg = job.error || 'Background analysis job failed.';
          await query(
            `UPDATE kingsiq.analysis_sessions
             SET status = 'failed',
                 stage = 'failed',
                 error_message = $2
             WHERE id = $1`,
            [row.id, errMsg]
          );
          return res.status(200).json({
            id: row.id,
            status: 'failed',
            progress: job.progress ?? row.progress ?? 0,
            stage: 'failed',
            error_message: errMsg,
          });
        }

        const progress = Number.isFinite(Number(job?.progress)) ? Number(job.progress) : row.progress;
        const stage = job?.stage || row.stage || 'analyzing';
        await query(
          `UPDATE kingsiq.analysis_sessions
           SET progress = $2, stage = $3
           WHERE id = $1`,
          [row.id, progress, stage]
        );

        return res.status(200).json({
          id: row.id,
          status: 'running',
          progress,
          stage,
          error_message: null,
        });
      } catch (pollErr) {
        return res.status(200).json({
          id: row.id,
          status: row.status,
          progress: row.progress ?? 0,
          stage: row.stage || 'analyzing',
          error_message: pollErr.message,
        });
      }
    }

    return res.status(200).json({
      id: row.id,
      status: row.status,
      progress: row.progress ?? 0,
      stage: row.stage || 'initialized',
      error_message: row.error_message || null,
    });
  } catch (err) {
    return next(err);
  }
});

// DELETE /api/sessions/:id
router.delete('/:id', async (req, res, next) => {
  try {
    const idParsed = uuidSchema.safeParse(req.params.id);
    if (!idParsed.success) {
      return res.status(400).json({ error: idParsed.error.issues[0].message });
    }

    const session = await fetchSessionWithWorkbook(idParsed.data);
    if (!session) {
      return res.status(404).json({ error: 'Analysis session not found.' });
    }

    await query(`DELETE FROM kingsiq.analysis_sessions WHERE id = $1`, [session.id]);

    // Cleanup Python parquet cache
    const cacheCleanup = await deleteSessionCache(session.id);

    // Check if workbook is still referenced by another session
    const remainingRes = await query(
      `SELECT COUNT(*)::int AS cnt FROM kingsiq.analysis_sessions WHERE workbook_id = $1`,
      [session.workbook_id]
    );
    let fileDeleted = false;
    if (Number(remainingRes.rows[0]?.cnt || 0) === 0) {
      fileDeleted = safeUnlink(session.stored_path);
      await query(`DELETE FROM kingsiq.workbooks WHERE id = $1`, [session.workbook_id]);
    }

    return res.status(200).json({
      deleted: true,
      session_id: session.id,
      cache_deleted: Boolean(cacheCleanup?.deleted),
      upload_deleted: fileDeleted,
    });
  } catch (err) {
    return next(err);
  }
});

// POST /api/sessions/:id/charts/query
router.post('/:id/charts/query', async (req, res, next) => {
  try {
    const idParsed = uuidSchema.safeParse(req.params.id);
    if (!idParsed.success) {
      return res.status(400).json({ error: idParsed.error.issues[0].message });
    }

    const bodyParsed = chartQuerySchema.safeParse(req.body || {});
    if (!bodyParsed.success) {
      return res.status(400).json({
        error: 'Invalid chart query payload.',
        details: bodyParsed.error.issues,
      });
    }

    const existsRes = await query(
      `SELECT id, status FROM kingsiq.analysis_sessions WHERE id = $1`,
      [idParsed.data]
    );
    if (existsRes.rows.length === 0) {
      return res.status(404).json({ error: 'Analysis session not found.' });
    }

    const chartResult = await queryChart({
      session_id: idParsed.data,
      ...bodyParsed.data,
    });

    return res.status(200).json(chartResult);
  } catch (err) {
    return next(err);
  }
});

// POST /api/sessions/:id/ai/summary
router.post('/:id/ai/summary', requireAiMode, async (req, res, next) => {
  try {
    const idParsed = uuidSchema.safeParse(req.params.id);
    if (!idParsed.success) {
      return res.status(400).json({ error: idParsed.error.issues[0].message });
    }

    const force = Boolean(req.body?.force);
    const session = await fetchSessionWithWorkbook(idParsed.data);
    if (!session) {
      return res.status(404).json({ error: 'Analysis session not found.' });
    }
    if (session.status !== 'completed' || !session.analysis_payload) {
      return res.status(409).json({
        error: 'Analysis session must be completed before generating an executive summary.',
      });
    }

    if (!force) {
      const cachedRes = await query(
        `SELECT id, content, model_used, grounded_facts, created_at
         FROM kingsiq.ai_conversations
         WHERE session_id = $1 AND prompt_type = 'summary' AND role = 'assistant'
         ORDER BY created_at DESC
         LIMIT 1`,
        [session.id]
      );
      if (cachedRes.rows.length > 0) {
        const cached = cachedRes.rows[0];
        const facts = cached.grounded_facts || {};
        return res.status(200).json({
          available: facts.fallback ? false : true,
          fallback: Boolean(facts.fallback),
          cached: true,
          model: cached.model_used,
          summary: cached.content,
          message_id: cached.id,
          created_at: cached.created_at,
        });
      }
    }

    const aiRes = await generateExecutiveSummary(session.analysis_payload, {
      filename: session.original_filename,
      sheet_name: session.sheet_name,
    });

    const msgId = uuidv4();
    await query(
      `INSERT INTO kingsiq.ai_conversations
         (id, session_id, role, prompt_type, content, model_used, grounded_facts)
       VALUES ($1, $2, 'assistant', 'summary', $3, $4, $5::jsonb)`,
      [
        msgId,
        session.id,
        aiRes.summary,
        aiRes.model,
        JSON.stringify({ fallback: Boolean(aiRes.fallback), error: aiRes.error || null }),
      ]
    );

    return res.status(200).json({
      ...aiRes,
      cached: false,
      message_id: msgId,
    });
  } catch (err) {
    return next(err);
  }
});

// POST /api/sessions/:id/ai/explain-chart
router.post('/:id/ai/explain-chart', requireAiMode, async (req, res, next) => {
  try {
    const idParsed = uuidSchema.safeParse(req.params.id);
    if (!idParsed.success) {
      return res.status(400).json({ error: idParsed.error.issues[0].message });
    }

    const bodyParsed = explainChartSchema.safeParse(req.body || {});
    if (!bodyParsed.success) {
      return res.status(400).json({
        error: 'Invalid chart explanation request.',
        details: bodyParsed.error.issues,
      });
    }

    const session = await fetchSessionWithWorkbook(idParsed.data);
    if (!session) {
      return res.status(404).json({ error: 'Analysis session not found.' });
    }

    const aiRes = await explainChart({
      analysisPayload: session.analysis_payload,
      chartConfig: bodyParsed.data.chart_config,
      chartDataSample: bodyParsed.data.chart_data_sample,
      meta: {
        filename: session.original_filename,
        sheet_name: session.sheet_name,
      },
    });

    return res.status(200).json(aiRes);
  } catch (err) {
    return next(err);
  }
});

// POST /api/sessions/:id/ai/ask
router.post('/:id/ai/ask', requireAiMode, async (req, res, next) => {
  try {
    const idParsed = uuidSchema.safeParse(req.params.id);
    if (!idParsed.success) {
      return res.status(400).json({ error: idParsed.error.issues[0].message });
    }

    const bodyParsed = askSchema.safeParse(req.body || {});
    if (!bodyParsed.success) {
      return res.status(400).json({
        error: bodyParsed.error.issues[0]?.message || 'Invalid question payload.',
      });
    }

    const session = await fetchSessionWithWorkbook(idParsed.data);
    if (!session) {
      return res.status(404).json({ error: 'Analysis session not found.' });
    }
    if (session.status !== 'completed' || !session.analysis_payload) {
      return res.status(409).json({
        error: 'Analysis session must be completed before asking AI questions.',
      });
    }

    const { question, columns } = bodyParsed.data;

    let querySlice = {
      summary_text: '',
      relevant_stats: [],
      top_groups: [],
      correlations: [],
      anomalies: [],
      time_trends: [],
    };
    try {
      querySlice = await queryDataSlice({
        sessionId: session.id,
        question,
        columns,
      });
    } catch (sliceErr) {
      console.warn('[QuerySlice] Fallback without slice:', sliceErr.message);
    }

    const aiRes = await answerDatasetQuestion({
      question,
      analysisPayload: session.analysis_payload,
      querySlice,
      meta: {
        filename: session.original_filename,
        sheet_name: session.sheet_name,
      },
    });

    const userMsgId = uuidv4();
    const assistantMsgId = uuidv4();

    await query(
      `INSERT INTO kingsiq.ai_conversations
         (id, session_id, role, prompt_type, content, model_used, grounded_facts)
       VALUES
         ($1, $2, 'user', 'qa', $3, NULL, NULL),
         ($4, $2, 'assistant', 'qa', $5, $6, $7::jsonb)`,
      [
        userMsgId,
        session.id,
        question,
        assistantMsgId,
        aiRes.answer,
        aiRes.model,
        JSON.stringify(aiRes.grounded_facts || {}),
      ]
    );

    return res.status(200).json({
      available: aiRes.available,
      model: aiRes.model,
      answer: aiRes.answer,
      grounded_facts: aiRes.grounded_facts,
      message_id: assistantMsgId,
      fallback: aiRes.fallback || false,
      ...(aiRes.error ? { error: aiRes.error } : {}),
    });
  } catch (err) {
    return next(err);
  }
});

// GET /api/sessions/:id/ai/history
router.get('/:id/ai/history', async (req, res, next) => {
  try {
    const idParsed = uuidSchema.safeParse(req.params.id);
    if (!idParsed.success) {
      return res.status(400).json({ error: idParsed.error.issues[0].message });
    }

    const existsRes = await query(`SELECT id FROM kingsiq.analysis_sessions WHERE id = $1`, [
      idParsed.data,
    ]);
    if (existsRes.rows.length === 0) {
      return res.status(404).json({ error: 'Analysis session not found.' });
    }

    const histRes = await query(
      `SELECT id, session_id, role, prompt_type, content, model_used, grounded_facts, created_at
       FROM kingsiq.ai_conversations
       WHERE session_id = $1 AND prompt_type = 'qa'
       ORDER BY created_at ASC`,
      [idParsed.data]
    );

    return res.status(200).json({ messages: histRes.rows });
  } catch (err) {
    return next(err);
  }
});

// POST /api/sessions/:id/reports
router.post('/:id/reports', async (req, res, next) => {
  try {
    const idParsed = uuidSchema.safeParse(req.params.id);
    if (!idParsed.success) {
      return res.status(400).json({ error: idParsed.error.issues[0].message });
    }

    const bodyParsed = createReportSchema.safeParse(req.body || {});
    if (!bodyParsed.success) {
      return res.status(400).json({
        error: 'Invalid report payload.',
        details: bodyParsed.error.issues,
      });
    }

    const existsRes = await query(`SELECT id FROM kingsiq.analysis_sessions WHERE id = $1`, [
      idParsed.data,
    ]);
    if (existsRes.rows.length === 0) {
      return res.status(404).json({ error: 'Analysis session not found.' });
    }

    const reportId = uuidv4();
    const insertRes = await query(
      `INSERT INTO kingsiq.saved_reports
         (id, session_id, title, executive_summary, selected_charts, included_insights)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb)
       RETURNING *`,
      [
        reportId,
        idParsed.data,
        bodyParsed.data.title,
        bodyParsed.data.executive_summary,
        JSON.stringify(bodyParsed.data.selected_charts),
        JSON.stringify(bodyParsed.data.included_insights),
      ]
    );

    return res.status(201).json({ report: insertRes.rows[0] });
  } catch (err) {
    return next(err);
  }
});

// GET /api/sessions/:id/reports
router.get('/:id/reports', async (req, res, next) => {
  try {
    const idParsed = uuidSchema.safeParse(req.params.id);
    if (!idParsed.success) {
      return res.status(400).json({ error: idParsed.error.issues[0].message });
    }

    const listRes = await query(
      `SELECT r.*, s.sheet_name, s.row_count, s.column_count, s.quality_score, w.original_filename
       FROM kingsiq.saved_reports r
       JOIN kingsiq.analysis_sessions s ON s.id = r.session_id
       JOIN kingsiq.workbooks w ON w.id = s.workbook_id
       WHERE r.session_id = $1
       ORDER BY r.created_at DESC`,
      [idParsed.data]
    );

    return res.status(200).json({ reports: listRes.rows });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
