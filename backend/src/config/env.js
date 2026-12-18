import dotenv from 'dotenv';
import path from 'path';
import os from 'os';

dotenv.config();

const parseIntEnv = (val, fallback) => {
  const n = parseInt(val, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  port: parseIntEnv(process.env.PORT, 3001),
  frontendUrl: (process.env.FRONTEND_URL || 'http://localhost:5173').trim(),
  redisUrl: (process.env.REDIS_URL || '').trim(),
  r2: {
    accountId: (process.env.R2_ACCOUNT_ID || '').trim(),
    accessKeyId: (process.env.R2_ACCESS_KEY_ID || '').trim(),
    secretAccessKey: (process.env.R2_SECRET_ACCESS_KEY || '').trim(),
    bucketName: (process.env.R2_BUCKET_NAME || '').trim(),
  },
  maxFileSizeMb: parseIntEnv(process.env.MAX_FILE_SIZE_MB, 25),
  get maxFileSizeBytes() {
    return this.maxFileSizeMb * 1024 * 1024;
  },
  fileRetentionMinutes: parseIntEnv(process.env.FILE_RETENTION_MINUTES, 60),
  get fileRetentionMs() {
    return this.fileRetentionMinutes * 60 * 1000;
  },
  workerConcurrency: parseIntEnv(process.env.WORKER_CONCURRENCY, 2),
  jobTimeoutMs: parseIntEnv(process.env.JOB_TIMEOUT_MS, 120000),
  tempDir: path.join(os.tmpdir(), 'docforge-studio'),
  supabaseUrl: (process.env.SUPABASE_URL || '').trim(),
  supabaseAnonKey: (process.env.SUPABASE_ANON_KEY || '').trim(),
};

export function isR2Configured() {
  return Boolean(
    env.r2.accountId &&
      env.r2.accessKeyId &&
      env.r2.secretAccessKey &&
      env.r2.bucketName
  );
}

export function isRedisConfigured() {
  return Boolean(env.redisUrl);
}
