/**
 * Error Handler Middleware
 * Global error handling for the API
 *
 * Security considerations:
 * - Never expose stack traces to users in production
 * - Sanitize error messages to prevent information leakage
 * - Log detailed errors server-side for debugging
 */

import type { ErrorHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { isDev } from '../config';
import type { ApiError } from '../types';

/**
 * Zod error shape
 */
interface ZodError {
  name: 'ZodError';
  issues: Array<{ path: (string | number)[]; message: string }>;
}

/**
 * Check if an error is a Zod validation error
 */
function isZodError(err: Error): err is Error & ZodError {
  return err.name === 'ZodError' && 'issues' in err;
}

/**
 * Check if an error is a SQLite constraint error
 */
function isSQLiteConstraintError(err: Error): boolean {
  return (
    err.message?.includes('UNIQUE constraint failed') ||
    err.message?.includes('FOREIGN KEY constraint failed') ||
    err.message?.includes('NOT NULL constraint failed') ||
    err.message?.includes('CHECK constraint failed')
  );
}

/**
 * Check if an error is a database connection error
 */
function isDatabaseError(err: Error): boolean {
  return (
    err.message?.includes('SQLITE_') ||
    err.message?.includes('database is locked') ||
    err.message?.includes('disk I/O error') ||
    err.name === 'LibsqlError'
  );
}

/**
 * Sanitize error message to prevent information leakage
 * Removes potentially sensitive data like file paths, SQL queries, etc.
 */
function sanitizeErrorMessage(message: string): string {
  if (!message) return 'An error occurred';

  // Remove file paths
  let sanitized = message.replace(/\/[^\s]+\.(ts|js|json|sql)/gi, '[path]');

  // Remove potential SQL fragments
  sanitized = sanitized.replace(/SELECT|INSERT|UPDATE|DELETE|FROM|WHERE|JOIN/gi, '[query]');

  // Remove IP addresses
  sanitized = sanitized.replace(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g, '[ip]');

  // Remove potential email addresses in error messages
  sanitized = sanitized.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[email]');

  return sanitized;
}

/**
 * Global error handler middleware
 * Catches all errors and returns consistent JSON error responses
 * Never exposes internal details in production
 */
export const errorHandler: ErrorHandler = (err, c) => {
  // Generate error ID for correlation in logs
  const errorId = Math.random().toString(36).substring(2, 10);

  // Log error with appropriate level (always include errorId for correlation)
  if (err instanceof HTTPException && err.status < 500) {
    console.warn(`[WARN] [${errorId}] ${err.status} ${err.message}`);
  } else {
    // For server errors, log full details server-side
    console.error(`[ERROR] [${errorId}] ${err.message}`, isDev ? err.stack : '');
  }

  // Handle Hono HTTPException
  if (err instanceof HTTPException) {
    const response: ApiError = {
      error: err.message || 'HTTP Error',
      message: err.message,
      statusCode: err.status,
      ...(isDev && err.cause ? { details: { cause: String(err.cause) } } : {}),
    };

    return c.json(response, err.status);
  }

  // Handle validation errors (from Zod)
  if (isZodError(err)) {
    const response: ApiError = {
      error: 'Validation Error',
      message: 'Request validation failed',
      statusCode: 400,
      details: {
        issues: err.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      },
    };

    return c.json(response, 400);
  }

  // Handle SQLite constraint errors (user-friendly messages)
  if (isSQLiteConstraintError(err)) {
    let message = 'A database constraint was violated';

    if (err.message.includes('UNIQUE constraint failed')) {
      message = 'A record with this value already exists';
    } else if (err.message.includes('FOREIGN KEY constraint failed')) {
      message = 'Referenced record does not exist';
    } else if (err.message.includes('NOT NULL constraint failed')) {
      message = 'A required field is missing';
    }

    const response: ApiError = {
      error: 'Conflict',
      message,
      statusCode: 409,
      // Never expose actual constraint details in production
      ...(isDev ? { details: { constraint: err.message } } : {}),
    };

    return c.json(response, 409);
  }

  // Handle database connection/operation errors
  if (isDatabaseError(err)) {
    const response: ApiError = {
      error: 'Service Unavailable',
      message: 'Database operation failed. Please try again later.',
      statusCode: 503,
      // Never expose database internals in production
      ...(isDev ? { details: { dbError: err.message } } : {}),
    };

    return c.json(response, 503);
  }

  // Handle generic errors - NEVER expose internal details in production
  const response: ApiError = {
    error: 'Internal Server Error',
    message: isDev ? sanitizeErrorMessage(err.message) : 'An unexpected error occurred',
    statusCode: 500,
    // Include error ID for support reference (safe to expose)
    ...(isDev ? { details: { stack: err.stack, errorId } } : { details: { errorId } }),
  };

  return c.json(response, 500);
};
