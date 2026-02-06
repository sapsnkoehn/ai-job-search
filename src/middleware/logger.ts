/**
 * Logger Middleware
 * Logs incoming requests with method, path, and duration
 */

import type { MiddlewareHandler } from 'hono';
import { isTest } from '../config';

/**
 * Format timestamp for logging
 */
function formatTimestamp(): string {
  return new Date().toISOString();
}

/**
 * Format duration in a human-readable format
 */
function formatDuration(ms: number): string {
  if (ms < 1) {
    return `${(ms * 1000).toFixed(0)}μs`;
  }
  if (ms < 1000) {
    return `${ms.toFixed(2)}ms`;
  }
  return `${(ms / 1000).toFixed(2)}s`;
}

/**
 * Get color code for status (for terminal output)
 */
function getStatusColor(status: number): string {
  if (status >= 500) return '\x1b[31m'; // Red
  if (status >= 400) return '\x1b[33m'; // Yellow
  if (status >= 300) return '\x1b[36m'; // Cyan
  if (status >= 200) return '\x1b[32m'; // Green
  return '\x1b[0m'; // Default
}

/**
 * Reset color code
 */
const RESET = '\x1b[0m';

/**
 * Logger enabled flag - disable in tests to reduce noise
 */
let loggerEnabled = !isTest;

/**
 * Enable or disable the logger
 */
export function setLoggerEnabled(enabled: boolean): void {
  loggerEnabled = enabled;
}

/**
 * Logger middleware
 * Logs each request with timestamp, method, path, status, and duration
 */
export const loggerMiddleware: MiddlewareHandler = async (c, next) => {
  const start = performance.now();
  const method = c.req.method;
  const path = c.req.path;

  await next();

  // Skip logging if disabled (e.g., in tests)
  if (!loggerEnabled) return;

  const duration = performance.now() - start;
  const status = c.res.status;
  const statusColor = getStatusColor(status);

  console.log(
    `[${formatTimestamp()}] ${method.padEnd(7)} ${path} ${statusColor}${status}${RESET} ${formatDuration(duration)}`
  );
};
