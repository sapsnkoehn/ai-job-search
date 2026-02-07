/**
 * Frontend Types
 * Re-exports shared types and adds frontend-specific types
 */

// Re-export all shared types
export type {
  // API types
  ApiErrorResponse,
  PaginationMeta,
  PaginatedResponse,
  MessageResponse,
  BulkOperationResult,
  // Auth types
  UserRole,
  User,
  LoginRequest,
  RegisterRequest,
  AuthResponse,
  CurrentUserResponse,
  ChangePasswordRequest,
  ChangePasswordResponse,
  LogoutResponse,
  UpdateProfileRequest,
  UpdateProfileResponse,
  // Settings types
  RemotePreference,
  NotificationFrequency,
  Theme,
  EducationLevel,
  CompanySize,
  EmploymentTypePreference,
  UserJobProfile,
  UserSettings,
  GetSettingsResponse,
  UpdateSettingsRequest,
  UpdateSettingsResponse,
  // Listing types
  JobSource,
  ScraperSource,
  ListingStatus,
  EmploymentType,
  ExperienceLevel,
  Listing,
  ListListingsQuery,
  ListingStatusStats,
  ListListingsResponse,
  GetListingResponse,
  UpdateListingRequest,
  UpdateListingResponse,
  DeleteListingResponse,
  BulkUpdateListingsRequest,
  BulkUpdateListingsResponse,
  BulkDeleteListingsRequest,
  BulkDeleteListingsResponse,
  ListingStatsResponse,
  // Search types
  ScheduleOption,
  SearchParams,
  SavedSearch,
  ListSearchesResponse,
  GetSearchResponse,
  CreateSearchRequest,
  CreateSearchResponse,
  UpdateSearchRequest,
  UpdateSearchResponse,
  DeleteSearchResponse,
  RunSearchResponse,
  RunSearchResult,
  // Job status types
  JobType,
  JobStatus,
  JobResponse,
  JobSummary,
  ListJobsQuery,
  ListJobsResponse,
  GetJobResponse,
} from '@shared/types';

export {
  USER_ROLES,
  JOB_SOURCES,
  SCRAPER_SOURCES,
  LISTING_STATUSES,
  EMPLOYMENT_TYPES,
  EXPERIENCE_LEVELS,
  SCHEDULE_OPTIONS,
  REMOTE_PREFERENCES,
  NOTIFICATION_FREQUENCIES,
  THEMES,
  EDUCATION_LEVELS,
  COMPANY_SIZES,
  EMPLOYMENT_TYPE_PREFERENCES,
  JOB_TYPES,
  JOB_STATUSES,
} from '@shared/types';

// ============================================================================
// Frontend-specific type aliases (for backwards compatibility)
// ============================================================================

/** Login credentials (alias for LoginRequest) */
export type LoginCredentials = import('@shared/types').LoginRequest;

/** Registration credentials (alias for RegisterRequest) */
export type RegisterCredentials = import('@shared/types').RegisterRequest;

/** Create saved search (alias for CreateSearchRequest) */
export type CreateSavedSearch = import('@shared/types').CreateSearchRequest;

// ============================================================================
// Frontend-specific filters
// ============================================================================

/**
 * Listing filters for UI state
 */
export interface ListingFilters {
  status?: import('@shared/types').ListingStatus;
  search?: string;
  source?: import('@shared/types').JobSource;
  minScore?: number;
}

// ============================================================================
// Frontend-specific dashboard types
// ============================================================================

/**
 * Dashboard stats (derived from ListingStatsResponse)
 */
export interface DashboardStats {
  total: number;
  byStatus: Record<string, number>;
  bySource: Record<string, number>;
  avgScore: number | null;
}
