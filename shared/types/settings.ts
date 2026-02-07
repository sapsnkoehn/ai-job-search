/**
 * Shared Settings Types
 * User settings and preferences types used by both frontend and backend
 */

// ============================================================================
// Remote Work Preference
// ============================================================================

export const REMOTE_PREFERENCES = ['remote', 'hybrid', 'onsite', 'any'] as const;
export type RemotePreference = (typeof REMOTE_PREFERENCES)[number];

// ============================================================================
// Notification Frequency
// ============================================================================

export const NOTIFICATION_FREQUENCIES = ['immediate', 'daily', 'weekly'] as const;
export type NotificationFrequency = (typeof NOTIFICATION_FREQUENCIES)[number];

// ============================================================================
// Theme
// ============================================================================

export const THEMES = ['light', 'dark', 'system'] as const;
export type Theme = (typeof THEMES)[number];

// ============================================================================
// Education Level
// ============================================================================

export const EDUCATION_LEVELS = ['none', 'high_school', 'bachelors', 'masters', 'phd'] as const;
export type EducationLevel = (typeof EDUCATION_LEVELS)[number];

// ============================================================================
// Company Size
// ============================================================================

export const COMPANY_SIZES = ['startup', 'mid', 'enterprise'] as const;
export type CompanySize = (typeof COMPANY_SIZES)[number];

// ============================================================================
// Employment Type Preference
// ============================================================================

export const EMPLOYMENT_TYPE_PREFERENCES = [
  'full-time',
  'part-time',
  'contract',
  'freelance',
  'internship',
] as const;
export type EmploymentTypePreference = (typeof EMPLOYMENT_TYPE_PREFERENCES)[number];

// ============================================================================
// User Job Profile
// ============================================================================

/**
 * Complete user job profile for AI-powered job matching
 */
export interface UserJobProfile {
  // === Role Preferences ===
  desiredRole?: string;
  desiredTitles?: string[];

  // === Skills and Experience ===
  skills?: string[];
  yearsExperience?: number;
  educationLevel?: EducationLevel;

  // === Location Preferences ===
  preferredLocation?: string;
  maxCommuteKm?: number;
  remotePreference?: RemotePreference;
  willingToRelocate?: boolean;

  // === Salary Preferences ===
  preferredSalaryMin?: number;
  preferredSalaryMax?: number;
  salaryCurrency?: string;

  // === Company Preferences ===
  preferredCompanySizes?: CompanySize[];
  preferredIndustries?: string[];
  excludedCompanies?: string[];

  // === Employment Types ===
  employmentTypes?: EmploymentTypePreference[];

  // === AI Context ===
  careerGoals?: string;
  dealBreakers?: string[];
  niceToHaves?: string[];

  // === Classifier Settings ===
  nanoModel?: string;
  fullModel?: string;
  autoClassify?: boolean;
  nanoThreshold?: number;
}

// ============================================================================
// User Settings
// ============================================================================

/**
 * Complete user settings object
 * Combines job profile with UI and notification preferences
 */
export interface UserSettings extends UserJobProfile {
  // === Search Defaults ===
  defaultKeywords?: string[];
  defaultLocations?: string[];

  // === Notification preferences ===
  emailNotifications?: boolean;
  notificationFrequency?: NotificationFrequency;

  // === UI preferences ===
  theme?: Theme;
  defaultListingsPerPage?: number;
}

// ============================================================================
// Settings Request/Response Types
// ============================================================================

/**
 * Get settings response
 */
export interface GetSettingsResponse {
  settings: UserSettings;
}

/**
 * Update settings request
 */
export interface UpdateSettingsRequest {
  settings: Partial<UserSettings>;
}

/**
 * Update settings response
 */
export interface UpdateSettingsResponse {
  settings: UserSettings;
}
