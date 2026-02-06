/**
 * Test Auth Helpers
 * Utilities for testing authentication and authorization
 */

import { Database } from 'bun:sqlite';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import * as schema from '../../src/db/schema';
import type { TestDb } from './db';

// ============================================================================
// Types
// ============================================================================

export interface TestUserContext {
  user: typeof schema.users.$inferSelect;
  session: typeof schema.sessions.$inferSelect;
  token: string;
}

export interface TestUserCredentials {
  email: string;
  password: string;
  passwordHash: string;
}

// ============================================================================
// Password Utilities
// ============================================================================

/**
 * A pre-computed hash for 'password123' using Argon2id
 * This avoids slow password hashing during tests
 */
export const TEST_PASSWORD = 'password123';
export const TEST_PASSWORD_HASH = '$argon2id$v=19$m=19456,t=2,p=1$mock-salt$mock-hash-value';

/**
 * Generate test credentials
 */
export function generateTestCredentials(emailPrefix = 'test'): TestUserCredentials {
  const timestamp = Date.now();
  return {
    email: `${emailPrefix}-${timestamp}@example.com`,
    password: TEST_PASSWORD,
    passwordHash: TEST_PASSWORD_HASH,
  };
}

// ============================================================================
// User Creation
// ============================================================================

/**
 * Create a test user and session
 * Returns user, session, and token for use in authenticated requests
 */
export async function createTestUser(
  db: TestDb,
  overrides: Partial<typeof schema.users.$inferInsert> = {}
): Promise<TestUserContext> {
  const credentials = generateTestCredentials();
  const userId = `user_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;

  // Create user
  const [user] = await db
    .insert(schema.users)
    .values({
      id: userId,
      email: credentials.email,
      passwordHash: credentials.passwordHash,
      role: 'user',
      displayName: 'Test User',
      isActive: true,
      emailVerified: false,
      ...overrides,
    })
    .returning();

  // Create session
  const sessionId = `session_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
  const expiresAtTimestamp = Math.floor((Date.now() + 30 * 24 * 60 * 60 * 1000) / 1000); // 30 days in epoch seconds
  const [session] = await db
    .insert(schema.sessions)
    .values({
      id: sessionId,
      userId: user.id,
      expiresAt: expiresAtTimestamp,
    })
    .returning();

  return {
    user,
    session,
    token: session.id,
  };
}

/**
 * Create a test admin user
 */
export async function createTestAdmin(
  db: TestDb,
  overrides: Partial<typeof schema.users.$inferInsert> = {}
): Promise<TestUserContext> {
  return createTestUser(db, {
    role: 'admin',
    displayName: 'Test Admin',
    ...overrides,
  });
}

/**
 * Create multiple test users
 */
export async function createTestUsers(db: TestDb, count: number): Promise<TestUserContext[]> {
  const users: TestUserContext[] = [];

  for (let i = 0; i < count; i++) {
    const user = await createTestUser(db, {
      displayName: `Test User ${i + 1}`,
    });
    users.push(user);
  }

  return users;
}

// ============================================================================
// Session Management
// ============================================================================

/**
 * Create a session for an existing user
 */
export async function createSessionForUser(
  db: TestDb,
  userId: string,
  options: { expiresInDays?: number; expired?: boolean } = {}
): Promise<typeof schema.sessions.$inferSelect> {
  const { expiresInDays = 30, expired = false } = options;

  const expiresAt = expired
    ? Math.floor((Date.now() - 24 * 60 * 60 * 1000) / 1000) // Expired yesterday (epoch seconds)
    : Math.floor((Date.now() + expiresInDays * 24 * 60 * 60 * 1000) / 1000); // Future (epoch seconds)

  const sessionId = `session_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;

  const [session] = await db
    .insert(schema.sessions)
    .values({
      id: sessionId,
      userId,
      expiresAt,
    })
    .returning();

  return session;
}

/**
 * Generate an expired session token (for testing invalid auth)
 */
export function generateExpiredToken(): string {
  return `expired_session_${Date.now()}`;
}

/**
 * Generate an invalid session token
 */
export function generateInvalidToken(): string {
  return `invalid_session_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
}

// ============================================================================
// Auth Headers
// ============================================================================

/**
 * Create authorization headers with Bearer token
 */
export function createAuthHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

/**
 * Create headers without authorization
 */
export function createUnauthHeaders(): Record<string, string> {
  return {
    'Content-Type': 'application/json',
  };
}

/**
 * Create headers with invalid authorization
 */
export function createInvalidAuthHeaders(): Record<string, string> {
  return {
    Authorization: `Bearer ${generateInvalidToken()}`,
    'Content-Type': 'application/json',
  };
}

// ============================================================================
// Request Helpers
// ============================================================================

/**
 * Create a mock authenticated request context
 */
export function createMockAuthContext(userContext: TestUserContext) {
  return {
    userId: userContext.user.id,
    user: userContext.user,
    session: userContext.session,
  };
}

/**
 * Parse the Set-Cookie header to extract session cookie
 */
export function parseSessionCookie(setCookieHeader: string | null): string | null {
  if (!setCookieHeader) return null;

  const match = setCookieHeader.match(/session=([^;]+)/);
  return match ? match[1] : null;
}

// ============================================================================
// Verification Helpers
// ============================================================================

/**
 * Verify that a token is valid (exists in sessions table)
 */
export async function verifyTokenValid(db: TestDb, token: string): Promise<boolean> {
  const sessions = await db.select().from(schema.sessions).where(
    // Using Drizzle's eq for type safety
    require('drizzle-orm').eq(schema.sessions.id, token)
  );

  if (sessions.length === 0) return false;

  const session = sessions[0];
  const nowInSeconds = Math.floor(Date.now() / 1000);
  return session.expiresAt > nowInSeconds;
}

/**
 * Get user from session token
 */
export async function getUserFromToken(
  db: TestDb,
  token: string
): Promise<typeof schema.users.$inferSelect | null> {
  const { eq } = require('drizzle-orm');

  const sessions = await db.select().from(schema.sessions).where(eq(schema.sessions.id, token));

  if (sessions.length === 0) return null;

  const users = await db.select().from(schema.users).where(eq(schema.users.id, sessions[0].userId));

  return users[0] || null;
}

// ============================================================================
// Mock Functions
// ============================================================================

/**
 * Mock the Lucia auth validate function
 * Useful for bypassing actual auth in unit tests
 */
export function createMockLucia(userContext: TestUserContext | null) {
  return {
    validateSession: async (sessionId: string) => {
      if (!userContext || sessionId !== userContext.token) {
        return { session: null, user: null };
      }
      return {
        session: {
          id: userContext.session.id,
          userId: userContext.user.id,
          expiresAt: userContext.session.expiresAt,
          fresh: false,
        },
        user: {
          id: userContext.user.id,
          email: userContext.user.email,
          role: userContext.user.role,
          displayName: userContext.user.displayName,
          isActive: userContext.user.isActive,
          emailVerified: userContext.user.emailVerified,
        },
      };
    },
    createSession: async (userId: string, _attributes: object) => {
      const sessionId = `mock_session_${Date.now()}`;
      return {
        id: sessionId,
        userId,
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        fresh: true,
      };
    },
    createSessionCookie: (sessionId: string) => ({
      serialize: () => `session=${sessionId}; Path=/; HttpOnly; SameSite=Lax`,
    }),
    createBlankSessionCookie: () => ({
      serialize: () => 'session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0',
    }),
    invalidateSession: async (_sessionId: string) => {},
    invalidateUserSessions: async (_userId: string) => {},
    readSessionCookie: (cookieHeader: string) => {
      const match = cookieHeader.match(/session=([^;]+)/);
      return match ? match[1] : null;
    },
  };
}
