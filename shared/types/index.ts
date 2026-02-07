/**
 * Shared Types Index
 * Re-exports all shared types for both frontend and backend
 */

// API response types
export type {
  ApiErrorResponse,
  PaginationMeta,
  PaginatedResponse,
  MessageResponse,
  BulkOperationResult,
} from './api';

// Auth types
export type {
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
} from './auth';
export { USER_ROLES } from './auth';

// Settings types
export type {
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
} from './settings';
export {
  REMOTE_PREFERENCES,
  NOTIFICATION_FREQUENCIES,
  THEMES,
  EDUCATION_LEVELS,
  COMPANY_SIZES,
  EMPLOYMENT_TYPE_PREFERENCES,
} from './settings';

// Listing types
export type {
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
} from './listings';
export {
  JOB_SOURCES,
  SCRAPER_SOURCES,
  LISTING_STATUSES,
  EMPLOYMENT_TYPES,
  EXPERIENCE_LEVELS,
} from './listings';

// Search types
export type {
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
} from './searches';
export { SCHEDULE_OPTIONS } from './searches';

// Job status types
export type {
  JobType,
  JobStatus,
  JobResponse,
  JobSummary,
  ListJobsQuery,
  ListJobsResponse,
  GetJobResponse,
} from './jobs';
export { JOB_TYPES, JOB_STATUSES } from './jobs';
