/**
 * Job Queue Type Definitions
 * Types used by the job queue system
 */

import type { SearchParams } from '../scrapers/types';
import type { ScraperType } from '../scrapers/types';

// ============================================================================
// Core Job Types
// ============================================================================

/**
 * Types of jobs that can be queued
 */
export type JobType = 'scrape' | 'ai-classify' | 'notification' | 'cleanup';

/**
 * Possible job statuses
 */
export type JobStatus = 'pending' | 'running' | 'completed' | 'failed';

/**
 * Base job interface
 */
export interface BaseJob {
  id: string;
  type: JobType;
  status: JobStatus;
  priority: number;
  attempts: number;
  maxAttempts: number;
  data: unknown;
  result?: unknown;
  error?: string;
  scheduledFor?: Date;
  lockedAt?: Date;
  lockedBy?: string;
  createdAt: Date;
  startedAt?: Date;
  completedAt?: Date;
}

/**
 * Job with typed data
 */
export interface Job<T = unknown> extends BaseJob {
  data: T;
}

// ============================================================================
// Job Data Types
// ============================================================================

/**
 * Data for scrape jobs
 */
export interface ScrapeJobData {
  /** User ID who initiated the scrape */
  userId: string;
  /** Saved search ID (if from a saved search) */
  searchId?: string;
  /** Sources to scrape from */
  sources: ScraperType[];
  /** Search parameters */
  searchParams: SearchParams;
}

/**
 * Data for AI classification jobs
 */
export interface ClassifyJobData {
  /** User ID */
  userId: string;
  /** Listing IDs to classify */
  listingIds: string[];
  /** Optional: user preferences for relevance scoring */
  preferences?: {
    keywords?: string[];
    excludeKeywords?: string[];
    preferredLocations?: string[];
    minSalary?: number;
  };
}

/**
 * Data for notification jobs
 */
export interface NotificationJobData {
  /** User ID to notify */
  userId: string;
  /** Type of notification */
  notificationType: 'new-jobs' | 'job-expiring' | 'weekly-digest' | 'search-complete';
  /** Notification payload */
  payload: {
    /** Subject/title */
    subject: string;
    /** Message body */
    message: string;
    /** Related job listing IDs */
    listingIds?: string[];
    /** Related search ID */
    searchId?: string;
    /** Additional metadata */
    metadata?: Record<string, unknown>;
  };
  /** Delivery channels */
  channels?: ('email' | 'webhook' | 'in-app')[];
}

/**
 * Data for cleanup jobs
 */
export interface CleanupJobData {
  /** Type of cleanup */
  cleanupType: 'old-jobs' | 'expired-sessions' | 'failed-jobs' | 'orphaned-data';
  /** Age threshold in days */
  olderThanDays?: number;
  /** Dry run mode (don't actually delete) */
  dryRun?: boolean;
}

// ============================================================================
// Job Result Types
// ============================================================================

/**
 * Result of a scrape job
 */
export interface ScrapeJobResult {
  /** Number of jobs found */
  jobsFound: number;
  /** Number of new jobs created */
  jobsCreated: number;
  /** Number of duplicates skipped */
  duplicatesSkipped: number;
  /** Results by source */
  bySource: Record<string, { found: number; created: number }>;
  /** Duration in milliseconds */
  duration: number;
}

/**
 * Result of a classification job
 */
export interface ClassifyJobResult {
  /** Number of listings classified */
  classified: number;
  /** Average relevance score */
  averageScore: number;
  /** Processing duration */
  duration: number;
}

/**
 * Result of a notification job
 */
export interface NotificationJobResult {
  /** Whether notification was sent */
  sent: boolean;
  /** Channels that were notified */
  channels: string[];
  /** Timestamp when sent */
  sentAt?: Date;
}

/**
 * Result of a cleanup job
 */
export interface CleanupJobResult {
  /** Number of items cleaned up */
  cleaned: number;
  /** Type of cleanup performed */
  cleanupType: string;
  /** Whether it was a dry run */
  dryRun: boolean;
}

// ============================================================================
// Queue Options
// ============================================================================

/**
 * Options for enqueueing a job
 */
export interface EnqueueOptions {
  /** Job priority (higher = more important) */
  priority?: number;
  /** Maximum retry attempts */
  maxAttempts?: number;
  /** Delay before processing (in seconds) */
  delay?: number;
  /** Schedule for a specific time */
  scheduledFor?: Date;
}

/**
 * Options for processing jobs
 */
export interface ProcessOptions {
  /** Maximum jobs to process concurrently */
  concurrency?: number;
  /** Poll interval in milliseconds */
  pollInterval?: number;
  /** Lock timeout in milliseconds */
  lockTimeout?: number;
  /** Job types to process (empty = all) */
  types?: JobType[];
}

// ============================================================================
// Handler Types
// ============================================================================

/**
 * Job handler function type
 */
export type JobHandler<TData = unknown, TResult = unknown> = (job: Job<TData>) => Promise<TResult>;

/**
 * Job handlers registry
 */
export type JobHandlers = {
  [K in JobType]?: JobHandler;
};
