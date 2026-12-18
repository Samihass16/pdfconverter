import Redis from 'ioredis';
import fs from 'fs/promises';
import path from 'path';
import { env, isRedisConfigured } from '../config/env.js';
import { storageService } from './storageService.js';

let redisClient = null;

export function getRedisConnection() {
  if (!isRedisConfigured()) return null;
  if (!redisClient) {
    redisClient = new Redis(env.redisUrl, {
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
    });
  }
  return redisClient;
}

const LOCAL_JOB_DIR = path.join(env.tempDir, 'meta');
const memoryJobs = new Map();
const memoryUploads = new Map();

async function persistLocalJob(job) {
  memoryJobs.set(job.id, job);
  await fs.mkdir(LOCAL_JOB_DIR, { recursive: true });
  await fs.writeFile(path.join(LOCAL_JOB_DIR, `${job.id}.json`), JSON.stringify(job));
}

async function readLocalJob(id) {
  if (memoryJobs.has(id)) return memoryJobs.get(id);
  try {
    const raw = await fs.readFile(path.join(LOCAL_JOB_DIR, `${id}.json`), 'utf8');
    const parsed = JSON.parse(raw);
    memoryJobs.set(id, parsed);
    return parsed;
  } catch {
    return null;
  }
}

export const jobStore = {
  async saveUploadRecord(record) {
    const redis = getRedisConnection();
    const ttlSec = Math.max(300, Math.ceil(env.fileRetentionMs / 1000));
    if (redis) {
      await redis.setex(`upload:${record.uploadId}`, ttlSec, JSON.stringify(record));
      return;
    }
    memoryUploads.set(record.uploadId, record);
    await fs.mkdir(LOCAL_JOB_DIR, { recursive: true });
    await fs.writeFile(path.join(LOCAL_JOB_DIR, `upload-${record.uploadId}.json`), JSON.stringify(record));
  },

  async getUploadRecord(uploadId) {
    const redis = getRedisConnection();
    if (redis) {
      const raw = await redis.get(`upload:${uploadId}`);
      return raw ? JSON.parse(raw) : null;
    }
    if (memoryUploads.has(uploadId)) return memoryUploads.get(uploadId);
    try {
      const raw = await fs.readFile(path.join(LOCAL_JOB_DIR, `upload-${uploadId}.json`), 'utf8');
      const parsed = JSON.parse(raw);
      memoryUploads.set(uploadId, parsed);
      return parsed;
    } catch {
      return null;
    }
  },

  async createJob(job) {
    const redis = getRedisConnection();
    const ttlSec = Math.max(300, Math.ceil(env.fileRetentionMs / 1000));
    if (redis) {
      await redis.setex(`job:${job.id}`, ttlSec, JSON.stringify(job));
      return job;
    }
    await persistLocalJob(job);
    return job;
  },

  async getJob(id) {
    const redis = getRedisConnection();
    if (redis) {
      const raw = await redis.get(`job:${id}`);
      return raw ? JSON.parse(raw) : null;
    }
    const job = await readLocalJob(id);
    if (job && job.expiresAt && Date.now() > job.expiresAt) {
      await this.deleteJob(id);
      return null;
    }
    return job;
  },

  async updateJob(id, patch) {
    const existing = await this.getJob(id);
    if (!existing) return null;
    const updated = { ...existing, ...patch, updatedAt: Date.now() };
    const redis = getRedisConnection();
    if (redis) {
      const ttlSec = Math.max(60, Math.ceil((updated.expiresAt - Date.now()) / 1000));
      await redis.setex(`job:${id}`, ttlSec, JSON.stringify(updated));
      return updated;
    }
    await persistLocalJob(updated);
    return updated;
  },

  async deleteJob(id) {
    const job = await readLocalJob(id).catch(() => null);
    if (job) {
      await storageService.deleteObject(job.inputKey);
      await storageService.deleteObject(job.outputKey);
    }
    const redis = getRedisConnection();
    if (redis) {
      const raw = await redis.get(`job:${id}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        await storageService.deleteObject(parsed.inputKey);
        await storageService.deleteObject(parsed.outputKey);
      }
      await redis.del(`job:${id}`);
    }
    memoryJobs.delete(id);
    await fs.rm(path.join(LOCAL_JOB_DIR, `${id}.json`), { force: true }).catch(() => {});
  },

  async cleanupExpiredLocalJobs() {
    const now = Date.now();
    let count = 0;
    try {
      const files = await fs.readdir(LOCAL_JOB_DIR);
      for (const f of files) {
        if (!f.endsWith('.json')) continue;
        const full = path.join(LOCAL_JOB_DIR, f);
        try {
          const data = JSON.parse(await fs.readFile(full, 'utf8'));
          if (data.expiresAt && now > data.expiresAt) {
            if (data.id) await this.deleteJob(data.id);
            else await fs.rm(full, { force: true });
            count++;
          }
        } catch {
          // ignore malformed meta
        }
      }
    } catch {
      // meta dir may not exist yet
    }
    return count;
  },
};
