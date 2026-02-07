/**
 * Job Listings Table Schema
 * Stores job listings from various sources
 */

import { sql } from 'drizzle-orm';
import { index, integer, real, sqliteTable, text, unique } from 'drizzle-orm/sqlite-core';
import { users } from './users';

/**
 * Job source enum values
 * Note: linkedin/indeed are kept for backward compatibility with existing data,
 * but their scrapers are not implemented. The UI should only show implemented scrapers.
 * Implemented scrapers: adzuna, arbeitsagentur, careerjet, stepstone
 */
export const jobSources = [
  'adzuna',
  'arbeitsagentur',
  'careerjet',
  'stepstone',
  'linkedin', // Not implemented - kept for backward compatibility
  'indeed', // Not implemented - kept for backward compatibility
  'manual',
] as const;
export type JobSource = (typeof jobSources)[number];

/**
 * Job listing status enum values
 */
export const listingStatuses = [
  'new',
  'viewed',
  'saved',
  'applied',
  'rejected',
  'archived',
] as const;
export type ListingStatus = (typeof listingStatuses)[number];

/**
 * Employment type enum values
 */
export const employmentTypes = [
  'full-time',
  'part-time',
  'contract',
  'freelance',
  'internship',
  'temporary',
] as const;
export type EmploymentType = (typeof employmentTypes)[number];

/**
 * Experience level enum values
 */
export const experienceLevels = ['entry', 'junior', 'mid', 'senior', 'lead', 'executive'] as const;
export type ExperienceLevel = (typeof experienceLevels)[number];

/**
 * Job listings table
 * Stores all job listings from various sources
 */
export const listings = sqliteTable(
  'listings',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    company: text('company').notNull(),
    location: text('location'),
    salary: text('salary'), // Display string like "$80k - $100k"
    salaryMin: real('salary_min'),
    salaryMax: real('salary_max'),
    salaryCurrency: text('salary_currency').default('EUR'),
    description: text('description'), // Short snippet/summary
    fullText: text('full_text'), // Full job description (when available)
    url: text('url'),
    source: text('source', { enum: jobSources }).notNull(),
    externalId: text('external_id'),
    status: text('status', { enum: listingStatuses }).notNull().default('new'),
    isRemote: integer('is_remote', { mode: 'boolean' }).default(false),
    employmentType: text('employment_type', { enum: employmentTypes }),
    experienceLevel: text('experience_level', { enum: experienceLevels }),
    relevanceScore: real('relevance_score'), // 0-100 AI-calculated score
    aiSummary: text('ai_summary'), // AI-generated summary
    matchReasons: text('match_reasons', { mode: 'json' }).$type<string[]>(), // AI match reasons (JSON array)
    concerns: text('concerns', { mode: 'json' }).$type<string[]>(), // AI concerns (JSON array)
    notes: text('notes'), // User's personal notes about the listing
    postedAt: integer('posted_at', { mode: 'timestamp' }),
    expiresAt: integer('expires_at', { mode: 'timestamp' }),
    scrapedAt: integer('scraped_at', { mode: 'timestamp' }),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull().default(sql`(unixepoch())`),
    updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull().default(sql`(unixepoch())`),
  },
  (table) => ({
    // Unique constraint: one listing per source+externalId per user
    uniqueSourceListing: unique('unique_user_source_external').on(
      table.userId,
      table.source,
      table.externalId
    ),
    // Performance indexes
    userIdIdx: index('listings_user_id_idx').on(table.userId),
    statusIdx: index('listings_status_idx').on(table.status),
    sourceIdx: index('listings_source_idx').on(table.source),
    companyIdx: index('listings_company_idx').on(table.company),
    relevanceScoreIdx: index('listings_relevance_score_idx').on(table.relevanceScore),
    createdAtIdx: index('listings_created_at_idx').on(table.createdAt),
    postedAtIdx: index('listings_posted_at_idx').on(table.postedAt),
    userStatusIdx: index('listings_user_status_idx').on(table.userId, table.status),
  })
);
