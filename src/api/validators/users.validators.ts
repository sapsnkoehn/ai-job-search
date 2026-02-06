/**
 * User Management Validators
 * Zod schemas for validating user-related requests
 */

import { z } from 'zod';
import { userRoles } from '../../db/schema/users';

/**
 * Create user request schema (admin)
 */
export const createUserSchema = z.object({
  email: z
    .string()
    .email('Invalid email address')
    .min(1, 'Email is required')
    .max(255, 'Email must be less than 255 characters')
    .toLowerCase(),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password must be less than 128 characters')
    .regex(
      /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/,
      'Password must contain at least one lowercase letter, one uppercase letter, and one number'
    ),
  role: z.enum(userRoles).default('user'),
  displayName: z.string().min(1).max(100).optional(),
});

export type CreateUserInput = z.infer<typeof createUserSchema>;

/**
 * Update user request schema (admin)
 */
export const updateUserSchema = z.object({
  email: z.string().email('Invalid email address').max(255).toLowerCase().optional(),
  role: z.enum(userRoles).optional(),
  displayName: z.string().min(1).max(100).nullable().optional(),
  isActive: z.boolean().optional(),
});

export type UpdateUserInput = z.infer<typeof updateUserSchema>;

/**
 * List users query schema
 */
export const listUsersQuerySchema = z.object({
  page: z.coerce.number().min(1).default(1),
  limit: z.coerce.number().min(1).max(100).default(20),
  search: z.string().optional(),
  role: z.enum(userRoles).optional(),
});

export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;
