/**
 * Lucia Authentication Setup
 * Configures Lucia with Drizzle adapter for session management
 */

import { DrizzleSQLiteAdapter } from '@lucia-auth/adapter-drizzle';
import { Lucia, TimeSpan } from 'lucia';
import { config, isDev } from '../config';
import { db } from '../db';
import { sessions, users } from '../db/schema';

/**
 * Drizzle adapter for Lucia
 * Connects Lucia to our SQLite database via Drizzle ORM
 */
const adapter = new DrizzleSQLiteAdapter(db, sessions, users);

/**
 * Lucia authentication instance
 * Handles session creation, validation, and invalidation
 *
 * Security Configuration:
 * - HttpOnly: Set to true by default by Lucia (prevents XSS cookie theft)
 * - Secure: Only send over HTTPS in production
 * - SameSite: Lax provides CSRF protection while allowing navigation
 * - Session expiry: 30 days with automatic refresh
 */
export const lucia = new Lucia(adapter, {
  sessionExpiresIn: new TimeSpan(30, 'd'), // 30 days
  sessionCookie: {
    name: 'session',
    expires: false, // Session cookies - browser determines expiry
    attributes: {
      // Note: Lucia sets httpOnly to true by default for security
      secure: !isDev, // Only require HTTPS in production
      sameSite: 'lax', // CSRF protection while allowing navigation
      path: '/', // Cookie available for entire site
    },
  },
  getUserAttributes: (attributes) => {
    return {
      email: attributes.email,
      role: attributes.role,
      displayName: attributes.displayName,
      isActive: attributes.isActive,
      emailVerified: attributes.emailVerified,
    };
  },
});

/**
 * TypeScript type declarations for Lucia
 * Extends Lucia's types with our custom attributes
 */
declare module 'lucia' {
  interface Register {
    Lucia: typeof lucia;
    DatabaseUserAttributes: DatabaseUserAttributes;
  }
}

/**
 * Database user attributes that Lucia will include in user objects
 */
interface DatabaseUserAttributes {
  email: string;
  role: 'user' | 'admin';
  displayName: string | null;
  isActive: boolean;
  emailVerified: boolean;
}
