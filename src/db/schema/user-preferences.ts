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
 * User preferences table
 * One-to-one relationship with users table
 * Used for AI-powered job matching and relevance scoring
 */
export const userPreferences = sqliteTable('user_preferences', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),

  // Job search preferences
  desiredRole: text('desired_role'), // e.g., "Senior Software Engineer"
  // JSON array of desired job titles
  desiredTitles: text('desired_titles', { mode: 'json' }).$type<string[]>(),
  // JSON array of skills
  skills: text('skills', { mode: 'json' }).$type<string[]>(),
  yearsExperience: integer('years_experience'),
  preferredLocation: text('preferred_location'),
  // JSON array of default search keywords
  defaultKeywords: text('default_keywords', { mode: 'json' }).$type<string[]>(),
  // JSON array of default locations
  defaultLocations: text('default_locations', { mode: 'json' }).$type<string[]>(),
  remotePreference: text('remote_preference', { enum: remotePreferences }).default('any'),
  salaryExpectationMin: real('salary_expectation_min'),
  salaryExpectationMax: real('salary_expectation_max'),
  salaryCurrency: text('salary_currency').default('EUR'),

  // Notification preferences
  emailNotifications: integer('email_notifications', { mode: 'boolean' }).default(true),
  notificationFrequency: text('notification_frequency', { enum: notificationFrequencies }).default(
    'daily'
  ),

  // UI preferences
  theme: text('theme', { enum: themePreferences }).default('system'),
  defaultListingsPerPage: integer('default_listings_per_page').default(20),

  // Timestamps
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull().default(sql`(unixepoch())`),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull().default(sql`(unixepoch())`),
});
