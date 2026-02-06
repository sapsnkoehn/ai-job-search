/**
 * Security Headers Middleware
 * Adds security-related HTTP headers to all responses
 */

import type { MiddlewareHandler } from 'hono';
import { isProd } from '../config';

/**
 * Security headers middleware
 * Adds important security headers to protect against common attacks
 */
export const securityHeadersMiddleware: MiddlewareHandler = async (c, next) => {
  await next();

  // X-Content-Type-Options: Prevents MIME type sniffing
  c.header('X-Content-Type-Options', 'nosniff');

  // X-Frame-Options: Prevents clickjacking attacks
  c.header('X-Frame-Options', 'DENY');

  // X-XSS-Protection: Legacy XSS protection (for older browsers)
  c.header('X-XSS-Protection', '1; mode=block');

  // Referrer-Policy: Controls how much referrer information is shared
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');

  // Permissions-Policy: Restrict browser features
  c.header(
    'Permissions-Policy',
    'accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()'
  );

  // Content-Security-Policy: Only in production, and only for API responses
  // Note: Frontend should set its own CSP via meta tags or server config
  if (isProd) {
    c.header('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  }

  // Strict-Transport-Security: Force HTTPS (only in production)
  if (isProd) {
    c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  // Cache-Control: Prevent caching of sensitive API responses
  // Individual routes can override this if needed
  if (!c.res.headers.has('Cache-Control')) {
    c.header('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  }
};
