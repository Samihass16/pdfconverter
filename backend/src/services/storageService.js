import fs from 'fs/promises';
import path from 'path';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env, isR2Configured } from '../config/env.js';

let s3Client = null;
function getR2Client() {
  if (!isR2Configured()) return null;
  if (!s3Client) {
    s3Client = new S3Client({
      region: 'auto',
      endpoint: `https://${env.r2.accountId}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: env.r2.accessKeyId,
        secretAccessKey: env.r2.secretAccessKey,
      },
      // Avoid forcing empty CRC32 checksum headers into browser presigned PUT URLs
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
  }
  return s3Client;
}

const LOCAL_STORAGE_ROOT = path.join(env.tempDir, 'storage');

async function ensureLocalKeyPath(key) {
  const safeKey = key.replace(/\.\./g, '_').replace(/^\/+/, '');
  const fullPath = path.join(LOCAL_STORAGE_ROOT, safeKey);
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  return fullPath;
}

export const storageService = {
  mode() {
    return isR2Configured() ? 'r2' : 'local-temp';
  },

  async createPresignedUpload(key, contentType = 'application/octet-stream') {
    const client = getR2Client();
    if (!client) return null;
    const cmd = new PutObjectCommand({
      Bucket: env.r2.bucketName,
      Key: key,
      ContentType: contentType,
    });
    return await getSignedUrl(client, cmd, { expiresIn: 900 });
  },

  async createPresignedDownload(key, filename, expiresInSec = 900) {
    const client = getR2Client();
    if (!client) return null;
    const cmd = new GetObjectCommand({
      Bucket: env.r2.bucketName,
      Key: key,
      ResponseContentDisposition: `attachment; filename="${encodeURIComponent(filename)}"`,
    });
    return await getSignedUrl(client, cmd, { expiresIn: expiresInSec });
  },

  async putObject(key, buffer, contentType = 'application/octet-stream') {
    const client = getR2Client();
    if (client) {
      await client.send(
        new PutObjectCommand({
          Bucket: env.r2.bucketName,
          Key: key,
          Body: buffer,
          ContentType: contentType,
        })
      );
      return;
    }
    const target = await ensureLocalKeyPath(key);
    await fs.writeFile(target, buffer);
  },

  async getObjectBuffer(key) {
    const client = getR2Client();
    if (client) {
      const resp = await client.send(
        new GetObjectCommand({
          Bucket: env.r2.bucketName,
          Key: key,
        })
      );
      const chunks = [];
      for await (const chunk of resp.Body) {
        chunks.push(Buffer.from(chunk));
      }
      return Buffer.concat(chunks);
    }
    const target = await ensureLocalKeyPath(key);
    return await fs.readFile(target);
  },

  async deleteObject(key) {
    if (!key) return;
    const client = getR2Client();
    if (client) {
      try {
        await client.send(
          new DeleteObjectCommand({
            Bucket: env.r2.bucketName,
            Key: key,
          })
        );
      } catch {
        // ignore missing keys on cleanup
      }
      return;
    }
    try {
      const target = await ensureLocalKeyPath(key);
      await fs.rm(target, { force: true });
    } catch {
      // ignore missing files
    }
  },

  async cleanupExpiredLocalObjects() {
    if (isR2Configured()) return 0;
    let removed = 0;
    const cutoff = Date.now() - env.fileRetentionMs;
    async function walk(dir) {
      let entries = [];
      try {
        entries = await fs.readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          await walk(full);
        } else {
          try {
            const st = await fs.stat(full);
            if (st.mtimeMs < cutoff) {
              await fs.rm(full, { force: true });
              removed++;
            }
          } catch {
            // ignore race
          }
        }
      }
    }
    await walk(LOCAL_STORAGE_ROOT);
    return removed;
  },
};
