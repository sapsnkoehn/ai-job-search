/**
 * SQLite-based Job Queue
 * Simple, persistent job queue using SQLite for storage
 */

import { and, asc, desc, eq, isNull, lte, or, sql } from 'drizzle-orm';
import { db, sqlite } from '../db';
import { jobQueue } from '../db/schema/job-queue';
import type {
  ClassifyJobData,
  CleanupJobData,
  EnqueueOptions,
  Job,
  JobStatus,
  JobType,
  NotificationJobData,
  ScrapeJobData,
} from './types';

// ============================================================================
// Queue Configuration
// ============================================================================

/**
 * Default queue options
 */
const DEFAULT_OPTIONS: Required<EnqueueOptions> = {
  priority: 0,
  maxAttempts: 3,
  delay: 0,
  scheduledFor: new Date(),
};

/**
 * Lock timeout in milliseconds (5 minutes)
 */
const LOCK_TIMEOUT_MS = 5 * 60 * 1000;

/**
 * Worker identifier for locking
 */
const WORKER_ID = `worker-${process.pid}-${Date.now()}`;

// ============================================================================
// Queue Functions
// ============================================================================

/**
 * Generate a unique job ID
 */
function generateJobId(): string {
  const timestamp = Date.now().toString(36);
  const random = Math.random().toString(36).substring(2, 8);
  return `job_${timestamp}_${random}`;
}

/**
 * Enqueue a new job
 */
export async function enqueue<T extends Record<string, unknown>>(
  type: JobType,
  data: T,
  options: EnqueueOptions = {}
): Promise<string> {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  const id = generateJobId();

  // Calculate scheduled time
  let scheduledFor = opts.scheduledFor;
  if (opts.delay > 0) {
    scheduledFor = new Date(Date.now() + opts.delay * 1000);
  }

  await db.insert(jobQueue).values({
    id,
    type,
    status: 'pending',
    priority: opts.priority,
    attempts: 0,
    maxAttempts: opts.maxAttempts,
    data: data as Record<string, unknown>,
    scheduledFor,
    createdAt: new Date(),
  });

  console.log(`[Queue] Enqueued job ${id} of type ${type}`);
  return id;
}

/**
 * Enqueue a scrape job
 */
export async function enqueueScrapeJob(
  data: ScrapeJobData,
  options?: EnqueueOptions
): Promise<string> {
  return enqueue('scrape', data as unknown as Record<string, unknown>, {
    priority: 10,
    maxAttempts: 3,
    ...options,
  });
}

/**
 * Enqueue an AI classification job
 */
export async function enqueueClassifyJob(
  data: ClassifyJobData,
  options?: EnqueueOptions
): Promise<string> {
  return enqueue('ai-classify', data as unknown as Record<string, unknown>, {
    priority: 5,
    maxAttempts: 2,
    ...options,
  });
}

/**
 * Enqueue a notification job
 */
export async function enqueueNotificationJob(
  data: NotificationJobData,
  options?: EnqueueOptions
): Promise<string> {
  return enqueue('notification', data as unknown as Record<string, unknown>, {
    priority: 8,
    maxAttempts: 3,
    ...options,
  });
}

/**
 * Enqueue a cleanup job
 */
export async function enqueueCleanupJob(
  data: CleanupJobData,
  options?: EnqueueOptions
): Promise<string> {
  return enqueue('cleanup', data as unknown as Record<string, unknown>, {
    priority: 1,
    maxAttempts: 1,
    ...options,
  });
}

/**
 * Valid job types for validation
 */
const VALID_JOB_TYPES: JobType[] = ['scrape', 'ai-classify', 'notification', 'cleanup'];

/**
 * Validate that a string is a valid job type
 */
function isValidJobType(type: string): type is JobType {
  return VALID_JOB_TYPES.includes(type as JobType);
}

/**
 * Dequeue the next available job
 * Uses row-level locking to prevent concurrent processing
 */
export async function dequeue(types?: JobType[]): Promise<Job | null> {
  const now = new Date();
  const lockExpiry = new Date(now.getTime() - LOCK_TIMEOUT_MS);

  // Build the WHERE clause
  const conditions = [
    eq(jobQueue.status, 'pending'),
    or(isNull(jobQueue.scheduledFor), lte(jobQueue.scheduledFor, now)),
    or(isNull(jobQueue.lockedAt), lte(jobQueue.lockedAt, lockExpiry)),
  ];

  // Filter by types if specified
  if (types && types.length > 0) {
    const typeConditions = types.map((t) => eq(jobQueue.type, t));
    const orCondition = or(...typeConditions);
    if (orCondition) {
      conditions.push(orCondition);
    }
  }

  // Use a transaction to atomically fetch and lock a job
  return db.transaction(async (tx) => {
    // Find the highest priority pending job
    const jobs = await tx
      .select()
      .from(jobQueue)
      .where(and(...conditions))
      .orderBy(desc(jobQueue.priority), asc(jobQueue.createdAt))
      .limit(1);

    if (jobs.length === 0) {
      return null;
    }

    const job = jobs[0];

    // Validate job type
    if (!isValidJobType(job.type)) {
      console.error(`[Queue] Invalid job type in database: ${job.type} for job ${job.id}`);
      // Mark the job as failed so it doesn't block the queue
      await tx
        .update(jobQueue)
        .set({
          status: 'failed',
          error: `Invalid job type: ${job.type}`,
          completedAt: new Date(),
        })
        .where(eq(jobQueue.id, job.id));
      return null;
    }

    // Lock the job
    await tx
      .update(jobQueue)
      .set({
        lockedAt: now,
        lockedBy: WORKER_ID,
      })
      .where(eq(jobQueue.id, job.id));

    return {
      id: job.id,
      type: job.type as JobType,
      status: job.status as JobStatus,
      priority: job.priority,
      attempts: job.attempts,
      maxAttempts: job.maxAttempts,
      data: job.data,
      result: job.result,
      error: job.error ?? undefined,
      scheduledFor: job.scheduledFor ?? undefined,
      lockedAt: now,
      lockedBy: WORKER_ID,
      createdAt: job.createdAt,
      startedAt: job.startedAt ?? undefined,
      completedAt: job.completedAt ?? undefined,
    } as Job;
  });
}

/**
 * Mark a job as running
 */
export async function markJobRunning(jobId: string): Promise<void> {
  await db
    .update(jobQueue)
    .set({
      status: 'running',
      startedAt: new Date(),
      attempts: sql`${jobQueue.attempts} + 1`,
    })
    .where(eq(jobQueue.id, jobId));
}

/**
 * Mark a job as completed
 */
export async function markJobCompleted(
  jobId: string,
  result?: Record<string, unknown>
): Promise<void> {
  await db
    .update(jobQueue)
    .set({
      status: 'completed',
      completedAt: new Date(),
      result: result ?? null,
      lockedAt: null,
      lockedBy: null,
    })
    .where(eq(jobQueue.id, jobId));
}

/**
 * Mark a job as failed
 * Uses atomic update to prevent race conditions
 */
export async function markJobFailed(jobId: string, error: string): Promise<void> {
  // Use a transaction for atomic read-then-write
  await db.transaction(async (tx) => {
    const jobs = await tx.select().from(jobQueue).where(eq(jobQueue.id, jobId)).limit(1);

    if (jobs.length === 0) return;

    const job = jobs[0];
    const currentAttempts = job.attempts;
    const shouldRetry = currentAttempts < job.maxAttempts;

    if (shouldRetry) {
      // Calculate exponential backoff delay
      const backoffSeconds = 2 ** currentAttempts * 30; // 30s, 60s, 120s, etc.
      const scheduledFor = new Date(Date.now() + backoffSeconds * 1000);

      await tx
        .update(jobQueue)
        .set({
          status: 'pending', // Back to pending for retry
          error,
          scheduledFor,
          lockedAt: null,
          lockedBy: null,
        })
        .where(eq(jobQueue.id, jobId));

      console.log(
        `[Queue] Job ${jobId} failed, scheduling retry in ${backoffSeconds}s (attempt ${currentAttempts}/${job.maxAttempts})`
      );
    } else {
      await tx
        .update(jobQueue)
        .set({
          status: 'failed',
          error,
          completedAt: new Date(),
          lockedAt: null,
          lockedBy: null,
        })
        .where(eq(jobQueue.id, jobId));

      console.log(`[Queue] Job ${jobId} failed permanently after ${currentAttempts} attempts`);
    }
  });
}

/**
 * Get a job by ID
 */
export async function getJob(jobId: string): Promise<Job | null> {
  const jobs = await db.select().from(jobQueue).where(eq(jobQueue.id, jobId)).limit(1);

  if (jobs.length === 0) return null;

  const job = jobs[0];
  return {
    id: job.id,
    type: job.type as JobType,
    status: job.status as JobStatus,
    priority: job.priority,
    attempts: job.attempts,
    maxAttempts: job.maxAttempts,
    data: job.data,
    result: job.result,
    error: job.error ?? undefined,
    scheduledFor: job.scheduledFor ?? undefined,
    lockedAt: job.lockedAt ?? undefined,
    lockedBy: job.lockedBy ?? undefined,
    createdAt: job.createdAt,
    startedAt: job.startedAt ?? undefined,
    completedAt: job.completedAt ?? undefined,
  } as Job;
}

/**
 * Get pending job count
 */
export async function getPendingCount(type?: JobType): Promise<number> {
  const conditions = [eq(jobQueue.status, 'pending')];
  if (type) {
    conditions.push(eq(jobQueue.type, type));
  }

  const result = await db
    .select({ count: sql<number>`count(*)` })
    .from(jobQueue)
    .where(and(...conditions));

  return result[0]?.count ?? 0;
}

/**
 * Get running job count
 */
export async function getRunningCount(): Promise<number> {
  const result = await db
    .select({ count: sql<number>`count(*)` })
    .from(jobQueue)
    .where(eq(jobQueue.status, 'running'));

  return result[0]?.count ?? 0;
}

/**
 * Get queue statistics
 */
export async function getQueueStats(): Promise<{
  pending: number;
  running: number;
  completed: number;
  failed: number;
  byType: Record<JobType, number>;
}> {
  const statusCounts = await db
    .select({
      status: jobQueue.status,
      count: sql<number>`count(*)`,
    })
    .from(jobQueue)
    .groupBy(jobQueue.status);

  const typeCounts = await db
    .select({
      type: jobQueue.type,
      count: sql<number>`count(*)`,
    })
    .from(jobQueue)
    .where(eq(jobQueue.status, 'pending'))
    .groupBy(jobQueue.type);

  const stats = {
    pending: 0,
    running: 0,
    completed: 0,
    failed: 0,
    byType: {} as Record<JobType, number>,
  };

  for (const row of statusCounts) {
    const status = row.status as keyof typeof stats;
    if (status in stats && status !== 'byType') {
      stats[status] = row.count;
    }
  }

  for (const row of typeCounts) {
    stats.byType[row.type as JobType] = row.count;
  }

  return stats;
}

/**
 * Cancel a pending job
 */
export async function cancelJob(jobId: string): Promise<boolean> {
  const stmt = sqlite.prepare(`
    UPDATE job_queue 
    SET status = 'failed', error = 'Cancelled by user', completed_at = ?
    WHERE id = ? AND status = 'pending'
  `);
  const result = stmt.run(Math.floor(Date.now() / 1000), jobId);
  return result.changes > 0;
}

/**
 * Clean up old completed/failed jobs
 */
export async function cleanupOldJobs(olderThanDays = 7): Promise<number> {
  const cutoffSeconds = Math.floor((Date.now() - olderThanDays * 24 * 60 * 60 * 1000) / 1000);

  const stmt = sqlite.prepare(`
    DELETE FROM job_queue 
    WHERE (status = 'completed' OR status = 'failed') 
    AND completed_at <= ?
  `);
  const result = stmt.run(cutoffSeconds);
  return result.changes;
}

/**
 * Release stale locks (jobs that have been locked too long)
 * Also marks jobs as failed if they've exceeded max attempts
 */
export async function releaseStaleLocks(): Promise<number> {
  const lockExpirySeconds = Math.floor((Date.now() - LOCK_TIMEOUT_MS) / 1000);

  // First, mark jobs that have exceeded attempts as failed
  const failedStmt = sqlite.prepare(`
    UPDATE job_queue 
    SET status = 'failed', 
        error = 'Exceeded maximum retry attempts due to stale lock',
        completed_at = unixepoch(),
        locked_at = NULL, 
        locked_by = NULL
    WHERE status = 'running' 
    AND locked_at <= ?
    AND attempts >= max_attempts
  `);
  const failedResult = failedStmt.run(lockExpirySeconds);

  // Then, release locks on jobs that can still be retried
  const pendingStmt = sqlite.prepare(`
    UPDATE job_queue 
    SET status = 'pending', locked_at = NULL, locked_by = NULL
    WHERE status = 'running' 
    AND locked_at <= ?
    AND attempts < max_attempts
  `);
  const pendingResult = pendingStmt.run(lockExpirySeconds);

  const total = failedResult.changes + pendingResult.changes;
  if (total > 0) {
    console.log(
      `[Queue] Released ${pendingResult.changes} stale locks, marked ${failedResult.changes} as failed`
    );
  }
  return total;
}

/**
 * Initialize the job queue table
 * Creates the table if it doesn't exist (fallback for when migrations haven't run)
 * This is primarily for development/testing convenience
 */
export function initializeJobQueue(): void {
  // Note: In production, the table should be created via Drizzle migrations
  // This is a fallback to ensure the table exists
  try {
    sqlite.exec(`
      CREATE TABLE IF NOT EXISTS job_queue (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL CHECK (type IN ('scrape', 'ai-classify', 'notification', 'cleanup')),
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'completed', 'failed')),
        priority INTEGER NOT NULL DEFAULT 0,
        attempts INTEGER NOT NULL DEFAULT 0,
        max_attempts INTEGER NOT NULL DEFAULT 3,
        data TEXT,
        result TEXT,
        error TEXT,
        scheduled_for INTEGER,
        locked_at INTEGER,
        locked_by TEXT,
        created_at INTEGER NOT NULL DEFAULT (unixepoch()),
        started_at INTEGER,
        completed_at INTEGER
      );

      CREATE INDEX IF NOT EXISTS job_queue_status_idx ON job_queue(status);
      CREATE INDEX IF NOT EXISTS job_queue_type_idx ON job_queue(type);
      CREATE INDEX IF NOT EXISTS job_queue_priority_idx ON job_queue(priority);
      CREATE INDEX IF NOT EXISTS job_queue_scheduled_for_idx ON job_queue(scheduled_for);
      CREATE INDEX IF NOT EXISTS job_queue_status_priority_idx ON job_queue(status, priority);
      CREATE INDEX IF NOT EXISTS job_queue_locked_at_idx ON job_queue(locked_at);
    `);

    console.log('[Queue] Job queue table verified');
  } catch (error) {
    // Table likely already exists from migrations, which is fine
    console.log('[Queue] Job queue table already exists');
  }
}
