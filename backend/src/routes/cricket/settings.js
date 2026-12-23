'use strict';

const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { z } = require('zod');
const { pool, query, testDatabaseConnection } = require('../../db/pool');
const { seedIplTeams, seedDefaultSettings, IPL_TEAMS } = require('../../db/migrate_cricket');
const { env, ensureStorageDirs } = require('../../config/env');
const {
  getAiMode,
  setAiMode,
  getMaskedCredentials,
  applyRuntimeCredentials,
  requireLocalRequest,
} = require('../../services/configStore');
const { testGeminiCredentials } = require('../../services/geminiClient');
const { getPrimaryTeam } = require('../../services/cricketHelpers');

const router = express.Router();

const BRANDING_DIR = path.join(env.UPLOAD_DIR, 'branding');
const MAX_LOGO_BYTES = 2 * 1024 * 1024; // 2 MB
const ALLOWED_LOGO_EXTS = new Set(['png', 'jpg', 'jpeg', 'svg', 'webp']);

const MIME_BY_EXT = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  svg: 'image/svg+xml',
  webp: 'image/webp',
};

const DEFAULT_TEAM_CODE = 'PBKS';
const DEFAULT_TEAM_NAME = 'Punjab Kings';
const DEFAULT_TEAM_SHORT_NAME = 'Punjab';
const DEFAULT_TEAM_VENUE = 'Maharaja Yadavindra Singh International Cricket Stadium, Mullanpur';

const updateSettingsSchema = z.object({
  theme_default: z.enum(['dark', 'light']).optional(),
  primary_team_name: z.string().trim().min(2).max(120).optional(),
  primary_team_code: z
    .string()
    .trim()
    .min(2)
    .max(10)
    .regex(/^[A-Za-z0-9_-]+$/, 'Team code must be 2-10 letters, numbers, hyphens, or underscores.')
    .optional(),
  primary_team_short_name: z.string().trim().min(2).max(40).optional(),
  restore_default_team: z.boolean().optional(),
  default_format: z.enum(['T20', 'ODI']).optional(),
  default_venue: z.string().trim().max(200).nullable().optional(),
  ai_mode: z.enum(['with_ai', 'without_ai']).optional(),
});

const updateCredentialsSchema = z.object({
  ai_mode: z.enum(['with_ai', 'without_ai']).optional(),
  gemini_api_key: z.string().max(512).optional(),
  clear_gemini_api_key: z.boolean().optional(),
  gemini_model: z.string().trim().min(1).max(120).optional(),
  gemini_fallback_models: z
    .union([z.array(z.string().trim().min(1).max(120)).max(20), z.string().max(1000)])
    .optional(),
  db_host: z.string().trim().min(1).max(255).optional(),
  db_port: z.coerce.number().int().min(1).max(65535).optional(),
  db_name: z.string().trim().min(1).max(128).optional(),
  db_user: z.string().trim().min(1).max(128).optional(),
  db_password: z.string().max(512).optional(),
  python_host: z.string().trim().min(1).max(255).optional(),
  python_port: z.coerce.number().int().min(1).max(65535).optional(),
  max_file_size_mb: z.coerce.number().int().min(1).max(1024).optional(),
});

const testGeminiSchema = z.object({
  gemini_api_key: z.string().max(512).optional(),
  gemini_model: z.string().trim().min(1).max(120).optional(),
});

const testDbSchema = z.object({
  db_host: z.string().trim().min(1).max(255).optional(),
  db_port: z.coerce.number().int().min(1).max(65535).optional(),
  db_name: z.string().trim().min(1).max(128).optional(),
  db_user: z.string().trim().min(1).max(128).optional(),
  db_password: z.string().max(512).optional(),
});

const resetSystemSchema = z.object({
  confirm_text: z.literal('RESET'),
  clear_files: z.boolean().optional().default(true),
  keep_pbks_squad: z.boolean().optional().default(false),
});

const BI_TABLES = new Set(['workbooks', 'analysis_sessions', 'ai_conversations', 'saved_reports']);

const FULL_TRUNCATE_TABLES = [
  'kingsiq.prediction_history',
  'kingsiq.match_predictions',
  'kingsiq.score_updates',
  'kingsiq.match_innings',
  'kingsiq.match_playing_xis',
  'kingsiq.matches',
  'kingsiq.squad_combinations',
  'kingsiq.player_match_logs',
  'kingsiq.player_stats',
  'kingsiq.players',
  'kingsiq.cricket_reports',
  'kingsiq.data_imports',
  'kingsiq.ai_conversations',
  'kingsiq.saved_reports',
  'kingsiq.analysis_sessions',
  'kingsiq.workbooks',
  'kingsiq.app_settings',
  'kingsiq.teams',
];

const KEEP_PBKS_TRUNCATE_TABLES = [
  'kingsiq.prediction_history',
  'kingsiq.match_predictions',
  'kingsiq.score_updates',
  'kingsiq.match_innings',
  'kingsiq.match_playing_xis',
  'kingsiq.matches',
  'kingsiq.squad_combinations',
  'kingsiq.cricket_reports',
  'kingsiq.ai_conversations',
  'kingsiq.saved_reports',
  'kingsiq.analysis_sessions',
  'kingsiq.workbooks',
];

const SAFE_PGADMIN_TRUNCATE_SQL = `-- KINGSIQ: Safe Data Truncate Script (run in pgAdmin 4 Query Tool on database "KINGSIQ-26")
-- Truncates ONLY user data inside schema "kingsiq" (never touches "public" or drops tables).
-- Keeps the 10 empty IPL team shells so dropdowns continue working immediately.
BEGIN;

TRUNCATE TABLE
  kingsiq.prediction_history,
  kingsiq.match_predictions,
  kingsiq.score_updates,
  kingsiq.match_innings,
  kingsiq.match_playing_xis,
  kingsiq.matches,
  kingsiq.squad_combinations,
  kingsiq.player_match_logs,
  kingsiq.player_stats,
  kingsiq.players,
  kingsiq.cricket_reports,
  kingsiq.data_imports,
  kingsiq.ai_conversations,
  kingsiq.saved_reports,
  kingsiq.analysis_sessions,
  kingsiq.workbooks
RESTART IDENTITY CASCADE;

DELETE FROM kingsiq.teams
WHERE code NOT IN ('PBKS','CSK','MI','RCB','KKR','SRH','RR','DC','GT','LSG');

DELETE FROM kingsiq.app_settings
WHERE key IN ('cricket_ai_history', 'team_logo');

COMMIT;`;

function isSafeStorageTarget(targetPath) {
  const resolved = path.resolve(targetPath);
  const uploadRoot = path.resolve(env.UPLOAD_DIR);
  const tempRoot = path.resolve(env.TEMP_DIR);
  return (
    resolved === uploadRoot ||
    resolved.startsWith(uploadRoot + path.sep) ||
    resolved === tempRoot ||
    resolved.startsWith(tempRoot + path.sep)
  );
}

function countDirectoryFiles(dirPath) {
  if (!dirPath || !isSafeStorageTarget(dirPath) || !fs.existsSync(dirPath)) return 0;
  let total = 0;
  try {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        total += countDirectoryFiles(fullPath);
      } else if (entry.isFile()) {
        total += 1;
      }
    }
  } catch {
    return total;
  }
  return total;
}

function clearDirectoryFiles(dirPath, { preserveDirs = [] } = {}) {
  if (!dirPath || !isSafeStorageTarget(dirPath) || !fs.existsSync(dirPath)) return 0;
  const preserveSet = new Set(preserveDirs.map((d) => d.toLowerCase()));
  let removed = 0;
  let entries = [];
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (!isSafeStorageTarget(fullPath)) continue;
    if (entry.isDirectory()) {
      if (preserveSet.has(entry.name.toLowerCase())) continue;
      removed += clearDirectoryFiles(fullPath, { preserveDirs: [] });
      try {
        if (fs.readdirSync(fullPath).length === 0) {
          fs.rmdirSync(fullPath);
        }
      } catch {
        // ignore non-empty or already removed
      }
    } else if (entry.isFile()) {
      try {
        fs.unlinkSync(fullPath);
        removed += 1;
      } catch (err) {
        if (err && err.code !== 'ENOENT') {
          throw err;
        }
      }
    }
  }
  return removed;
}

function ensureBrandingDir() {
  ensureStorageDirs();
  if (!fs.existsSync(BRANDING_DIR)) {
    fs.mkdirSync(BRANDING_DIR, { recursive: true });
  }
}

const logoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_LOGO_BYTES, files: 1 },
}).single('logo');

function verifyLogoMagicBytes(buffer, ext) {
  if (!buffer || buffer.length < 8) return false;
  if (ext === 'png') {
    return buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  }
  if (ext === 'jpg' || ext === 'jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (ext === 'webp') {
    return buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP';
  }
  if (ext === 'svg') {
    const text = buffer.toString('utf8').trim();
    if (!/<svg[\s>]/i.test(text)) return false;
    // Reject potentially unsafe SVG content
    if (/<script|on\w+\s*=|javascript:/i.test(text)) return false;
    return true;
  }
  return false;
}

// GET /api/cricket/settings
router.get('/settings', async (_req, res, next) => {
  try {
    const [rowsRes, primaryTeam] = await Promise.all([
      query(`SELECT key, value, updated_at FROM kingsiq.app_settings`),
      getPrimaryTeam(),
    ]);
    const map = {};
    for (const r of rowsRes.rows) {
      if (r.key === 'cricket_ai_history') continue;
      map[r.key] = r.value;
    }

    const logoMeta = map.team_logo || null;
    const hasLogoFile = Boolean(logoMeta?.stored_filename && fs.existsSync(path.join(BRANDING_DIR, logoMeta.stored_filename)));
    const resolvedCode = primaryTeam?.code || map.primary_team_code?.code || DEFAULT_TEAM_CODE;
    const resolvedName = primaryTeam?.name || map.primary_team_name?.name || DEFAULT_TEAM_NAME;
    const resolvedShortName = primaryTeam?.short_name || DEFAULT_TEAM_SHORT_NAME;
    const resolvedVenue = primaryTeam?.home_venue || map.default_venue?.venue || DEFAULT_TEAM_VENUE;

    return res.status(200).json({
      settings: {
        theme_default: map.theme_default?.theme || 'dark',
        primary_team_code: resolvedCode,
        primary_team_name: resolvedName,
        primary_team_short_name: resolvedShortName,
        default_format: map.default_format?.format || 'T20',
        default_venue: resolvedVenue,
        ai_mode: getAiMode(),
        logo_url: hasLogoFile ? `/api/cricket/settings/logo-file?v=${encodeURIComponent(logoMeta.version || '1')}` : null,
        logo_filename: hasLogoFile ? logoMeta.original_filename : null,
        is_default_team:
          resolvedCode === DEFAULT_TEAM_CODE &&
          resolvedName === DEFAULT_TEAM_NAME &&
          !hasLogoFile,
      },
    });
  } catch (err) {
    return next(err);
  }
});

async function countTeamReferences(client, teamId) {
  const counts = await client.query(
    `SELECT
       (SELECT COUNT(*)::int FROM kingsiq.players WHERE team_id = $1) +
       (SELECT COUNT(*)::int FROM kingsiq.squad_combinations WHERE team_id = $1) +
       (SELECT COUNT(*)::int FROM kingsiq.matches WHERE pbks_team_id = $1 OR opponent_team_id = $1) +
       (SELECT COUNT(*)::int FROM kingsiq.match_predictions WHERE pbks_team_id = $1 OR opponent_team_id = $1)
       AS ref_count`,
    [teamId]
  );
  return Number(counts.rows[0]?.ref_count || 0);
}

// PUT /api/cricket/settings
router.put('/settings', async (req, res, next) => {
  try {
    const parsed = updateSettingsSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid settings payload.', details: parsed.error.issues });
    }
    const d = parsed.data;
    const updatedKeys = [];
    let updatedPrimaryTeam = null;

    if (d.theme_default) {
      await query(
        `INSERT INTO kingsiq.app_settings (key, value, updated_at)
         VALUES ('theme_default', $1::jsonb, NOW())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
        [JSON.stringify({ theme: d.theme_default })]
      );
      updatedKeys.push('theme_default');
    }

    if (d.default_format) {
      await query(
        `INSERT INTO kingsiq.app_settings (key, value, updated_at)
         VALUES ('default_format', $1::jsonb, NOW())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
        [JSON.stringify({ format: d.default_format })]
      );
      updatedKeys.push('default_format');
    }

    const wantsTeamChange =
      Boolean(d.restore_default_team) ||
      Boolean(d.primary_team_name) ||
      Boolean(d.primary_team_code) ||
      Boolean(d.primary_team_short_name) ||
      d.default_venue !== undefined;

    if (wantsTeamChange) {
      const client = await pool.connect();
      let logoFileToDelete = null;
      try {
        await client.query('BEGIN');

        let primary = await getPrimaryTeam(client);
        if (!primary) {
          await seedIplTeams(client);
          primary = await getPrimaryTeam(client);
        }

        if (d.restore_default_team) {
          // Check if a separate non-primary team row currently occupies code 'PBKS'
          const conflictRes = await client.query(
            `SELECT id FROM kingsiq.teams WHERE UPPER(code) = $1 AND id != $2`,
            [DEFAULT_TEAM_CODE, primary.id]
          );
          if (conflictRes.rows.length > 0) {
            const conflictId = conflictRes.rows[0].id;
            const refCount = await countTeamReferences(client, conflictId);
            if (refCount > 0) {
              await client.query('ROLLBACK');
              return res.status(409).json({
                error: 'Cannot restore default code PBKS because another team with existing players or matches currently uses PBKS.',
              });
            }
            await client.query(`DELETE FROM kingsiq.teams WHERE id = $1`, [conflictId]);
          }

          const resetRes = await client.query(
            `UPDATE kingsiq.teams
             SET code = $2, name = $3, short_name = $4, home_venue = $5, logo_url = NULL
             WHERE id = $1
             RETURNING *`,
            [primary.id, DEFAULT_TEAM_CODE, DEFAULT_TEAM_NAME, DEFAULT_TEAM_SHORT_NAME, DEFAULT_TEAM_VENUE]
          );
          updatedPrimaryTeam = resetRes.rows[0] || null;

          // Fetch old custom logo metadata to delete file after commit
          const prevLogo = await client.query(`SELECT value FROM kingsiq.app_settings WHERE key = 'team_logo'`);
          logoFileToDelete = prevLogo.rows[0]?.value?.stored_filename || null;
          await client.query(`DELETE FROM kingsiq.app_settings WHERE key = 'team_logo'`);

          await client.query(
            `INSERT INTO kingsiq.app_settings (key, value, updated_at)
             VALUES ('primary_team_name', $1::jsonb, NOW())
             ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
            [JSON.stringify({ name: DEFAULT_TEAM_NAME })]
          );
          await client.query(
            `INSERT INTO kingsiq.app_settings (key, value, updated_at)
             VALUES ('primary_team_code', $1::jsonb, NOW())
             ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
            [JSON.stringify({ code: DEFAULT_TEAM_CODE })]
          );
          await client.query(
            `INSERT INTO kingsiq.app_settings (key, value, updated_at)
             VALUES ('default_venue', $1::jsonb, NOW())
             ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
            [JSON.stringify({ venue: DEFAULT_TEAM_VENUE })]
          );

          await seedIplTeams(client);
          updatedKeys.push('restore_default_team', 'primary_team_name', 'primary_team_code', 'default_venue');
        } else {
          const nextName = d.primary_team_name || primary.name;
          const nextCode = d.primary_team_code ? d.primary_team_code.toUpperCase() : primary.code;
          const nextShortName =
            d.primary_team_short_name ||
            (d.primary_team_name ? d.primary_team_name.split(/\s+/)[0].slice(0, 40) : primary.short_name);
          const nextVenue = d.default_venue !== undefined ? d.default_venue : primary.home_venue;

          if (nextCode.toUpperCase() !== String(primary.code || '').toUpperCase()) {
            const conflictRes = await client.query(
              `SELECT id, name FROM kingsiq.teams WHERE UPPER(code) = $1 AND id != $2`,
              [nextCode, primary.id]
            );
            if (conflictRes.rows.length > 0) {
              const conflictId = conflictRes.rows[0].id;
              const refCount = await countTeamReferences(client, conflictId);
              if (refCount > 0) {
                await client.query('ROLLBACK');
                return res.status(409).json({
                  error: `Team code '${nextCode}' is currently used by an opponent team with existing players or matches. Pick a unique code.`,
                });
              }
              await client.query(`DELETE FROM kingsiq.teams WHERE id = $1`, [conflictId]);
            }
          }

          const updRes = await client.query(
            `UPDATE kingsiq.teams
             SET name = $2, code = $3, short_name = $4, home_venue = $5
             WHERE id = $1
             RETURNING *`,
            [primary.id, nextName, nextCode, nextShortName, nextVenue]
          );
          updatedPrimaryTeam = updRes.rows[0] || null;

          if (d.primary_team_name) {
            await client.query(
              `INSERT INTO kingsiq.app_settings (key, value, updated_at)
               VALUES ('primary_team_name', $1::jsonb, NOW())
               ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
              [JSON.stringify({ name: nextName })]
            );
            updatedKeys.push('primary_team_name');
          }
          if (d.primary_team_code) {
            await client.query(
              `INSERT INTO kingsiq.app_settings (key, value, updated_at)
               VALUES ('primary_team_code', $1::jsonb, NOW())
               ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
              [JSON.stringify({ code: nextCode })]
            );
            updatedKeys.push('primary_team_code');
          }
          if (d.default_venue !== undefined) {
            await client.query(
              `INSERT INTO kingsiq.app_settings (key, value, updated_at)
               VALUES ('default_venue', $1::jsonb, NOW())
               ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
              [JSON.stringify({ venue: nextVenue })]
            );
            updatedKeys.push('default_venue');
          }
        }

        await client.query('COMMIT');
        if (logoFileToDelete) {
          const prevPath = path.join(BRANDING_DIR, path.basename(logoFileToDelete));
          if (fs.existsSync(prevPath)) fs.unlinkSync(prevPath);
        }
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    }

    if (d.ai_mode) {
      await setAiMode(d.ai_mode, { persistEnv: true, persistDb: true });
      updatedKeys.push('ai_mode');
    }

    return res.status(200).json({
      updated: true,
      keys: updatedKeys,
      ai_mode: getAiMode(),
      ...(updatedPrimaryTeam ? { primary_team: updatedPrimaryTeam } : {}),
    });
  } catch (err) {
    return next(err);
  }
});

// POST /api/cricket/settings/logo
router.post('/settings/logo', (req, res, next) => {
  logoUpload(req, res, async (uploadErr) => {
    if (uploadErr) {
      if (uploadErr.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({ error: 'Logo file exceeds maximum size of 2 MB.' });
      }
      return res.status(400).json({ error: uploadErr.message || 'Logo upload failed.' });
    }

    const file = req.file;
    if (!file || !file.buffer) {
      return res.status(400).json({ error: 'No logo file uploaded. Use multipart field "logo".' });
    }

    const ext = path.extname(file.originalname || '').toLowerCase().replace(/^\./, '');
    if (!ALLOWED_LOGO_EXTS.has(ext)) {
      return res.status(400).json({ error: 'Unsupported logo format. Allowed: PNG, JPG, SVG, WEBP.' });
    }
    if (!verifyLogoMagicBytes(file.buffer, ext)) {
      return res.status(400).json({ error: 'Invalid or unsafe image file signature.' });
    }

    try {
      ensureBrandingDir();
      // Remove previous logo file
      const prevRes = await query(`SELECT value FROM kingsiq.app_settings WHERE key = 'team_logo'`);
      const prevFilename = prevRes.rows[0]?.value?.stored_filename;
      if (prevFilename) {
        const prevPath = path.join(BRANDING_DIR, path.basename(prevFilename));
        if (fs.existsSync(prevPath)) fs.unlinkSync(prevPath);
      }

      const storedFilename = `team-logo-${crypto.randomUUID()}.${ext}`;
      const destPath = path.join(BRANDING_DIR, storedFilename);
      fs.writeFileSync(destPath, file.buffer);

      const version = String(Date.now());
      const logoUrl = `/api/cricket/settings/logo-file?v=${version}`;
      await query(
        `INSERT INTO kingsiq.app_settings (key, value, updated_at)
         VALUES ('team_logo', $1::jsonb, NOW())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
        [
          JSON.stringify({
            stored_filename: storedFilename,
            original_filename: path.basename(file.originalname || storedFilename).slice(0, 120),
            mime_type: MIME_BY_EXT[ext] || 'application/octet-stream',
            size_bytes: file.size,
            version,
          }),
        ]
      );
      await query(`UPDATE kingsiq.teams SET logo_url = $1 WHERE is_primary = TRUE`, [logoUrl]);

      return res.status(200).json({ logo_url: logoUrl, filename: path.basename(file.originalname || storedFilename) });
    } catch (err) {
      return next(err);
    }
  });
});

// GET /api/cricket/settings/logo-file
router.get('/settings/logo-file', async (_req, res, next) => {
  try {
    const metaRes = await query(`SELECT value FROM kingsiq.app_settings WHERE key = 'team_logo'`);
    const meta = metaRes.rows[0]?.value;
    if (!meta?.stored_filename) {
      return res.status(404).json({ error: 'No custom team logo uploaded.' });
    }
    const filePath = path.join(BRANDING_DIR, path.basename(meta.stored_filename));
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'Logo file missing.' });
    }
    res.setHeader('Content-Type', meta.mime_type || 'application/octet-stream');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.sendFile(filePath);
  } catch (err) {
    return next(err);
  }
});

// DELETE /api/cricket/settings/logo
router.delete('/settings/logo', async (_req, res, next) => {
  try {
    const metaRes = await query(`SELECT value FROM kingsiq.app_settings WHERE key = 'team_logo'`);
    const prevFilename = metaRes.rows[0]?.value?.stored_filename;
    if (prevFilename) {
      const prevPath = path.join(BRANDING_DIR, path.basename(prevFilename));
      if (fs.existsSync(prevPath)) fs.unlinkSync(prevPath);
    }
    await query(`DELETE FROM kingsiq.app_settings WHERE key = 'team_logo'`);
    await query(`UPDATE kingsiq.teams SET logo_url = NULL WHERE is_primary = TRUE`);
    return res.status(200).json({ deleted: true });
  } catch (err) {
    return next(err);
  }
});

// GET /api/cricket/settings/db-summary
router.get('/settings/db-summary', async (_req, res, next) => {
  try {
    const schemaName = env.DB_SCHEMA || 'kingsiq';
    const tablesRes = await query(
      `SELECT table_name
       FROM information_schema.tables
       WHERE table_schema = $1 AND table_type = 'BASE TABLE'
       ORDER BY table_name ASC`,
      [schemaName]
    );

    const tables = [];
    let totalRows = 0;
    let userDataRows = 0;
    const validIdent = /^[a-z_][a-z0-9_]*$/;

    for (const row of tablesRes.rows) {
      const tableName = row.table_name;
      if (!validIdent.test(tableName) || !validIdent.test(schemaName)) continue;
      const cntRes = await query(`SELECT COUNT(*)::int AS cnt FROM "${schemaName}"."${tableName}"`);
      const rowCount = Number(cntRes.rows[0]?.cnt || 0);
      totalRows += rowCount;
      if (tableName !== 'teams' && tableName !== 'app_settings') {
        userDataRows += rowCount;
      }
      tables.push({
        table_name: tableName,
        category: BI_TABLES.has(tableName) ? 'bi' : 'cricket',
        row_count: rowCount,
      });
    }

    let pgVersion = null;
    try {
      const verRes = await query(`SELECT version() AS pg_version`);
      pgVersion = verRes.rows[0]?.pg_version || null;
    } catch {
      pgVersion = null;
    }

    let dataDirectory = null;
    try {
      const dirRes = await query(`SHOW data_directory`);
      dataDirectory = dirRes.rows[0]?.data_directory || null;
    } catch {
      dataDirectory = null;
    }

    const diskFilesCount =
      countDirectoryFiles(env.UPLOAD_DIR) + countDirectoryFiles(env.TEMP_DIR);

    return res.status(200).json({
      connection: {
        host: env.DB_HOST,
        port: env.DB_PORT,
        database: env.DB_NAME,
        user: env.DB_USER,
        schema: schemaName,
        pg_version: pgVersion,
        data_directory: dataDirectory,
        pgadmin_path: `Servers -> PostgreSQL -> Databases -> ${env.DB_NAME} -> Schemas -> ${schemaName} -> Tables`,
        upload_dir: env.UPLOAD_DIR,
        temp_dir: env.TEMP_DIR,
        disk_files_count: diskFilesCount,
      },
      table_count: tables.length,
      total_rows: totalRows,
      user_data_rows: userDataRows,
      tables,
      truncate_sql: SAFE_PGADMIN_TRUNCATE_SQL,
    });
  } catch (err) {
    return next(err);
  }
});

// GET /api/cricket/settings/credentials (loopback only, secrets masked)
router.get('/settings/credentials', requireLocalRequest, (_req, res) => {
  return res.status(200).json({
    credentials: getMaskedCredentials(),
  });
});

// PUT /api/cricket/settings/credentials (loopback only, atomic allowlisted .env write)
router.put('/settings/credentials', requireLocalRequest, async (req, res, next) => {
  try {
    const parsed = updateCredentialsSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid credentials payload.',
        details: parsed.error.issues,
      });
    }
    const result = await applyRuntimeCredentials(parsed.data);
    return res.status(200).json({
      updated: true,
      db_reconnected: result.db_reconnected,
      credentials: result.credentials,
    });
  } catch (err) {
    return next(err);
  }
});

// POST /api/cricket/settings/credentials/test-gemini (loopback only)
router.post('/settings/credentials/test-gemini', requireLocalRequest, async (req, res, next) => {
  try {
    const parsed = testGeminiSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid Gemini test payload.',
        details: parsed.error.issues,
      });
    }
    const probe = await testGeminiCredentials({
      apiKey: parsed.data.gemini_api_key,
      model: parsed.data.gemini_model,
    });
    return res.status(200).json(probe);
  } catch (err) {
    return next(err);
  }
});

// POST /api/cricket/settings/credentials/test-db (loopback only)
router.post('/settings/credentials/test-db', requireLocalRequest, async (req, res, next) => {
  try {
    const parsed = testDbSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid database test payload.',
        details: parsed.error.issues,
      });
    }
    const probe = await testDatabaseConnection(parsed.data);
    return res.status(200).json(probe);
  } catch (err) {
    return next(err);
  }
});

// POST /api/cricket/settings/reset-system
router.post('/settings/reset-system', requireLocalRequest, async (req, res, next) => {
  const parsed = resetSystemSchema.safeParse(req.body || {});
  if (!parsed.success) {
    return res.status(400).json({
      error: 'Type RESET in confirm_text to authorize a system reset.',
    });
  }

  const { clear_files: clearFiles, keep_pbks_squad: keepPbksSquad } = parsed.data;
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    if (!keepPbksSquad) {
      await client.query(`TRUNCATE TABLE ${FULL_TRUNCATE_TABLES.join(', ')} RESTART IDENTITY CASCADE`);
      await seedIplTeams(client);
      await seedDefaultSettings(client);
    } else {
      await client.query(`TRUNCATE TABLE ${KEEP_PBKS_TRUNCATE_TABLES.join(', ')} RESTART IDENTITY CASCADE`);
      await client.query(
        `DELETE FROM kingsiq.data_imports
         WHERE team_id IS NULL
            OR team_id NOT IN (SELECT id FROM kingsiq.teams WHERE is_primary = TRUE OR code = 'PBKS')`
      );
      await client.query(
        `DELETE FROM kingsiq.players
         WHERE team_id NOT IN (SELECT id FROM kingsiq.teams WHERE is_primary = TRUE OR code = 'PBKS')`
      );
      await client.query(
        `DELETE FROM kingsiq.teams
         WHERE code <> ALL($1::text[])`,
        [IPL_TEAMS.map((t) => t.code)]
      );
      await client.query(`DELETE FROM kingsiq.app_settings WHERE key = 'cricket_ai_history'`);
      await seedIplTeams(client);
      await seedDefaultSettings(client);
    }

    await client.query(
      `INSERT INTO kingsiq.app_settings (key, value, updated_at)
       VALUES ('ai_mode', $1::jsonb, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [JSON.stringify({ mode: getAiMode() })]
    );

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    return next(err);
  } finally {
    client.release();
  }

  let filesRemoved = 0;
  if (clearFiles) {
    try {
      filesRemoved += clearDirectoryFiles(env.UPLOAD_DIR, {
        preserveDirs: keepPbksSquad ? ['branding'] : [],
      });
      filesRemoved += clearDirectoryFiles(env.TEMP_DIR, { preserveDirs: [] });
      ensureStorageDirs();
    } catch (fileErr) {
      return next(fileErr);
    }
  }

  return res.status(200).json({
    reset: true,
    mode: keepPbksSquad ? 'keep_pbks' : 'full',
    files_removed: filesRemoved,
    teams_reseeded: IPL_TEAMS.length,
    message: keepPbksSquad
      ? `Cleared opponents, matches, predictions, reports, and workbooks while keeping PBKS squad & stats. Re-verified ${IPL_TEAMS.length} IPL team shells.`
      : `Full system reset complete. Truncated all 18 kingsiq tables, removed ${filesRemoved} staged file(s), and re-seeded ${IPL_TEAMS.length} empty IPL team shells.`,
  });
});

module.exports = router;
