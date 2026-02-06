/**
 * Authentication Validators
 * Zod schemas for validating auth-related requests
 */

import { z } from 'zod';

/**
 * Registration request schema
 */
export const registerSchema = z.object({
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
  displayName: z.string().min(1).max(100).optional(),
});

export type RegisterInput = z.infer<typeof registerSchema>;

/**
 * Login request schema
 */
export const loginSchema = z.object({
  email: z.string().email('Invalid email address').min(1, 'Email is required').toLowerCase(),
  password: z.string().min(1, 'Password is required'),
});

export type LoginInput = z.infer<typeof loginSchema>;

/**
 * Change password request schema
 */
export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z
    .string()
    .min(8, 'New password must be at least 8 characters')
    .max(128, 'New password must be less than 128 characters')
    .regex(
      /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/,
      'New password must contain at least one lowercase letter, one uppercase letter, and one number'
    ),
});

export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

/**
 * Update profile request schema
 */
export const updateProfileSchema = z
  .object({
    displayName: z.string().min(1, 'Display name cannot be empty').max(100).optional(),
    email: z
      .string()
      .email('Invalid email address')
      .max(255, 'Email must be less than 255 characters')
      .toLowerCase()
      .optional(),
  })
  .refine((data) => data.displayName !== undefined || data.email !== undefined, {
    message: 'At least one field (displayName or email) must be provided',
  });

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
