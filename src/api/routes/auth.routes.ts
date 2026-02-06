/**
 * Authentication Routes
 * Handles user registration, login, logout, and session management
 */

import { zValidator } from '@hono/zod-validator';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { nanoid } from 'nanoid';
import { lucia } from '../../auth/lucia';
import { hashPassword, verifyPassword } from '../../auth/password';
import { db } from '../../db';
import { users } from '../../db/schema/users';
import { type AuthVariables, authMiddleware } from '../../middleware/auth';
import { strictRateLimiter } from '../../middleware/rate-limit';
import {
  changePasswordSchema,
  loginSchema,
  registerSchema,
  updateProfileSchema,
} from '../validators/auth.validators';

/**
 * Auth router
 * All routes are mounted at /api/auth
 */
const authRoutes = new Hono<{ Variables: AuthVariables }>();

/**
 * Helper function to sanitize user data for response
 * Removes sensitive fields like passwordHash
 */
function sanitizeUser(user: typeof users.$inferSelect) {
  const { passwordHash, ...safeUser } = user;
  return safeUser;
}

// ============================================================================
// POST /api/auth/register - Create new user account
// ============================================================================

authRoutes.post('/register', strictRateLimiter, zValidator('json', registerSchema), async (c) => {
  const { email, password, displayName } = c.req.valid('json');

  // Check if user already exists
  const existingUser = await db.query.users.findFirst({
    where: eq(users.email, email),
  });

  if (existingUser) {
    return c.json(
      {
        error: 'Conflict',
        message: 'A user with this email already exists',
        statusCode: 409,
      },
      409
    );
  }

  // Hash password
  const passwordHash = await hashPassword(password);

  // Generate user ID
  const userId = nanoid();

  // Create user
  const [newUser] = await db
    .insert(users)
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
  const sessionCookie = lucia.createSessionCookie(session.id);

  // Set session cookie
  c.header('Set-Cookie', sessionCookie.serialize());

  return c.json(
    {
      user: sanitizeUser(newUser),
      token: session.id,
    },
    201
  );
});

// ============================================================================
// POST /api/auth/login - Authenticate user
// ============================================================================

authRoutes.post('/login', strictRateLimiter, zValidator('json', loginSchema), async (c) => {
  const { email, password } = c.req.valid('json');

  // Find user by email
  const user = await db.query.users.findFirst({
    where: eq(users.email, email),
  });

  if (!user) {
    return c.json(
      {
        error: 'Unauthorized',
        message: 'Invalid email or password',
        statusCode: 401,
      },
      401
    );
  }

  // Check if user is active
  if (!user.isActive) {
    return c.json(
      {
        error: 'Forbidden',
        message: 'This account has been deactivated',
        statusCode: 403,
      },
      403
    );
  }

  // Verify password
  const validPassword = await verifyPassword(user.passwordHash, password);

  if (!validPassword) {
    return c.json(
      {
        error: 'Unauthorized',
        message: 'Invalid email or password',
        statusCode: 401,
      },
      401
    );
  }

  // Update last login timestamp
  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));

  // Create session
  const session = await lucia.createSession(user.id, {});
  const sessionCookie = lucia.createSessionCookie(session.id);

  // Set session cookie
  c.header('Set-Cookie', sessionCookie.serialize());

  return c.json({
    user: sanitizeUser(user),
    token: session.id,
  });
});

// ============================================================================
// POST /api/auth/logout - End session (requires auth)
// ============================================================================

authRoutes.post('/logout', authMiddleware, async (c) => {
  const session = c.get('session');

  // Invalidate the session
  await lucia.invalidateSession(session.id);

  // Clear session cookie
  const blankCookie = lucia.createBlankSessionCookie();
  c.header('Set-Cookie', blankCookie.serialize());

  return c.json({ message: 'Logged out' });
});

// ============================================================================
// GET /api/auth/me - Get current user (requires auth)
// ============================================================================

authRoutes.get('/me', authMiddleware, async (c) => {
  const userId = c.get('userId');

  // Get fresh user data from database
  const user = await db.query.users.findFirst({
    where: eq(users.id, userId),
  });

  if (!user) {
    return c.json(
      {
        error: 'Not Found',
        message: 'User not found',
        statusCode: 404,
      },
      404
    );
  }

  return c.json({ user: sanitizeUser(user) });
});

// ============================================================================
// POST /api/auth/change-password - Change password (requires auth)
// ============================================================================

authRoutes.post(
  '/change-password',
  authMiddleware,
  strictRateLimiter,
  zValidator('json', changePasswordSchema),
  async (c) => {
    const userId = c.get('userId');
    const { currentPassword, newPassword } = c.req.valid('json');

    // Get user from database
    const user = await db.query.users.findFirst({
      where: eq(users.id, userId),
    });

    if (!user) {
      return c.json(
        {
          error: 'Not Found',
          message: 'User not found',
          statusCode: 404,
        },
        404
      );
    }

    // Verify current password
    const validPassword = await verifyPassword(user.passwordHash, currentPassword);

    if (!validPassword) {
      return c.json(
        {
          error: 'Unauthorized',
          message: 'Current password is incorrect',
          statusCode: 401,
        },
        401
      );
    }

    // Hash new password
    const newPasswordHash = await hashPassword(newPassword);

    // Update password
    await db
      .update(users)
      .set({
        passwordHash: newPasswordHash,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId));

    // Invalidate all other sessions for this user (security measure)
    await lucia.invalidateUserSessions(userId);

    // Create new session
    const session = await lucia.createSession(userId, {});
    const sessionCookie = lucia.createSessionCookie(session.id);
    c.header('Set-Cookie', sessionCookie.serialize());

    return c.json({
      message: 'Password changed',
      token: session.id,
    });
  }
);

// ============================================================================
// PATCH /api/auth/profile - Update current user's profile (requires auth)
// ============================================================================

authRoutes.patch('/profile', authMiddleware, zValidator('json', updateProfileSchema), async (c) => {
  const userId = c.get('userId');
  const updates = c.req.valid('json');

  // Get current user from database
  const existingUser = await db.query.users.findFirst({
    where: eq(users.id, userId),
  });

  if (!existingUser) {
    return c.json(
      {
        error: 'Not Found',
        message: 'User not found',
        statusCode: 404,
      },
      404
    );
  }

  // If email is being changed, check for conflicts
  if (updates.email && updates.email !== existingUser.email) {
    const emailConflict = await db.query.users.findFirst({
      where: eq(users.email, updates.email),
    });

    if (emailConflict) {
      return c.json(
        {
          error: 'Conflict',
          message: 'A user with this email already exists',
          statusCode: 409,
        },
        409
      );
    }
  }

  // Prepare update data
  const updateData: Partial<typeof users.$inferInsert> = {
    updatedAt: new Date(),
  };

  if (updates.displayName !== undefined) {
    updateData.displayName = updates.displayName;
  }

  if (updates.email !== undefined) {
    updateData.email = updates.email;
    // Mark email as unverified if changed
    if (updates.email !== existingUser.email) {
      updateData.emailVerified = false;
    }
  }

  // Update user
  const [updatedUser] = await db
    .update(users)
    .set(updateData)
    .where(eq(users.id, userId))
    .returning();

  return c.json({ user: sanitizeUser(updatedUser) });
});

export { authRoutes };
