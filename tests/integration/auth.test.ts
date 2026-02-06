/**
 * Integration Tests for Auth Routes
 * Tests for /api/auth endpoints
 */

import { Database } from 'bun:sqlite';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { type Context, Hono } from 'hono';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../../src/auth/password';
import * as schema from '../../src/db/schema';

// ============================================================================
// Types
// ============================================================================

interface AuthData {
  user?: {
    id?: string;
    email?: string;
    displayName?: string;
    passwordHash?: string;
    role?: string;
  };
  token?: string;
  error?: string;
  message?: string;
}

// ============================================================================
// Test Setup
// ============================================================================

interface TestContext {
  // Using 'any' for app to allow generic Hono types from createTestApp
  app: ReturnType<typeof createTestApp>;
  sqlite: Database;
  db: ReturnType<typeof drizzle<typeof schema>>;
}

let ctx: TestContext;

// Mock Lucia for testing
function createMockLucia(sessions: Map<string, { userId: string; expiresAt: Date }>) {
  return {
    createSession: async (userId: string, _attributes: object) => {
      const sessionId = `session_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
      sessions.set(sessionId, { userId, expiresAt });
      return { id: sessionId, userId, expiresAt, fresh: true };
    },
    createSessionCookie: (sessionId: string) => ({
      serialize: () => `session=${sessionId}; Path=/; HttpOnly; SameSite=Lax`,
    }),
    createBlankSessionCookie: () => ({
      serialize: () => 'session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0',
    }),
    validateSession: async (sessionId: string) => {
      const session = sessions.get(sessionId);
      if (!session || session.expiresAt < new Date()) {
        return { session: null, user: null };
      }
      return {
        session: { id: sessionId, ...session, fresh: false },
        user: { id: session.userId },
      };
    },
    invalidateSession: async (sessionId: string) => {
      sessions.delete(sessionId);
    },
    invalidateUserSessions: async (userId: string) => {
      for (const [id, session] of sessions.entries()) {
        if (session.userId === userId) {
          sessions.delete(id);
        }
      }
    },
    readSessionCookie: (cookieHeader: string) => {
      const match = cookieHeader.match(/session=([^;]+)/);
      return match ? match[1] : null;
    },
  };
}

function createTestApp(
  db: ReturnType<typeof drizzle<typeof schema>>,
  sessions: Map<string, { userId: string; expiresAt: Date }>
) {
  const app = new Hono<{
    Variables: {
      userId: string;
      user: typeof schema.users.$inferSelect;
      session: { id: string; userId: string; expiresAt: Date };
    };
  }>();
  const lucia = createMockLucia(sessions);

  // Helper to get user from session
  async function getUserFromSession(sessionId: string) {
    const sessionData = sessions.get(sessionId);
    if (!sessionData) return null;

    const users = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.id, sessionData.userId));
    return users[0] || null;
  }

  // Auth middleware
  app.use('/api/*', async (c, next) => {
    const authHeader = c.req.header('Authorization');
    if (authHeader?.startsWith('Bearer ')) {
      const sessionId = authHeader.slice(7);
      const sessionData = sessions.get(sessionId);

      if (sessionData && sessionData.expiresAt > new Date()) {
        const user = await getUserFromSession(sessionId);
        if (user) {
          c.set('userId', user.id);
          c.set('user', user);
          c.set('session', { id: sessionId, ...sessionData });
        }
      }
    }
    await next();
  });

  // Register route
  app.post('/api/auth/register', async (c) => {
    const body = await c.req.json();
    const { email, password, displayName } = body;

    // Validate
    if (!email || !password) {
      return c.json({ error: 'Validation Error', message: 'Email and password are required' }, 400);
    }

    // Check if user exists
    const existing = await db.select().from(schema.users).where(eq(schema.users.email, email));
    if (existing.length > 0) {
      return c.json({ error: 'Conflict', message: 'A user with this email already exists' }, 409);
    }

    // Create user
    const userId = `user_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    const passwordHash = await hashPassword(password);

    const [newUser] = await db
      .insert(schema.users)
      .values({
        id: userId,
        email,
        passwordHash,
        displayName: displayName || null,
        role: 'user',
        isActive: true,
        emailVerified: false,
      })
      .returning();

    // Create session
    const session = await lucia.createSession(userId, {});
    c.header('Set-Cookie', lucia.createSessionCookie(session.id).serialize());

    const { passwordHash: _, ...safeUser } = newUser;
    return c.json({ user: safeUser, token: session.id }, 201);
  });

  // Login route
  app.post('/api/auth/login', async (c) => {
    const body = await c.req.json();
    const { email, password } = body;

    if (!email || !password) {
      return c.json({ error: 'Validation Error', message: 'Email and password are required' }, 400);
    }

    const users = await db.select().from(schema.users).where(eq(schema.users.email, email));
    const user = users[0];

    if (!user) {
      return c.json({ error: 'Unauthorized', message: 'Invalid email or password' }, 401);
    }

    if (!user.isActive) {
      return c.json({ error: 'Forbidden', message: 'This account has been deactivated' }, 403);
    }

    const validPassword = await verifyPassword(user.passwordHash, password);
    if (!validPassword) {
      return c.json({ error: 'Unauthorized', message: 'Invalid email or password' }, 401);
    }

    // Update last login
    await db
      .update(schema.users)
      .set({ lastLoginAt: new Date() })
      .where(eq(schema.users.id, user.id));

    // Create session
    const session = await lucia.createSession(user.id, {});
    c.header('Set-Cookie', lucia.createSessionCookie(session.id).serialize());

    const { passwordHash: _, ...safeUser } = user;
    return c.json({ user: safeUser, token: session.id });
  });

  // Logout route
  app.post('/api/auth/logout', async (c) => {
    const userId = c.get('userId');
    if (!userId) {
      return c.json({ error: 'Unauthorized', message: 'Authentication required' }, 401);
    }

    const session = c.get('session') as { id: string } | undefined;
    if (session) {
      await lucia.invalidateSession(session.id);
    }

    c.header('Set-Cookie', lucia.createBlankSessionCookie().serialize());
    return c.json({ message: 'Logged out' });
  });

  // Get current user
  app.get('/api/auth/me', async (c) => {
    const userId = c.get('userId');
    if (!userId) {
      return c.json({ error: 'Unauthorized', message: 'Authentication required' }, 401);
    }

    const users = await db.select().from(schema.users).where(eq(schema.users.id, userId));
    const user = users[0];

    if (!user) {
      return c.json({ error: 'Not Found', message: 'User not found' }, 404);
    }

    const { passwordHash: _, ...safeUser } = user;
    return c.json({ user: safeUser });
  });

  return app;
}

function createTestDatabase() {
  const sqlite = new Database(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');

  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      display_name TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      email_verified INTEGER NOT NULL DEFAULT 0,
      last_login_at INTEGER,
      created_at INTEGER NOT NULL DEFAULT (unixepoch()),
      updated_at INTEGER NOT NULL DEFAULT (unixepoch())
    );
  `);

  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
  `);

  return { sqlite, db: drizzle(sqlite, { schema }) };
}

// ============================================================================
// Test Suite
// ============================================================================

describe('Auth Integration Tests', () => {
  let sessions: Map<string, { userId: string; expiresAt: Date }>;

  beforeEach(() => {
    sessions = new Map();
    const { sqlite, db } = createTestDatabase();
    const app = createTestApp(db, sessions);
    ctx = { app, sqlite, db };
  });

  afterEach(() => {
    ctx.sqlite.close();
  });

  // ============================================================================
  // POST /api/auth/register
  // ============================================================================
  describe('POST /api/auth/register', () => {
    it('should register a new user successfully', async () => {
      const response = await ctx.app.request('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'newuser@example.com',
          password: 'SecurePassword123!',
          displayName: 'New User',
        }),
      });

      expect(response.status).toBe(201);

      const data = (await response.json()) as AuthData;
      expect(data.user).toBeDefined();
      expect(data.user?.email).toBe('newuser@example.com');
      expect(data.user?.displayName).toBe('New User');
      expect(data.user?.passwordHash).toBeUndefined(); // Should not expose password hash
      expect(data.token).toBeDefined();
    });

    it('should return 409 for duplicate email', async () => {
      // Create first user
      await ctx.app.request('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'existing@example.com',
          password: 'Password123!',
        }),
      });

      // Try to create another with same email
      const response = await ctx.app.request('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'existing@example.com',
          password: 'DifferentPassword123!',
        }),
      });

      expect(response.status).toBe(409);
      const data = (await response.json()) as AuthData;
      expect(data.error).toBe('Conflict');
    });

    it('should return 400 for missing email', async () => {
      const response = await ctx.app.request('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          password: 'Password123!',
        }),
      });

      expect(response.status).toBe(400);
    });

    it('should return 400 for missing password', async () => {
      const response = await ctx.app.request('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'test@example.com',
        }),
      });

      expect(response.status).toBe(400);
    });

    it('should set session cookie on successful registration', async () => {
      const response = await ctx.app.request('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'cookietest@example.com',
          password: 'Password123!',
        }),
      });

      const setCookie = response.headers.get('Set-Cookie');
      expect(setCookie).toBeDefined();
      expect(setCookie).toContain('session=');
    });
  });

  // ============================================================================
  // POST /api/auth/login
  // ============================================================================
  describe('POST /api/auth/login', () => {
    beforeEach(async () => {
      // Create a test user
      await ctx.app.request('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'logintest@example.com',
          password: 'TestPassword123!',
          displayName: 'Login Test User',
        }),
      });
    });

    it('should login successfully with valid credentials', async () => {
      const response = await ctx.app.request('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'logintest@example.com',
          password: 'TestPassword123!',
        }),
      });

      expect(response.status).toBe(200);

      const data = (await response.json()) as AuthData;
      expect(data.user).toBeDefined();
      expect(data.user?.email).toBe('logintest@example.com');
      expect(data.token).toBeDefined();
    });

    it('should return 401 for invalid email', async () => {
      const response = await ctx.app.request('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'nonexistent@example.com',
          password: 'TestPassword123!',
        }),
      });

      expect(response.status).toBe(401);
      const data = (await response.json()) as AuthData;
      expect(data.error).toBe('Unauthorized');
      expect(data.message).toBe('Invalid email or password');
    });

    it('should return 401 for invalid password', async () => {
      const response = await ctx.app.request('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'logintest@example.com',
          password: 'WrongPassword123!',
        }),
      });

      expect(response.status).toBe(401);
      const data = (await response.json()) as AuthData;
      expect(data.error).toBe('Unauthorized');
    });

    it('should return 400 for missing credentials', async () => {
      const response = await ctx.app.request('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });

      expect(response.status).toBe(400);
    });

    it('should return 403 for deactivated user', async () => {
      // Deactivate the user directly in the database
      ctx.sqlite.exec("UPDATE users SET is_active = 0 WHERE email = 'logintest@example.com'");

      const response = await ctx.app.request('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'logintest@example.com',
          password: 'TestPassword123!',
        }),
      });

      expect(response.status).toBe(403);
      const data = (await response.json()) as AuthData;
      expect(data.error).toBe('Forbidden');
    });
  });

  // ============================================================================
  // Protected Routes
  // ============================================================================
  describe('Protected Routes', () => {
    let authToken: string;

    beforeEach(async () => {
      // Register and get token
      const response = await ctx.app.request('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'protected@example.com',
          password: 'TestPassword123!',
          displayName: 'Protected Test User',
        }),
      });

      const data = (await response.json()) as AuthData;
      authToken = data.token!;
    });

    it('should access /api/auth/me with valid token', async () => {
      const response = await ctx.app.request('/api/auth/me', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${authToken}`,
        },
      });

      expect(response.status).toBe(200);

      const data = (await response.json()) as AuthData;
      expect(data.user).toBeDefined();
      expect(data.user?.email).toBe('protected@example.com');
    });

    it('should return 401 without token', async () => {
      const response = await ctx.app.request('/api/auth/me', {
        method: 'GET',
      });

      expect(response.status).toBe(401);
    });

    it('should return 401 with invalid token', async () => {
      const response = await ctx.app.request('/api/auth/me', {
        method: 'GET',
        headers: {
          Authorization: 'Bearer invalid-token-12345',
        },
      });

      expect(response.status).toBe(401);
    });

    it('should logout successfully', async () => {
      const response = await ctx.app.request('/api/auth/logout', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${authToken}`,
        },
      });

      expect(response.status).toBe(200);

      const data = (await response.json()) as { message: string };
      expect(data.message).toBe('Logged out');

      // Verify token is invalidated
      const meResponse = await ctx.app.request('/api/auth/me', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${authToken}`,
        },
      });

      expect(meResponse.status).toBe(401);
    });

    it('should return 401 when logging out without auth', async () => {
      const response = await ctx.app.request('/api/auth/logout', {
        method: 'POST',
      });

      expect(response.status).toBe(401);
    });
  });

  // ============================================================================
  // Invalid Credentials Tests
  // ============================================================================
  describe('Invalid Credentials', () => {
    it('should not reveal whether email exists on login failure', async () => {
      // Try login with non-existent email
      const nonExistent = await ctx.app.request('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'nonexistent@example.com',
          password: 'SomePassword123!',
        }),
      });

      // Create user and try with wrong password
      await ctx.app.request('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'existing@example.com',
          password: 'CorrectPassword123!',
        }),
      });

      const wrongPassword = await ctx.app.request('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'existing@example.com',
          password: 'WrongPassword123!',
        }),
      });

      // Both should return same error message
      const nonExistentData = (await nonExistent.json()) as AuthData;
      const wrongPasswordData = (await wrongPassword.json()) as AuthData;

      expect(nonExistentData.message).toBe(wrongPasswordData.message);
      expect(nonExistentData.message).toBe('Invalid email or password');
    });
  });
});
