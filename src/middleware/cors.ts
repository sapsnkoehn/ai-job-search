/**
 * CORS Middleware
 * Configures Cross-Origin Resource Sharing for the API
 */

import { cors } from 'hono/cors';
import { config, isDev } from '../config';

/**
 * Get allowed origins from environment or use defaults
 * Uses a strict allowlist approach for security
 */
function getAllowedOrigins(): string[] {
  // In development, allow Vite dev server
  if (isDev) {
    return ['http://localhost:5173', 'http://127.0.0.1:5173'];
  }

  // In production, check for CORS_ORIGINS environment variable
  const corsOrigins = process.env.CORS_ORIGINS;
  if (corsOrigins) {
    // Parse and validate origins - only allow https in production
    return corsOrigins
      .split(',')
      .map((origin) => origin.trim())
      .filter((origin) => {
        try {
          const url = new URL(origin);
          // In production, only allow https origins
          if (url.protocol !== 'https:') {
            console.warn(`[CORS] Rejecting non-HTTPS origin: ${origin}`);
            return false;
          }
          return true;
        } catch {
          console.warn(`[CORS] Invalid origin URL: ${origin}`);
          return false;
        }
      });
  }

  // Default: same-origin only (empty array = reject all cross-origin)
  // In production, this should be configured via CORS_ORIGINS env var
  console.warn(
    '[CORS] No CORS_ORIGINS configured for production. Cross-origin requests will be rejected.'
  );
  return [];
}

/**
 * CORS middleware configuration
 * Allows requests from the frontend development server
 */
export const corsMiddleware = cors({
  origin: getAllowedOrigins(),
  allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
  exposeHeaders: [
    'X-Total-Count',
    'X-Page',
    'X-Per-Page',
    'X-RateLimit-Limit',
    'X-RateLimit-Remaining',
    'X-RateLimit-Reset',
  ],
  credentials: true,
  maxAge: 86400, // 24 hours
});
