import express from 'express';
import multer from 'multer';
import { env } from '../config/env.js';

export const uploadSingle = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.maxFileSizeBytes,
    files: 1,
  },
}).single('file');

export const rawUploadBody = express.raw({
  type: '*/*',
  limit: env.maxFileSizeBytes,
});
