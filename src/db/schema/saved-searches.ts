/**
 * Saved Searches Table Schema
 * Stores user's saved search configurations for automatic job discovery
 */

import { sql } from 'drizzle-orm';
import { index, integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { users } from './users';

/**
 * Search schedule enum values
 */
export const scheduleOptions = ['hourly', 'daily', 'weekly', 'manual'] as const;
export type ScheduleOption = (typeof scheduleOptions)[number];

/**
 * Saved searches table
 * Allows users to save and schedule recurring job searches
 */
export const savedSearches = sqliteTable(
  'saved_searches',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description'),
    // JSON object with search parameters (keywords, location, salary range, etc.)
    searchParams: text('search_params', { mode: 'json' }).$type<Record<string, unknown>>(),
    // JSON array of sources to search (e.g., ["adzuna", "linkedin"])
    sources: text('sources', { mode: 'json' }).$type<string[]>(),
    isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
    schedule: text('schedule', { enum: scheduleOptions }).notNull().default('daily'),
    lastRunAt: integer('last_run_at', { mode: 'timestamp' }),
    nextRunAt: integer('next_run_at', { mode: 'timestamp' }),
    lastResultCount: integer('last_result_count').default(0),
    notifyOnResults: integer('notify_on_results', { mode: 'boolean' }).notNull().default(true),
    minRelevanceScore: real('min_relevance_score').default(0),
    runCount: integer('run_count').notNull().default(0),
    totalResults: integer('total_results').notNull().default(0),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull().default(sql`(unixepoch())`),
    updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull().default(sql`(unixepoch())`),
  },
  (table) => ({
    userIdIdx: index('saved_searches_user_id_idx').on(table.userId),
    isActiveIdx: index('saved_searches_is_active_idx').on(table.isActive),
    scheduleIdx: index('saved_searches_schedule_idx').on(table.schedule),
    nextRunAtIdx: index('saved_searches_next_run_at_idx').on(table.nextRunAt),
    userActiveIdx: index('saved_searches_user_active_idx').on(table.userId, table.isActive),
  })
);
