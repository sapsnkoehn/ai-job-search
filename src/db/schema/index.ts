/**
 * Database Schema Index
 * Re-exports all table schemas and types
 */

// Users
export { users, userRoles } from './users';
export type { UserRole } from './users';

// Sessions
export { sessions } from './sessions';

// Job Listings
export {
  listings,
  jobSources,
  listingStatuses,
  employmentTypes,
  experienceLevels,
} from './listings';
export type {
  JobSource,
  ListingStatus,
  EmploymentType,
  ExperienceLevel,
} from './listings';

// Saved Searches
export { savedSearches, scheduleOptions } from './saved-searches';
export type { ScheduleOption } from './saved-searches';

// User Preferences
export {
  userPreferences,
  remotePreferences,
  notificationFrequencies,
  themePreferences,
  educationLevels,
  companySizes,
  employmentTypePreferences,
} from './user-preferences';
export type {
  RemotePreference,
  NotificationFrequency,
  ThemePreference,
  EducationLevel,
  CompanySize,
  EmploymentTypePreference,
} from './user-preferences';

// Tags
export { tags, jobListingTags } from './tags';

// Notification Configs
export { notificationConfigs, digestFrequencies } from './notifications';
export type { DigestFrequency } from './notifications';

// Job Queue
export { jobQueue, jobTypes, jobStatuses } from './job-queue';
export type { JobType, JobStatus } from './job-queue';
