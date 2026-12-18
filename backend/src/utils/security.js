import crypto from 'crypto';
import path from 'path';
import fs from 'fs/promises';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { env } from '../config/env.js';

const execFileAsync = promisify(execFile);

export function randomId(bytes = 16) {
  return crypto.randomBytes(bytes).toString('hex');
}

export function generateDownloadToken() {
  return crypto.randomBytes(24).toString('hex');
}

export function safeCompareTokens(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Strip path traversal segments, control chars, and unsafe symbols from filenames.
 */
export function sanitizeFilename(name, fallback = 'document.pdf') {
  const base = path.basename(String(name || fallback));
  const cleaned = base
    .replace(/[\x00-\x1f\x7f<>:"/\\|?*]+/g, '_')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 120);
  return cleaned || fallback;
}

export function detectFileSignature(buffer) {
  if (!buffer || buffer.length === 0) return 'empty';
  const head = buffer.subarray(0, 16);

  if (head[0] === 0x50 && head[1] === 0x4b && (head[2] === 0x03 || head[2] === 0x05 || head[2] === 0x07)) {
    return 'zip';
  }
  if (
    head[0] === 0xd0 && head[1] === 0xcf && head[2] === 0x11 && head[3] === 0xe0 &&
    head[4] === 0xa1 && head[5] === 0xb1 && head[6] === 0x1a && head[7] === 0xe1
  ) {
    return 'ole2';
  }
  if (head.subarray(0, 5).toString('ascii') === '%PDF-') return 'pdf';
  if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return 'png';
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'jpeg';
  if (head.subarray(0, 4).toString('ascii') === 'RIFF' && head.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp';
  if (head.subarray(0, 4).toString('ascii') === 'Rar!') return 'rar';
  if (head[0] === 0x37 && head[1] === 0x7a && head[2] === 0xbc && head[3] === 0xaf) return '7z';

  const textSample = buffer.subarray(0, 1024).toString('utf8').trimStart().toLowerCase();
  if (textSample.startsWith('{\\rtf')) return 'rtf';
  if (textSample.startsWith('<!doctype html') || textSample.startsWith('<html') || textSample.includes('<body')) return 'html';

  let controlCount = 0;
  const sampleLen = Math.min(buffer.length, 1024);
  for (let i = 0; i < sampleLen; i++) {
    const b = buffer[i];
    if (b === 0 || (b < 32 && b !== 9 && b !== 10 && b !== 13)) controlCount++;
  }
  if (sampleLen > 0 && controlCount / sampleLen < 0.03) return 'text';
  return 'unknown';
}

const ALLOWED_SIGNATURES_BY_TOOL = {
  'compress-pdf': ['pdf'],
  'protect-pdf': ['pdf'],
  'unlock-pdf': ['pdf'],
  'pdf-to-word': ['pdf'],
  'ocr-pdf': ['pdf', 'png', 'jpeg', 'webp'],
  'word-to-pdf': ['zip', 'html', 'rtf', 'text', 'pdf'],
  'ppt-to-pdf': ['zip'],
  'zip-to-pdf': ['zip'],
};

const ALLOWED_EXT_BY_TOOL = {
  'compress-pdf': ['.pdf'],
  'protect-pdf': ['.pdf'],
  'unlock-pdf': ['.pdf'],
  'pdf-to-word': ['.pdf'],
  'ocr-pdf': ['.pdf', '.png', '.jpg', '.jpeg', '.webp'],
  'word-to-pdf': ['.docx', '.rtf', '.html', '.htm', '.txt', '.zip'],
  'ppt-to-pdf': ['.pptx', '.zip'],
  'zip-to-pdf': ['.zip'],
};

function badRequest(msg) {
  const err = new Error(msg);
  err.statusCode = 400;
  return err;
}

export function validateUploadedFile(buffer, originalname, tool) {
  if (!buffer || buffer.length === 0) {
    throw badRequest('The uploaded file is empty (0 bytes).');
  }
  if (buffer.length > env.maxFileSizeBytes) {
    const err = new Error(`File exceeds maximum allowed size of ${env.maxFileSizeMb} MB.`);
    err.statusCode = 413;
    throw err;
  }

  const ext = path.extname(String(originalname || '')).toLowerCase();
  const allowedExts = ALLOWED_EXT_BY_TOOL[tool];
  if (allowedExts && ext && !allowedExts.includes(ext)) {
    throw badRequest(`Unsupported file extension "${ext}" for ${tool}. Allowed: ${allowedExts.join(', ')}`);
  }

  const sig = detectFileSignature(buffer);
  if (sig === 'ole2') {
    throw badRequest(
      'Legacy 97–2003 binary (.doc/.ppt) or password-protected Office files are not supported. Save As an unencrypted .docx or .pptx.'
    );
  }
  if (sig === 'rar' || sig === '7z') {
    throw badRequest(`Unsupported ${sig.toUpperCase()} archive. Please use .zip, .docx, .pptx, or .pdf.`);
  }

  const allowedSigs = ALLOWED_SIGNATURES_BY_TOOL[tool];
  if (allowedSigs && !allowedSigs.includes(sig)) {
    throw badRequest(`Invalid file signature ("${sig}") for ${tool}. Ensure the file is not corrupted.`);
  }

  return { sig, ext: ext || `.${sig === 'jpeg' ? 'jpg' : sig}` };
}

/**
 * Execute an external CLI binary safely without a shell, enforcing timeout and argument sanitization.
 */
export async function runSafeBinary(bin, args = [], timeoutMs = env.jobTimeoutMs) {
  const sanitizedArgs = args.map((a) => String(a).replace(/\0/g, ''));
  return await execFileAsync(bin, sanitizedArgs, {
    timeout: timeoutMs,
    maxBuffer: 20 * 1024 * 1024,
    windowsHide: true,
  });
}

export async function detectBinary(candidates) {
  for (const bin of candidates) {
    try {
      await runSafeBinary(bin, ['--version'], 3000);
      return bin;
    } catch {
      // try next candidate
    }
  }
  return null;
}

export async function ensureIsolatedJobDir(jobId) {
  const safeId = jobId.replace(/[^a-zA-Z0-9_-]/g, '');
  const dir = path.join(env.tempDir, 'jobs', safeId);
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

export async function cleanupDirSafe(dirPath) {
  if (!dirPath) return;
  try {
    await fs.rm(dirPath, { recursive: true, force: true });
  } catch {
    // best-effort cleanup
  }
}
