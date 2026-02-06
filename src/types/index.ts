/**
 * Type Definitions
 * Shared TypeScript types used across the application
 */

import type { InferInsertModel, InferSelectModel } from 'drizzle-orm';
import type {
  jobListingTags,
  listings,
  notificationConfigs,
  savedSearches,
  sessions,
  tags,
  userPreferences,
  users,
} from '../db/schema';

// ============================================================================
// Database Types - Inferred from Drizzle schemas
// ============================================================================

// Users
export type User = InferSelectModel<typeof users>;
export type NewUser = InferInsertModel<typeof users>;

// Sessions
export type Session = InferSelectModel<typeof sessions>;
export type NewSession = InferInsertModel<typeof sessions>;

// Job Listings
export type Listing = InferSelectModel<typeof listings>;
export type NewListing = InferInsertModel<typeof listings>;

// Saved Searches
export type SavedSearch = InferSelectModel<typeof savedSearches>;
export type NewSavedSearch = InferInsertModel<typeof savedSearches>;

// User Preferences
export type UserPreference = InferSelectModel<typeof userPreferences>;
export type NewUserPreference = InferInsertModel<typeof userPreferences>;

// Tags
export type Tag = InferSelectModel<typeof tags>;
export type NewTag = InferInsertModel<typeof tags>;

// Job Listing Tags (junction table)
export type JobListingTag = InferSelectModel<typeof jobListingTags>;
export type NewJobListingTag = InferInsertModel<typeof jobListingTags>;

// Notification Configs
export type NotificationConfig = InferSelectModel<typeof notificationConfigs>;
export type NewNotificationConfig = InferInsertModel<typeof notificationConfigs>;

// ============================================================================
// Re-export enum types from schemas
// ============================================================================

export type {
  UserRole,
  JobSource,
  ListingStatus,
  EmploymentType,
  ExperienceLevel,
  ScheduleOption,
  RemotePreference,
  DigestFrequency,
} from '../db/schema';

// ============================================================================
// Application Types
// ============================================================================

/**
 * Job status enum
 * Represents the current status of a job listing
 */
export type JobStatus = 'active' | 'expired' | 'filled' | 'unknown';

/**
 * Application status enum
 * Represents the status of a user's job application
 */
export type ApplicationStatus =
  | 'saved'
  | 'applied'
  | 'interviewing'
  | 'offered'
  | 'rejected'
  | 'withdrawn'
  | 'accepted';

/**
 * Base entity with common fields
 */
export interface BaseEntity {
  id: string;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Pagination parameters
 */
export interface PaginationParams {
  page: number;
  limit: number;
}

/**
 * Paginated response wrapper
 */
export interface PaginatedResponse<T> {
  data: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
  };
}

/**
 * API error response
 */
export interface ApiError {
  error: string;
  message: string;
  statusCode: number;
  details?: Record<string, unknown>;
}

/**
 * API success response
 */
export interface ApiSuccess<T> {
  success: true;
  data: T;
}

/**
 * Generic API response type
 */
export type ApiResponse<T> = ApiSuccess<T> | ApiError;

// ============================================================================
// Extended Types for API responses
// ============================================================================

/**
 * Listing with associated tags
 */
export interface ListingWithTags extends Listing {
  tags: Tag[];
}

/**
 * User with preferences and notification config
 */
export interface UserWithProfile extends User {
  preferences: UserPreference | null;
  notificationConfig: NotificationConfig | null;
}

/**
 * Search result with metadata
 */
export interface SearchResult {
  listings: ListingWithTags[];
  total: number;
  searchId: string;
  executedAt: Date;
}
