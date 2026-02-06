/**
 * Shared Auth Types
 * Authentication-related types used by both frontend and backend
 */

// ============================================================================
// User Role
// ============================================================================

export const USER_ROLES = ['user', 'admin'] as const;
export type UserRole = (typeof USER_ROLES)[number];

// ============================================================================
// User
// ============================================================================

/**
 * User entity as returned by the API (without password hash)
 */
export interface User {
  id: string;
  email: string;
  displayName: string | null;
  role: UserRole;
  isActive: boolean;
  emailVerified: boolean;
  lastLoginAt: string | null; // ISO date string
  createdAt: string; // ISO date string
  updatedAt: string; // ISO date string
}

// ============================================================================
// Auth Request/Response Types
// ============================================================================

/**
 * Login request payload
 */
export interface LoginRequest {
  email: string;
  password: string;
}

/**
 * Registration request payload
 */
export interface RegisterRequest {
  email: string;
  password: string;
  displayName?: string;
}

/**
 * Auth response (login/register)
 */
export interface AuthResponse {
  user: User;
  token: string;
}

/**
 * Current user response (GET /auth/me)
 */
export interface CurrentUserResponse {
  user: User;
}

/**
 * Change password request payload
 */
export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}

/**
 * Change password response
 */
export interface ChangePasswordResponse {
  message: string;
  token: string;
}

/**
 * Logout response
 */
export interface LogoutResponse {
  message: string;
}

// ============================================================================
// Profile Update Types
// ============================================================================

/**
 * Update profile request payload
 */
export interface UpdateProfileRequest {
  displayName?: string;
  email?: string;
}

/**
 * Update profile response
 */
export interface UpdateProfileResponse {
  user: User;
}
