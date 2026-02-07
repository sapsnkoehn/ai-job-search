/**
 * User Preferences Table Schema
 * Stores user job search preferences for AI matching
 */

import { sql } from 'drizzle-orm';
import { integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { users } from './users';

/**
 * Remote work preference enum values
 */
export const remotePreferences = ['remote', 'hybrid', 'onsite', 'any'] as const;
export type RemotePreference = (typeof remotePreferences)[number];

/**
 * Notification frequency enum values
 */
export const notificationFrequencies = ['immediate', 'daily', 'weekly'] as const;
export type NotificationFrequency = (typeof notificationFrequencies)[number];

/**
 * Theme preference enum values
 */
export const themePreferences = ['light', 'dark', 'system'] as const;
export type ThemePreference = (typeof themePreferences)[number];

/**
 * Education level enum values
 */
export const educationLevels = ['none', 'high_school', 'bachelors', 'masters', 'phd'] as const;
export type EducationLevel = (typeof educationLevels)[number];

/**
 * Company size enum values
 */
export const companySizes = ['startup', 'mid', 'enterprise'] as const;
export type CompanySize = (typeof companySizes)[number];

/**
 * Employment type enum values for preferences
 */
export const employmentTypePreferences = [
  'full-time',
  'part-time',
  'contract',
  'freelance',
  'internship',
] as const;
export type EmploymentTypePreference = (typeof employmentTypePreferences)[number];

/**
 * User preferences table
 * One-to-one relationship with users table
 * Used for AI-powered job matching and relevance scoring
 */
export const userPreferences = sqliteTable('user_preferences', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),

  // === Role Preferences ===
  desiredRole: text('desired_role'), // e.g., "Senior Software Engineer"
  // JSON array of desired job titles
  desiredTitles: text('desired_titles', { mode: 'json' }).$type<string[]>(),

  // === Skills and Experience ===
  // JSON array of skills
  skills: text('skills', { mode: 'json' }).$type<string[]>(),
  yearsExperience: integer('years_experience'),
  educationLevel: text('education_level', { enum: educationLevels }),

  // === Location Preferences ===
  preferredLocation: text('preferred_location'),
  maxCommuteKm: integer('max_commute_km'),
  remotePreference: text('remote_preference', { enum: remotePreferences }).default('any'),
  willingToRelocate: integer('willing_to_relocate', { mode: 'boolean' }).default(false),

  // === Salary Preferences ===
  salaryExpectationMin: real('salary_expectation_min'),
  salaryExpectationMax: real('salary_expectation_max'),
  salaryCurrency: text('salary_currency').default('EUR'),

  // === Company Preferences ===
  // JSON array of company sizes: startup, mid, enterprise
  preferredCompanySizes: text('preferred_company_sizes', { mode: 'json' }).$type<CompanySize[]>(),
  // JSON array of preferred industries
  preferredIndustries: text('preferred_industries', { mode: 'json' }).$type<string[]>(),
  // JSON array of companies to avoid
  excludedCompanies: text('excluded_companies', { mode: 'json' }).$type<string[]>(),

  // === Employment Types ===
  // JSON array of employment types: full-time, part-time, contract, freelance, internship
  employmentTypes: text('employment_types', { mode: 'json' }).$type<EmploymentTypePreference[]>(),

  // === AI Context ===
  careerGoals: text('career_goals'), // Free text career aspirations
  // JSON array of absolute requirements
  dealBreakers: text('deal_breakers', { mode: 'json' }).$type<string[]>(),
  // JSON array of preferred but optional items
  niceToHaves: text('nice_to_haves', { mode: 'json' }).$type<string[]>(),

  // === Classifier Settings ===
  nanoModel: text('nano_model').default('gpt-5-nano'),
  fullModel: text('full_model').default('gpt-5.2'),
  autoClassify: integer('auto_classify', { mode: 'boolean' }).default(true),
  nanoThreshold: real('nano_threshold').default(0.5),

  // === Legacy/Search Defaults ===
  // JSON array of default search keywords
  defaultKeywords: text('default_keywords', { mode: 'json' }).$type<string[]>(),
  // JSON array of default locations
  defaultLocations: text('default_locations', { mode: 'json' }).$type<string[]>(),

  // === Notification preferences ===
  emailNotifications: integer('email_notifications', { mode: 'boolean' }).default(true),
  notificationFrequency: text('notification_frequency', { enum: notificationFrequencies }).default(
    'daily'
  ),

  // === UI preferences ===
  theme: text('theme', { enum: themePreferences }).default('system'),
  defaultListingsPerPage: integer('default_listings_per_page').default(20),

  // === Timestamps ===
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull().default(sql`(unixepoch())`),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull().default(sql`(unixepoch())`),
});
