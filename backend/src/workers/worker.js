import { Worker } from 'bullmq';
import { env, isRedisConfigured } from '../config/env.js';
import { getRedisConnection, jobStore } from '../services/jobStore.js';
import { storageService } from '../services/storageService.js';
import { executeJob, QUEUE_NAME } from '../queues/pdfQueue.js';

if (!isRedisConfigured()) {
  console.log('[worker] REDIS_URL is not configured. Waiting in local cleanup-only mode.');
} else {
  const worker = new Worker(
    QUEUE_NAME,
    async (bullJob) => {
      await executeJob(bullJob.data.jobId);
    },
    {
      connection: getRedisConnection(),
      concurrency: env.workerConcurrency,
    }
  );

  worker.on('completed', (job) => {
    console.log(`[worker] Completed job ${job.id}`);
  });

  worker.on('failed', (job, err) => {
    console.error(`[worker] Failed job ${job?.id}: ${err?.message}`);
  });

  console.log(`[worker] BullMQ worker listening on "${QUEUE_NAME}" (concurrency=${env.workerConcurrency})`);
}

setInterval(async () => {
  await jobStore.cleanupExpiredLocalJobs();
  await storageService.cleanupExpiredLocalObjects();
}, 5 * 60 * 1000).unref();
