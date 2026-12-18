import { Queue } from 'bullmq';
import { env, isRedisConfigured } from '../config/env.js';
import { jobStore, getRedisConnection } from '../services/jobStore.js';
import { storageService } from '../services/storageService.js';
import { runToolProcessor } from '../processors/index.js';
import { ensureIsolatedJobDir, cleanupDirSafe } from '../utils/security.js';

const QUEUE_NAME = 'docforge-pdf-jobs';
let pdfQueue = null;

export function getPdfQueue() {
  if (!isRedisConfigured()) return null;
  if (!pdfQueue) {
    pdfQueue = new Queue(QUEUE_NAME, {
      connection: getRedisConnection(),
      defaultJobOptions: {
        attempts: 1,
        removeOnComplete: 200,
        removeOnFail: 200,
      },
    });
  }
  return pdfQueue;
}

export async function executeJob(jobId) {
  const job = await jobStore.getJob(jobId);
  if (!job) return;
  if (job.status === 'completed' || job.status === 'processing') return;

  const startedAt = Date.now();
  await jobStore.updateJob(jobId, { status: 'processing', progress: 10 });

  let jobDir = null;
  try {
    jobDir = await ensureIsolatedJobDir(jobId);
    const inputBuffer = await storageService.getObjectBuffer(job.inputKey);

    const onProgress = async (pct) => {
      await jobStore.updateJob(jobId, { progress: Math.min(95, Math.max(10, pct)) });
    };

    const result = await runToolProcessor(
      job.tool,
      inputBuffer,
      job.originalName,
      job.options || {},
      jobDir,
      onProgress
    );

    const outputKey = `outputs/${jobId}/${result.outputFilename}`;
    await storageService.putObject(outputKey, result.outputBuffer, result.outputMime);

    // Delete temporary input right after processing to minimize data retention
    await storageService.deleteObject(job.inputKey);

    const durationMs = Date.now() - startedAt;
    await jobStore.updateJob(jobId, {
      status: 'completed',
      progress: 100,
      outputKey,
      outputFilename: result.outputFilename,
      outputMime: result.outputMime,
      resultSize: result.outputBuffer.length,
      durationMs,
      meta: result.meta || {},
    });

    console.log(`[metrics] job=${jobId} tool=${job.tool} status=completed durationMs=${durationMs}`);
  } catch (err) {
    const durationMs = Date.now() - startedAt;
    await storageService.deleteObject(job.inputKey);
    await jobStore.updateJob(jobId, {
      status: 'failed',
      progress: 0,
      durationMs,
      error: err?.message || 'Processing failed.',
    });
    console.error(`[metrics] job=${jobId} tool=${job.tool} status=failed durationMs=${durationMs}`);
  } finally {
    await cleanupDirSafe(jobDir);
  }
}

export async function enqueuePdfJob(jobId) {
  const queue = getPdfQueue();
  if (queue) {
    await queue.add('process-pdf', { jobId }, { jobId });
    return 'bullmq';
  }
  setImmediate(() => {
    executeJob(jobId).catch((err) => {
      console.error(`[worker-inline] job=${jobId} unexpected error:`, err?.message);
    });
  });
  return 'local-async';
}

export { QUEUE_NAME };
