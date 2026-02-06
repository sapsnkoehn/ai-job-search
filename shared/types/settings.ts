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
// User Settings
// ============================================================================

/**
 * Complete user settings object
 */
export interface UserSettings {
  // Job preferences
  defaultKeywords?: string[];
  defaultLocations?: string[];
  preferredSalaryMin?: number;
  preferredSalaryMax?: number;
  salaryCurrency?: string;
  remotePreference?: RemotePreference;

  // Notification preferences
  emailNotifications?: boolean;
  notificationFrequency?: NotificationFrequency;

  // UI preferences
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
