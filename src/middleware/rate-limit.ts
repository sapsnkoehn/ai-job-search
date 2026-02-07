/**
 * Rate Limiting Middleware
 * Simple in-memory rate limiter
 */

import type { MiddlewareHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { config } from '../config';

/**
 * Rate limit configuration options
 */
export interface RateLimitOptions {
  /** Maximum number of requests allowed in the window */
  max?: number;
  /** Time window in milliseconds */
  windowMs?: number;
  /** Custom key generator function */
  keyGenerator?: (c: { req: { header: (name: string) => string | undefined } }) => string;
  /** Custom message for rate limit exceeded */
  message?: string;
  /** Skip rate limiting for certain requests */
  skip?: (c: { req: { path: string; method: string } }) => boolean;
}

/**
 * Rate limit entry storing request count and window start
 */
interface RateLimitEntry {
  count: number;
  resetTime: number;
}

/**
 * In-memory store for rate limit data
 */
const rateLimitStore = new Map<string, RateLimitEntry>();

/**
 * Clean up expired entries periodically
 */
function cleanupExpiredEntries(): void {
  const now = Date.now();
  for (const [key, entry] of rateLimitStore) {
    if (now >= entry.resetTime) {
      rateLimitStore.delete(key);
    }
  }
}

// Cleanup interval reference for proper cleanup
let cleanupInterval: ReturnType<typeof setInterval> | null = null;

/**
 * Start the cleanup interval (only once)
 */
function ensureCleanupInterval(): void {
  if (cleanupInterval === null) {
    // Run cleanup every minute
    cleanupInterval = setInterval(cleanupExpiredEntries, 60000);
    // Allow the process to exit even if this interval is running
    if (cleanupInterval.unref) {
      cleanupInterval.unref();
    }
  }
}

/**
 * Stop the cleanup interval (for testing/shutdown)
 */
export function stopRateLimitCleanup(): void {
  if (cleanupInterval !== null) {
    clearInterval(cleanupInterval);
    cleanupInterval = null;
  }
}

/**
 * Clear all rate limit entries (for testing)
 */
export function clearRateLimitStore(): void {
  rateLimitStore.clear();
}

/**
 * Default key generator using IP address
 */
function defaultKeyGenerator(c: {
  req: { header: (name: string) => string | undefined };
}): string {
  // Check various headers for client IP
  const forwardedFor = c.req.header('X-Forwarded-For');
  if (forwardedFor) {
    // Take the first IP in the chain
    return forwardedFor.split(',')[0].trim();
  }

  const realIp = c.req.header('X-Real-IP');
  if (realIp) {
    return realIp;
  }

  // Fallback to a default identifier
  return 'unknown';
}

/**
 * Create a rate limiting middleware
 * @param options - Rate limit configuration
 */
export function createRateLimiter(options: RateLimitOptions = {}): MiddlewareHandler {
  const {
    max = config.RATE_LIMIT_MAX,
    windowMs = config.RATE_LIMIT_WINDOW_MS,
    keyGenerator = defaultKeyGenerator,
    message = 'Too many requests, please try again later',
    skip,
  } = options;

  // Ensure cleanup interval is running
  ensureCleanupInterval();

  return async (c, next) => {
    // Check if we should skip rate limiting
    if (skip?.(c)) {
      await next();
      return;
    }

    const key = keyGenerator(c);
    const now = Date.now();

    let entry = rateLimitStore.get(key);

    // Create new entry or reset if window has passed
    if (!entry || now >= entry.resetTime) {
      entry = {
        count: 0,
        resetTime: now + windowMs,
      };
    }

    // Increment request count
    entry.count++;
    rateLimitStore.set(key, entry);

    // Calculate remaining requests and time
    const remaining = Math.max(0, max - entry.count);
    const resetSeconds = Math.ceil((entry.resetTime - now) / 1000);

    // Set rate limit headers
    c.header('X-RateLimit-Limit', max.toString());
    c.header('X-RateLimit-Remaining', remaining.toString());
    c.header('X-RateLimit-Reset', resetSeconds.toString());

    // Check if limit exceeded
    if (entry.count > max) {
      c.header('Retry-After', resetSeconds.toString());

      throw new HTTPException(429, { message });
    }

    await next();
  };
}

/**
 * Default rate limiter using configuration values
 */
export const rateLimitMiddleware = createRateLimiter();

/**
 * Strict rate limiter for sensitive endpoints (e.g., auth)
 */
export const strictRateLimiter = createRateLimiter({
  max: 10,
  windowMs: 60000, // 1 minute
  message: 'Too many authentication attempts, please try again later',
});

/**
 * Relaxed rate limiter for public endpoints
 */
export const relaxedRateLimiter = createRateLimiter({
  max: 200,
  windowMs: 60000, // 1 minute
});

/**
 * Bulk operation rate limiter - higher limits for batch operations
 * Allows more requests since bulk operations count as single requests
 * but may involve many database operations
 */
export const bulkOperationRateLimiter = createRateLimiter({
  max: 50,
  windowMs: 60000, // 1 minute, 50 bulk operations
  message: 'Too many bulk operations, please try again later',
});
