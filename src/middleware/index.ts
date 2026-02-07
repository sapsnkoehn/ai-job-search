/**
 * Middleware Index
 * Re-exports all middleware functions
 */

// CORS
export { corsMiddleware } from './cors';

// Logger
export { loggerMiddleware, setLoggerEnabled } from './logger';

// Error Handler
export { errorHandler } from './error-handler';

// Security Headers
export { securityHeadersMiddleware } from './security-headers';

// Authentication
export {
  authMiddleware,
  optionalAuthMiddleware,
  adminMiddleware,
  type AuthVariables,
} from './auth';

// Rate Limiting
export {
  rateLimitMiddleware,
  strictRateLimiter,
  relaxedRateLimiter,
  bulkOperationRateLimiter,
  createRateLimiter,
  stopRateLimitCleanup,
  clearRateLimitStore,
  type RateLimitOptions,
} from './rate-limit';
