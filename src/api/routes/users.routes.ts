/**
 * User Management Routes (Admin Only)
 * Handles CRUD operations for user accounts
 */

import { zValidator } from '@hono/zod-validator';
import { and, count, eq, like, or } from 'drizzle-orm';
import { Hono } from 'hono';
import { nanoid } from 'nanoid';
import { hashPassword } from '../../auth/password';
import { db } from '../../db';
import { users } from '../../db/schema/users';
import { type AuthVariables, adminMiddleware, authMiddleware } from '../../middleware/auth';
import {
  createUserSchema,
  listUsersQuerySchema,
  updateUserSchema,
} from '../validators/users.validators';

/**
 * Users router
 * All routes are mounted at /api/users
 * All routes require admin authentication
 */
const usersRoutes = new Hono<{ Variables: AuthVariables }>();

// Apply auth and admin middleware to all routes
usersRoutes.use('*', authMiddleware);
usersRoutes.use('*', adminMiddleware);

/**
 * Helper function to sanitize user data for response
 * Removes sensitive fields like passwordHash
 */
function sanitizeUser(user: typeof users.$inferSelect) {
  const { passwordHash, ...safeUser } = user;
  return safeUser;
}

/**
 * Escape special characters in LIKE patterns
 */
function escapeLikePattern(input: string): string {
  return input.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}

// ============================================================================
// GET /api/users - List all users (admin only)
// ============================================================================

usersRoutes.get('/', zValidator('query', listUsersQuerySchema), async (c) => {
  const { page, limit, search, role } = c.req.valid('query');
  const offset = (page - 1) * limit;

  // Build where conditions
  const conditions = [];

  if (search) {
    const escapedSearch = escapeLikePattern(search);
    const searchPattern = `%${escapedSearch}%`;
    conditions.push(or(like(users.email, searchPattern), like(users.displayName, searchPattern)));
  }

  if (role) {
    conditions.push(eq(users.role, role));
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  // Get total count
  const [countResult] = await db.select({ count: count() }).from(users).where(whereClause);

  const total = countResult?.count ?? 0;

  // Get paginated users
  const userList = await db.query.users.findMany({
    where: whereClause,
    limit,
    offset,
    orderBy: (users, { desc }) => [desc(users.createdAt)],
  });

  const totalPages = Math.ceil(total / limit);

  return c.json({
    users: userList.map(sanitizeUser),
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasNext: page < totalPages,
      hasPrev: page > 1,
    },
  });
});

// ============================================================================
// POST /api/users - Create user (admin only)
// ============================================================================

usersRoutes.post('/', zValidator('json', createUserSchema), async (c) => {
  const { email, password, role, displayName } = c.req.valid('json');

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
      role,
      isActive: true,
      emailVerified: false,
    })
    .returning();

  return c.json({ user: sanitizeUser(newUser) }, 201);
});

// ============================================================================
// GET /api/users/:id - Get user by ID (admin only)
// ============================================================================

usersRoutes.get('/:id', async (c) => {
  const id = c.req.param('id');

  const user = await db.query.users.findFirst({
    where: eq(users.id, id),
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
// PATCH /api/users/:id - Update user (admin only)
// ============================================================================

usersRoutes.patch('/:id', zValidator('json', updateUserSchema), async (c) => {
  const id = c.req.param('id');
  const updates = c.req.valid('json');

  // Check if user exists
  const existingUser = await db.query.users.findFirst({
    where: eq(users.id, id),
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
    ...updates,
    updatedAt: new Date(),
  };

  // Update user
  const [updatedUser] = await db.update(users).set(updateData).where(eq(users.id, id)).returning();

  return c.json({ user: sanitizeUser(updatedUser) });
});

// ============================================================================
// DELETE /api/users/:id - Delete user (admin only)
// ============================================================================

usersRoutes.delete('/:id', async (c) => {
  const id = c.req.param('id');
  const currentUserId = c.get('userId');

  // Prevent self-deletion
  if (id === currentUserId) {
    return c.json(
      {
        error: 'Bad Request',
        message: 'You cannot delete your own account',
        statusCode: 400,
      },
      400
    );
  }

  // Check if user exists
  const existingUser = await db.query.users.findFirst({
    where: eq(users.id, id),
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

  // Delete user (sessions will be cascade deleted)
  await db.delete(users).where(eq(users.id, id));

  return c.json({ message: 'User deleted' });
});

export { usersRoutes };
