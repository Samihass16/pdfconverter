import express from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { env } from './config/env.js';
import apiRoutes from './routes/apiRoutes.js';
import { apiRateLimiter } from './middleware/rateLimiter.js';
import { errorHandler } from './middleware/errorHandler.js';
import { getHealth } from './controllers/jobsController.js';
import { jobStore } from './services/jobStore.js';
import { storageService } from './services/storageService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distPath = path.resolve(__dirname, '../../frontend/dist');

const app = express();
app.set('trust proxy', 1);

const allowedOrigins = env.frontendUrl
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, cb) {
      if (!origin) return cb(null, true);
      if (!env.isProd && (origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:'))) {
        return cb(null, true);
      }
      if (allowedOrigins.includes(origin)) return cb(null, true);
      return cb(new Error('Origin not allowed by CORS policy.'));
    },
    exposedHeaders: ['X-Slide-Count', 'X-Converted-Count', 'Content-Disposition'],
  })
);

// Basic security headers
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use(express.json({ limit: '2mb' }));

app.get('/health', getHealth);
app.use('/api', apiRateLimiter, apiRoutes);
app.use(errorHandler);

if (fs.existsSync(distPath)) {
  app.use(express.static(distPath));
  app.get('*', (req, res) => {
    if (req.path.startsWith('/api')) {
      return res.status(404).json({ error: 'API route not found.' });
    }
    return res.sendFile(path.join(distPath, 'index.html'));
  });
}

// Periodic cleanup of expired temporary local uploads/jobs (60 min default)
setInterval(async () => {
  await jobStore.cleanupExpiredLocalJobs();
  await storageService.cleanupExpiredLocalObjects();
}, 5 * 60 * 1000).unref();

export function startServer(port = env.port) {
  return app.listen(port, () => {
    console.log(
      `PDF Converter API listening on http://localhost:${port} (storage=${storageService.mode()}, env=${env.nodeEnv})`
    );
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  startServer();
}

export { app };
export default app;
