'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { env, ensureStorageDirs } = require('../config/env');

// Magic byte signatures for Excel files
const XLSX_SIGNATURES = [
  Buffer.from([0x50, 0x4b, 0x03, 0x04]), // ZIP local file header
  Buffer.from([0x50, 0x4b, 0x05, 0x06]), // ZIP empty archive EOCD
];
const XLS_SIGNATURE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]); // OLE2 CFBF

const ORPHAN_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours

function sanitizeFilename(originalName) {
  const base = path.basename(String(originalName || 'workbook.xlsx'));
  // Strip control characters and unsafe filesystem characters
  const cleaned = base
    .replace(/[\x00-\x1f\x7f<>:"/\\|?*]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return 'workbook.xlsx';
  }
  return cleaned.slice(0, 200);
}

function getFileExtension(filename) {
  const ext = path.extname(String(filename || '')).toLowerCase().replace(/^\./, '');
  return ext;
}

function isAllowedExtension(ext) {
  return env.ALLOWED_FILE_EXTENSIONS.includes(String(ext || '').toLowerCase());
}

function isPathInsideDir(targetPath, baseDir) {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  const rel = path.relative(resolvedBase, resolvedTarget);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function readMagicBytes(filePath, length = 8) {
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(length);
    const bytesRead = fs.readSync(fd, buf, 0, length, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    if (fd !== undefined) {
      fs.closeSync(fd);
    }
  }
}

function verifyMagicBytes(filePath, ext) {
  const header = readMagicBytes(filePath, 8);
  if (header.length < 4) {
    return { valid: false, reason: 'File is empty or truncated.' };
  }

  if (ext === 'xlsx') {
    const matchesXlsx = XLSX_SIGNATURES.some(
      (sig) => header.length >= sig.length && header.subarray(0, sig.length).equals(sig)
    );
    if (!matchesXlsx) {
      return {
        valid: false,
        reason: 'Invalid .xlsx file signature. The file does not appear to be a genuine Excel OOXML workbook.',
      };
    }
    return { valid: true };
  }

  if (ext === 'xls') {
    const matchesXls =
      header.length >= XLS_SIGNATURE.length &&
      header.subarray(0, XLS_SIGNATURE.length).equals(XLS_SIGNATURE);
    if (!matchesXls) {
      return {
        valid: false,
        reason: 'Invalid .xls file signature. The file does not appear to be a genuine Excel 97-2003 workbook.',
      };
    }
    return { valid: true };
  }

  return { valid: false, reason: `Unsupported file extension ".${ext}".` };
}

function safeUnlink(filePath) {
  if (!filePath) return false;
  try {
    if (isPathInsideDir(filePath, env.UPLOAD_DIR) || isPathInsideDir(filePath, env.TEMP_DIR)) {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
        return true;
      }
    }
  } catch (err) {
    console.warn('[FileCleanup] Failed to remove file:', err.message);
  }
  return false;
}

function validateUploadedExcel(file) {
  if (!file || !file.path) {
    return { ok: false, status: 400, error: 'No Excel file uploaded. Use multipart field "file".' };
  }

  const sanitizedName = sanitizeFilename(file.originalname);
  const ext = getFileExtension(sanitizedName);

  if (!isAllowedExtension(ext)) {
    safeUnlink(file.path);
    return {
      ok: false,
      status: 400,
      error: `Unsupported file type ".${ext || 'unknown'}". Allowed extensions: ${env.ALLOWED_FILE_EXTENSIONS.join(', ')}.`,
    };
  }

  if (!isPathInsideDir(file.path, env.UPLOAD_DIR)) {
    safeUnlink(file.path);
    return { ok: false, status: 400, error: 'Invalid upload destination path.' };
  }

  if (file.size <= 0) {
    safeUnlink(file.path);
    return { ok: false, status: 400, error: 'Uploaded file is empty.' };
  }

  if (file.size > env.MAX_FILE_SIZE_BYTES) {
    safeUnlink(file.path);
    return {
      ok: false,
      status: 413,
      error: `File exceeds maximum allowed size of ${env.MAX_FILE_SIZE_MB} MB.`,
    };
  }

  let magic;
  try {
    magic = verifyMagicBytes(file.path, ext);
  } catch (err) {
    safeUnlink(file.path);
    return { ok: false, status: 400, error: 'Failed to inspect uploaded file signature.' };
  }

  if (!magic.valid) {
    safeUnlink(file.path);
    return { ok: false, status: 400, error: magic.reason };
  }

  return {
    ok: true,
    sanitizedName,
    ext,
    storedPath: path.resolve(file.path),
    sizeBytes: file.size,
  };
}

function createUploadMiddleware() {
  ensureStorageDirs();

  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => {
      ensureStorageDirs();
      cb(null, env.UPLOAD_DIR);
    },
    filename: (_req, file, cb) => {
      const sanitized = sanitizeFilename(file.originalname);
      const ext = getFileExtension(sanitized);
      const safeExt = isAllowedExtension(ext) ? `.${ext}` : '.bin';
      cb(null, `${crypto.randomUUID()}${safeExt}`);
    },
  });

  const upload = multer({
    storage,
    limits: {
      fileSize: env.MAX_FILE_SIZE_BYTES,
      files: 1,
    },
    fileFilter: (_req, file, cb) => {
      const ext = getFileExtension(file.originalname);
      if (!isAllowedExtension(ext)) {
        const err = new Error(
          `Unsupported file type ".${ext || 'unknown'}". Only ${env.ALLOWED_FILE_EXTENSIONS.join(', ')} files are allowed.`
        );
        err.statusCode = 400;
        err.code = 'INVALID_FILE_TYPE';
        return cb(err, false);
      }
      cb(null, true);
    },
  });

  return upload.single('file');
}

async function cleanupOrphanedUploads(referencedPathsSet = new Set(), maxAgeMs = ORPHAN_MAX_AGE_MS) {
  ensureStorageDirs();
  const normalizedReferenced = new Set(
    Array.from(referencedPathsSet || []).map((p) => path.resolve(String(p)))
  );

  let removed = 0;
  const now = Date.now();
  let entries = [];

  try {
    entries = fs.readdirSync(env.UPLOAD_DIR, { withFileTypes: true });
  } catch (err) {
    console.warn('[FileCleanup] Could not scan upload directory:', err.message);
    return { removed: 0 };
  }

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const fullPath = path.resolve(env.UPLOAD_DIR, entry.name);
    if (normalizedReferenced.has(fullPath)) continue;
    try {
      const stat = fs.statSync(fullPath);
      if (now - stat.mtimeMs > maxAgeMs) {
        if (safeUnlink(fullPath)) {
          removed += 1;
        }
      }
    } catch (_) {
      // ignore race conditions
    }
  }

  return { removed };
}

module.exports = {
  sanitizeFilename,
  getFileExtension,
  isAllowedExtension,
  isPathInsideDir,
  verifyMagicBytes,
  validateUploadedExcel,
  createUploadMiddleware,
  safeUnlink,
  cleanupOrphanedUploads,
};
