/**
 * Hono Server
 * Main server configuration with middleware and routes
 */

import { Hono } from 'hono';
import { api } from './api';
import { config, isDev } from './config';
import {
  corsMiddleware,
  errorHandler,
  loggerMiddleware,
  rateLimitMiddleware,
  securityHeadersMiddleware,
} from './middleware';

/**
 * Create and configure the Hono application
 */
const app = new Hono();

// ============================================================================
// Global Middleware
// ============================================================================

// Security headers - always apply first
app.use('*', securityHeadersMiddleware);

// CORS - allow cross-origin requests from frontend
app.use('*', corsMiddleware);

// Request logging
app.use('*', loggerMiddleware);

// Rate limiting
app.use('*', rateLimitMiddleware);

// Global error handler
app.onError(errorHandler);

// ============================================================================
// Health Check Endpoint
// ============================================================================

app.get('/health', (c) => {
  return c.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    environment: config.NODE_ENV,
  });
});

// ============================================================================
// API Routes
// ============================================================================

// Mount API router at /api
// Includes:
// - /api/auth - Authentication routes (register, login, logout, me, change-password)
// - /api/users - User management routes (admin only)
// - /api/listings - Job listing routes (placeholder)
// - /api/searches - Saved search routes (placeholder)
// - /api/health - API health check

app.route('/api', api);

// ============================================================================
// 404 Handler
// ============================================================================

app.notFound((c) => {
  return c.json(
    {
      error: 'Not Found',
      message: `Route ${c.req.method} ${c.req.path} not found`,
      statusCode: 404,
    },
    404
  );
});

// ============================================================================
// Export
// ============================================================================

export { app };
export default app;
