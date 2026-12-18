import { env } from '../config/env.js';

/**
 * Optional authentication hook designed for future Supabase Auth integration.
 * Visitors can always process PDFs without registering.
 */
export function optionalAuth(req, _res, next) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ') && env.supabaseUrl && env.supabaseAnonKey) {
    req.authContext = {
      hasToken: true,
      // Future: verify JWT via Supabase getUser(token)
    };
  } else {
    req.authContext = { hasToken: false };
  }
  next();
}
