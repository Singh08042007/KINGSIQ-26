'use strict';

const express = require('express');
const { z } = require('zod');
const { query } = require('../db/pool');
const { formatReportExport } = require('../services/reportExporter');

const router = express.Router();

const uuidSchema = z.string().uuid('Invalid report ID format.');

// GET /api/reports
router.get('/', async (_req, res, next) => {
  try {
    const listRes = await query(
      `SELECT r.*, s.sheet_name, s.row_count, s.column_count, s.quality_score, w.original_filename
       FROM kingsiq.saved_reports r
       JOIN kingsiq.analysis_sessions s ON s.id = r.session_id
       JOIN kingsiq.workbooks w ON w.id = s.workbook_id
       ORDER BY r.created_at DESC`
    );

    return res.status(200).json({ reports: listRes.rows });
  } catch (err) {
    return next(err);
  }
});

// GET /api/reports/:reportId/export?format=json|md|html|csv
router.get('/:reportId/export', async (req, res, next) => {
  try {
    const idParsed = uuidSchema.safeParse(req.params.reportId);
    if (!idParsed.success) {
      return res.status(400).json({ error: idParsed.error.issues[0].message });
    }

    const format = String(req.query.format || 'json').toLowerCase();
    if (!['json', 'md', 'markdown', 'html', 'pdf', 'csv'].includes(format)) {
      return res.status(400).json({
        error: 'Unsupported export format. Allowed formats: json, md, html, csv.',
      });
    }

    const reportRes = await query(
      `SELECT r.*, s.sheet_name, s.row_count, s.column_count, s.quality_score,
              s.analysis_payload, w.original_filename
       FROM kingsiq.saved_reports r
       JOIN kingsiq.analysis_sessions s ON s.id = r.session_id
       JOIN kingsiq.workbooks w ON w.id = s.workbook_id
       WHERE r.id = $1`,
      [idParsed.data]
    );

    if (reportRes.rows.length === 0) {
      return res.status(404).json({ error: 'Report not found.' });
    }

    const row = reportRes.rows[0];
    const exported = formatReportExport(row, row, format);

    res.setHeader('Content-Type', exported.contentType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${exported.filename.replace(/"/g, '')}"`
    );
    return res.status(200).send(exported.body);
  } catch (err) {
    return next(err);
  }
});

// DELETE /api/reports/:reportId
router.delete('/:reportId', async (req, res, next) => {
  try {
    const idParsed = uuidSchema.safeParse(req.params.reportId);
    if (!idParsed.success) {
      return res.status(400).json({ error: idParsed.error.issues[0].message });
    }

    const delRes = await query(
      `DELETE FROM kingsiq.saved_reports WHERE id = $1 RETURNING id`,
      [idParsed.data]
    );
    if (delRes.rows.length === 0) {
      return res.status(404).json({ error: 'Report not found.' });
    }

    return res.status(200).json({ deleted: true, report_id: idParsed.data });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
