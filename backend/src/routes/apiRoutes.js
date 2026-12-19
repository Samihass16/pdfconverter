import { Router } from 'express';
import {
  getHealth,
  createUpload,
  receiveLocalUpload,
  createJob,
  getJobStatus,
  downloadJobResult,
  deleteJob,
  createLegacySyncHandler,
} from '../controllers/jobsController.js';
import { uploadSingle, rawUploadBody } from '../middleware/uploadMiddleware.js';
import { jobCreationRateLimiter } from '../middleware/rateLimiter.js';

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const router = Router();

router.get('/health', wrap(getHealth));

// Async Job Pipeline API (login-free, protected by unguessable per-job tokens)
router.post('/uploads/create', jobCreationRateLimiter, wrap(createUpload));
router.put('/uploads/:uploadId', rawUploadBody, wrap(receiveLocalUpload));

router.post('/jobs', jobCreationRateLimiter, (req, res, next) => {
  if (req.is('multipart/form-data')) {
    return uploadSingle(req, res, (err) => (err ? next(err) : wrap(createJob)(req, res, next)));
  }
  return wrap(createJob)(req, res, next);
});

router.get('/jobs/:id', wrap(getJobStatus));
router.get('/jobs/:id/download', wrap(downloadJobResult));
router.delete('/jobs/:id', wrap(deleteJob));

// Backward-compatible direct endpoints
router.post('/convert/docx-to-pdf', jobCreationRateLimiter, uploadSingle, createLegacySyncHandler('word-to-pdf'));
router.post('/convert/pptx-to-pdf', jobCreationRateLimiter, uploadSingle, createLegacySyncHandler('ppt-to-pdf'));
router.post('/convert/zip-to-pdf', jobCreationRateLimiter, uploadSingle, createLegacySyncHandler('zip-to-pdf'));
router.post('/pdf/protect', jobCreationRateLimiter, uploadSingle, createLegacySyncHandler('protect-pdf'));
router.post('/pdf/unlock', jobCreationRateLimiter, uploadSingle, createLegacySyncHandler('unlock-pdf'));

export default router;
