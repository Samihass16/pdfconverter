import path from 'path';
import { env, isR2Configured, isRedisConfigured } from '../config/env.js';
import { storageService } from '../services/storageService.js';
import { jobStore } from '../services/jobStore.js';
import { enqueuePdfJob } from '../queues/pdfQueue.js';
import { SUPPORTED_BACKEND_TOOLS, runToolProcessor } from '../processors/index.js';
import { findBrowserExecutable, detectOfficeBinary } from '../processors/officeProcessor.js';
import { detectCompressBinaries } from '../processors/compressProcessor.js';
import { detectOcrBinaries } from '../processors/ocrProcessor.js';
import {
  randomId,
  generateDownloadToken,
  safeCompareTokens,
  sanitizeFilename,
  validateUploadedFile,
  ensureIsolatedJobDir,
  cleanupDirSafe,
} from '../utils/security.js';

function extractToken(req, headerName = 'x-job-token') {
  const fromHeader = req.headers[headerName];
  if (typeof fromHeader === 'string' && fromHeader.trim()) return fromHeader.trim();
  if (typeof req.query?.token === 'string' && req.query.token.trim()) return req.query.token.trim();
  return '';
}

function parseOptions(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(String(raw));
  } catch {
    return {};
  }
}

export async function getHealth(_req, res) {
  const [browserExe, soffice, compressBins, ocrBins] = await Promise.all([
    findBrowserExecutable(),
    detectOfficeBinary(),
    detectCompressBinaries(),
    detectOcrBinaries(),
  ]);

  res.json({
    status: 'ok',
    service: 'PDF Converter API',
    timestamp: new Date().toISOString(),
    storageMode: storageService.mode(),
    queueMode: isRedisConfigured() ? 'bullmq-redis' : 'local-async',
    maxFileSizeMb: env.maxFileSizeMb,
    fileRetentionMinutes: env.fileRetentionMinutes,
    processors: {
      browserPdfRenderer: Boolean(browserExe),
      libreOffice: Boolean(soffice),
      ghostscript: Boolean(compressBins.gs),
      qpdf: Boolean(compressBins.qpdf),
      tesseractCli: Boolean(ocrBins.tesseract),
      tesseractJs: true,
    },
  });
}

export async function createUpload(req, res) {
  const { filename, contentType, size, tool } = req.body || {};
  if (tool && !SUPPORTED_BACKEND_TOOLS.has(tool)) {
    return res.status(400).json({ error: `Unsupported backend tool "${tool}".` });
  }
  if (size !== undefined && Number(size) > env.maxFileSizeBytes) {
    return res.status(413).json({
      error: `File exceeds the maximum upload limit of ${env.maxFileSizeMb} MB.`,
    });
  }

  const safeName = sanitizeFilename(filename || 'document.pdf');
  const uploadId = randomId(12);
  const uploadToken = generateDownloadToken();
  const inputKey = `uploads/${uploadId}/${safeName}`;
  const expiresAt = Date.now() + env.fileRetentionMs;

  await jobStore.saveUploadRecord({
    uploadId,
    uploadToken,
    inputKey,
    originalName: safeName,
    contentType: String(contentType || 'application/octet-stream'),
    uploaded: false,
    expiresAt,
  });

  const presignedUrl = isR2Configured()
    ? await storageService.createPresignedUpload(inputKey, contentType || 'application/octet-stream')
    : null;

  return res.status(201).json({
    uploadId,
    uploadToken,
    uploadUrl: presignedUrl || `/api/uploads/${uploadId}`,
    method: 'PUT',
    presigned: Boolean(presignedUrl),
    maxFileSizeBytes: env.maxFileSizeBytes,
    expiresAt,
  });
}

export async function receiveLocalUpload(req, res) {
  const { uploadId } = req.params;
  const record = await jobStore.getUploadRecord(uploadId);
  if (!record) {
    return res.status(404).json({ error: 'Upload session not found or expired.' });
  }

  const token = extractToken(req, 'x-upload-token');
  if (!safeCompareTokens(token, record.uploadToken)) {
    return res.status(403).json({ error: 'Invalid upload token.' });
  }

  const bodyBuf = Buffer.isBuffer(req.body) ? req.body : req.file?.buffer;
  if (!bodyBuf || bodyBuf.length === 0) {
    return res.status(400).json({ error: 'Empty upload body.' });
  }
  if (bodyBuf.length > env.maxFileSizeBytes) {
    return res.status(413).json({
      error: `File exceeds the maximum upload limit of ${env.maxFileSizeMb} MB.`,
    });
  }

  await storageService.putObject(record.inputKey, bodyBuf, record.contentType);
  await jobStore.saveUploadRecord({ ...record, uploaded: true, size: bodyBuf.length });

  return res.status(200).json({ uploadId, size: bodyBuf.length, status: 'uploaded' });
}

export async function createJob(req, res) {
  const tool = String(req.body?.tool || '').trim();
  if (!SUPPORTED_BACKEND_TOOLS.has(tool)) {
    return res.status(400).json({ error: `Unsupported or missing tool "${tool}".` });
  }

  const options = parseOptions(req.body?.options);
  let inputKey;
  let originalName;
  let originalSize;
  let inputBuffer;

  if (req.file) {
    originalName = sanitizeFilename(req.file.originalname);
    inputBuffer = req.file.buffer;
    originalSize = inputBuffer.length;
    validateUploadedFile(inputBuffer, originalName, tool);

    const uploadId = randomId(12);
    inputKey = `uploads/${uploadId}/${originalName}`;
    await storageService.putObject(inputKey, inputBuffer, req.file.mimetype);
  } else {
    const uploadId = String(req.body?.uploadId || '').trim();
    const uploadToken = String(req.body?.uploadToken || extractToken(req, 'x-upload-token')).trim();
    if (!uploadId) {
      return res.status(400).json({ error: 'Provide either a multipart file or uploadId.' });
    }
    const record = await jobStore.getUploadRecord(uploadId);
    if (!record) {
      return res.status(404).json({ error: 'Upload session not found or expired.' });
    }
    if (!safeCompareTokens(uploadToken, record.uploadToken)) {
      return res.status(403).json({ error: 'Invalid upload token.' });
    }

    inputKey = record.inputKey;
    originalName = record.originalName;
    try {
      inputBuffer = await storageService.getObjectBuffer(inputKey);
    } catch {
      return res.status(400).json({ error: 'Uploaded file not found in storage. Upload the file first.' });
    }
    originalSize = inputBuffer.length;
    validateUploadedFile(inputBuffer, originalName, tool);
  }

  const jobId = randomId(12);
  const downloadToken = generateDownloadToken();
  const expiresAt = Date.now() + env.fileRetentionMs;

  const job = await jobStore.createJob({
    id: jobId,
    tool,
    status: 'queued',
    progress: 0,
    inputKey,
    originalName,
    originalSize,
    options,
    downloadToken,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    expiresAt,
  });

  await enqueuePdfJob(jobId);

  return res.status(202).json({
    id: job.id,
    tool: job.tool,
    status: job.status,
    downloadToken: job.downloadToken,
    expiresAt: job.expiresAt,
  });
}

async function authorizeJobRequest(req, res) {
  const { id } = req.params;
  const job = await jobStore.getJob(id);
  if (!job) {
    res.status(404).json({ error: 'Job not found or has expired.' });
    return null;
  }

  const token = extractToken(req, 'x-job-token');
  if (!token) {
    res.status(401).json({ error: 'Missing job access token.' });
    return null;
  }
  if (!safeCompareTokens(token, job.downloadToken)) {
    res.status(403).json({ error: 'Unauthorized access to this job.' });
    return null;
  }
  return job;
}

export async function getJobStatus(req, res) {
  const job = await authorizeJobRequest(req, res);
  if (!job) return;

  return res.json({
    id: job.id,
    tool: job.tool,
    status: job.status,
    progress: job.progress,
    originalSize: job.originalSize,
    resultSize: job.resultSize || null,
    outputFilename: job.outputFilename || null,
    durationMs: job.durationMs || null,
    meta: job.meta || {},
    error: job.error || null,
    expiresAt: job.expiresAt,
  });
}

export async function downloadJobResult(req, res) {
  const job = await authorizeJobRequest(req, res);
  if (!job) return;

  if (job.status !== 'completed' || !job.outputKey) {
    return res.status(409).json({
      error: job.status === 'failed' ? job.error || 'Job failed.' : 'Job is not completed yet.',
    });
  }

  if (isR2Configured() && req.query.direct !== '1') {
    const signedUrl = await storageService.createPresignedDownload(
      job.outputKey,
      job.outputFilename || 'output.pdf',
      900
    );
    if (signedUrl) {
      return res.redirect(302, signedUrl);
    }
  }

  try {
    const buf = await storageService.getObjectBuffer(job.outputKey);
    const outName = sanitizeFilename(job.outputFilename || 'output.pdf');
    res.setHeader('Content-Type', job.outputMime || 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(outName)}"`);
    res.setHeader('Cache-Control', 'no-store');
    return res.send(buf);
  } catch {
    return res.status(404).json({ error: 'Result file has expired or been deleted.' });
  }
}

export async function deleteJob(req, res) {
  const job = await authorizeJobRequest(req, res);
  if (!job) return;

  await jobStore.deleteJob(job.id);
  return res.json({ deleted: true, id: job.id });
}

/**
 * Legacy synchronous endpoint adapter so existing direct POST endpoints remain working.
 */
export function createLegacySyncHandler(tool, defaultOptions = (req) => req.body || {}) {
  return async (req, res, next) => {
    let jobDir = null;
    try {
      if (!req.file) {
        return res.status(400).json({ error: 'Please upload a file.' });
      }
      const safeName = sanitizeFilename(req.file.originalname);
      validateUploadedFile(req.file.buffer, safeName, tool);
      jobDir = await ensureIsolatedJobDir(`sync-${randomId(8)}`);
      const result = await runToolProcessor(
        tool,
        req.file.buffer,
        safeName,
        defaultOptions(req),
        jobDir
      );
      if (result.meta?.slideCount) res.setHeader('X-Slide-Count', String(result.meta.slideCount));
      if (result.meta?.convertedCount) res.setHeader('X-Converted-Count', String(result.meta.convertedCount));
      res.setHeader('Content-Type', result.outputMime);
      res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(path.basename(result.outputFilename))}"`);
      return res.send(result.outputBuffer);
    } catch (err) {
      if (!err.statusCode) err.statusCode = 400;
      return next(err);
    } finally {
      await cleanupDirSafe(jobDir);
    }
  };
}
