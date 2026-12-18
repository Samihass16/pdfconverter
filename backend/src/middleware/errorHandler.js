import { env } from '../config/env.js';

export function errorHandler(err, _req, res, _next) {
  if (!err) return res.status(500).json({ error: 'Unexpected server error.' });

  if (err.code === 'LIMIT_FILE_SIZE' || err.type === 'entity.too.large') {
    return res.status(413).json({
      error: `File exceeds the maximum upload limit of ${env.maxFileSizeMb} MB.`,
    });
  }

  const status = err.statusCode || err.status || 500;
  return res.status(status).json({
    error: status >= 500 ? 'Internal processing error.' : err.message,
  });
}
