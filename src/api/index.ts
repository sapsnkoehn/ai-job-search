/**
 * API Router
 * Main API entry point that mounts all route modules
 */

import { Hono } from 'hono';
import { authRoutes } from './routes/auth.routes';
import { jobsRoutes } from './routes/jobs.routes';
import { listingsRoutes } from './routes/listings.routes';
import { searchesRoutes } from './routes/searches.routes';
import { settingsRoutes } from './routes/settings.routes';
import { usersRoutes } from './routes/users.routes';

/**
 * Create the main API router
 */
const api = new Hono();

// ============================================================================
// Mount Route Modules
// ============================================================================

// Authentication routes - /api/auth/*
api.route('/auth', authRoutes);

// User settings routes - /api/settings/* (must be before /users to avoid admin middleware)
api.route('/settings', settingsRoutes);

// User management routes (admin only) - /api/users/*
api.route('/users', usersRoutes);

// Job listings routes - /api/listings/*
api.route('/listings', listingsRoutes);

// Saved searches routes - /api/searches/*
api.route('/searches', searchesRoutes);

// Job queue status routes - /api/jobs/*
api.route('/jobs', jobsRoutes);

// ============================================================================
// API Health Check
// ============================================================================

api.get('/health', (c) => {
  return c.json({
    status: 'ok',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
  });
});

export { api };
export default api;
