'use strict';

const express = require('express');
const { z } = require('zod');
const { v4: uuidv4 } = require('uuid');
const { query } = require('../db/pool');
const {
  createUploadMiddleware,
  validateUploadedExcel,
  safeUnlink,
} = require('../services/fileValidator');
const { inspectWorkbook, previewWorkbook } = require('../services/pythonClient');

const router = express.Router();
const uploadSingle = createUploadMiddleware();

const uuidParamSchema = z.string().uuid('Invalid workbook ID format.');

const previewBodySchema = z.object({
  sheet_name: z.string().min(1, 'sheet_name is required.').max(255),
  header_row: z.number().int().min(0).max(200).nullable().optional(),
  limit: z.number().int().min(1).max(500).optional().default(100),
});

router.post('/upload', (req, res, next) => {
  uploadSingle(req, res, async (uploadErr) => {
    if (uploadErr) {
      if (uploadErr.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({
          error: 'File exceeds the maximum allowed upload size.',
        });
      }
      return res.status(uploadErr.statusCode || 400).json({
        error: uploadErr.message || 'File upload failed.',
      });
    }

    const validation = validateUploadedExcel(req.file);
    if (!validation.ok) {
      return res.status(validation.status).json({ error: validation.error });
    }

    try {
      const inspection = await inspectWorkbook(validation.storedPath);
      const sheets = Array.isArray(inspection?.sheets) ? inspection.sheets : [];
      const sheetCount = Number.isInteger(inspection?.sheet_count)
        ? inspection.sheet_count
        : sheets.length;

      const workbookId = uuidv4();
      await query(
        `INSERT INTO kingsiq.workbooks
           (id, original_filename, stored_path, file_size_bytes, sheet_count, sheets_meta)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
        [
          workbookId,
          validation.sanitizedName,
          validation.storedPath,
          validation.sizeBytes,
          sheetCount,
          JSON.stringify(sheets),
        ]
      );

      return res.status(201).json({
        workbook_id: workbookId,
        filename: validation.sanitizedName,
        file_size_bytes: validation.sizeBytes,
        sheet_count: sheetCount,
        sheets,
      });
    } catch (err) {
      // Delete uploaded file if inspection or DB insert fails
      safeUnlink(validation.storedPath);
      return next(err);
    }
  });
});

router.post('/:workbookId/preview', async (req, res, next) => {
  try {
    const idParsed = uuidParamSchema.safeParse(req.params.workbookId);
    if (!idParsed.success) {
      return res.status(400).json({ error: idParsed.error.issues[0].message });
    }

    const bodyParsed = previewBodySchema.safeParse(req.body || {});
    if (!bodyParsed.success) {
      return res.status(400).json({
        error: 'Invalid preview request payload.',
        details: bodyParsed.error.issues,
      });
    }

    const wbRes = await query(
      `SELECT id, original_filename, stored_path, sheets_meta
       FROM kingsiq.workbooks
       WHERE id = $1`,
      [idParsed.data]
    );

    if (wbRes.rows.length === 0) {
      return res.status(404).json({ error: 'Workbook not found.' });
    }

    const workbook = wbRes.rows[0];
    const preview = await previewWorkbook({
      filePath: workbook.stored_path,
      sheetName: bodyParsed.data.sheet_name,
      headerRow: bodyParsed.data.header_row ?? null,
      limit: bodyParsed.data.limit,
    });

    return res.status(200).json({
      workbook_id: workbook.id,
      filename: workbook.original_filename,
      ...preview,
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
