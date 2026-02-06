/**
 * Job Queue Table Schema
 * Stores job queue entries for async processing
 */

import { sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/**
 * Job type enum values
 */
export const jobTypes = ['scrape', 'ai-classify', 'notification', 'cleanup'] as const;
export type JobType = (typeof jobTypes)[number];

/**
 * Job status enum values
 */
export const jobStatuses = ['pending', 'running', 'completed', 'failed'] as const;
export type JobStatus = (typeof jobStatuses)[number];

/**
 * Job queue table
 * Stores all queued jobs for async processing
 */
export const jobQueue = sqliteTable(
  'job_queue',
  {
    id: text('id').primaryKey(),
    type: text('type', { enum: jobTypes }).notNull(),
    status: text('status', { enum: jobStatuses }).notNull().default('pending'),
    priority: integer('priority').notNull().default(0),
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(3),
    // JSON data for the job
    data: text('data', { mode: 'json' }).$type<Record<string, unknown>>(),
    // JSON result after completion
    result: text('result', { mode: 'json' }).$type<Record<string, unknown>>(),
    error: text('error'),
    // Scheduled time for the job (for delayed jobs)
    scheduledFor: integer('scheduled_for', { mode: 'timestamp' }),
    // Lock for preventing concurrent processing
    lockedAt: integer('locked_at', { mode: 'timestamp' }),
    lockedBy: text('locked_by'),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull().default(sql`(unixepoch())`),
    startedAt: integer('started_at', { mode: 'timestamp' }),
    completedAt: integer('completed_at', { mode: 'timestamp' }),
  },
  (table) => ({
    // Performance indexes
    statusIdx: index('job_queue_status_idx').on(table.status),
    typeIdx: index('job_queue_type_idx').on(table.type),
    priorityIdx: index('job_queue_priority_idx').on(table.priority),
    scheduledForIdx: index('job_queue_scheduled_for_idx').on(table.scheduledFor),
    statusPriorityIdx: index('job_queue_status_priority_idx').on(table.status, table.priority),
    lockedAtIdx: index('job_queue_locked_at_idx').on(table.lockedAt),
  })
);
