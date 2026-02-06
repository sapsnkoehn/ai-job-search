/**
 * Job Scheduler
 * Cron-like scheduler for periodic jobs
 */

import { and, eq, lte, ne } from 'drizzle-orm';
import { db } from '../db';
import { savedSearches } from '../db/schema';
import type { ScheduleOption } from '../db/schema/saved-searches';
import type { ScraperType } from '../scrapers/types';
import { enqueueCleanupJob, enqueueScrapeJob } from './queue';
import type { CleanupJobData, ScrapeJobData } from './types';

// ============================================================================
// Scheduler Configuration
// ============================================================================

/**
 * Schedule intervals in milliseconds
 */
const SCHEDULE_INTERVALS: Record<ScheduleOption, number> = {
  hourly: 60 * 60 * 1000, // 1 hour
  daily: 24 * 60 * 60 * 1000, // 24 hours
  weekly: 7 * 24 * 60 * 60 * 1000, // 7 days
  manual: 0, // Never auto-run
};

/**
 * Default poll interval (check for due searches every 5 minutes)
 */
const DEFAULT_POLL_INTERVAL = 5 * 60 * 1000;

/**
 * Cleanup job interval (run daily)
 */
const CLEANUP_INTERVAL = 24 * 60 * 60 * 1000;

// ============================================================================
// Scheduler State
// ============================================================================

let isRunning = false;
let schedulerTimer: ReturnType<typeof setInterval> | null = null;
let cleanupTimer: ReturnType<typeof setInterval> | null = null;
let lastCleanupRun: Date | null = null;

// ============================================================================
// Scheduler Functions
// ============================================================================

/**
 * Calculate next run time based on schedule
 */
function calculateNextRunTime(schedule: ScheduleOption, lastRun?: Date | null): Date {
  const interval = SCHEDULE_INTERVALS[schedule];
  if (interval === 0) {
    // Manual schedule - return far future date
    return new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
  }

  const baseTime = lastRun ? lastRun.getTime() : Date.now();
  return new Date(baseTime + interval);
}

/**
 * Check and enqueue scheduled scrape jobs
 */
async function checkScheduledSearches(): Promise<void> {
  const now = new Date();

  try {
    // Find active searches that are due to run
    const dueSearches = await db
      .select()
      .from(savedSearches)
      .where(
        and(
          eq(savedSearches.isActive, true),
          ne(savedSearches.schedule, 'manual'),
          lte(savedSearches.nextRunAt, now)
        )
      );

    console.log(`[Scheduler] Found ${dueSearches.length} searches due to run`);

    for (const search of dueSearches) {
      try {
        // Parse search params and sources
        const searchParams = (search.searchParams ?? {}) as Record<string, unknown>;
        const sources = (search.sources ?? ['adzuna']) as ScraperType[];

        // Create scrape job data
        const jobData: ScrapeJobData = {
          userId: search.userId,
          searchId: search.id,
          sources,
          searchParams: {
            keywords: (searchParams.keywords as string) || '',
            location: searchParams.location as string | undefined,
            radius: searchParams.radius as number | undefined,
            remote: searchParams.remote as boolean | undefined,
            maxAge: searchParams.maxAge as number | undefined,
          },
        };

        // Enqueue the scrape job
        const jobId = await enqueueScrapeJob(jobData);
        console.log(`[Scheduler] Enqueued scrape job ${jobId} for search ${search.id}`);

        // Update next run time
        const nextRunAt = calculateNextRunTime(search.schedule, now);
        await db
          .update(savedSearches)
          .set({
            nextRunAt,
            updatedAt: now,
          })
          .where(eq(savedSearches.id, search.id));
      } catch (error) {
        console.error(`[Scheduler] Error processing search ${search.id}:`, error);
      }
    }
  } catch (error) {
    console.error('[Scheduler] Error checking scheduled searches:', error);
  }
}

/**
 * Run periodic cleanup jobs
 */
async function runCleanupJobs(): Promise<void> {
  console.log('[Scheduler] Running periodic cleanup jobs');

  try {
    // Clean up old archived/rejected jobs (older than 30 days)
    await enqueueCleanupJob({
      cleanupType: 'old-jobs',
      olderThanDays: 30,
      dryRun: false,
    });

    // Clean up expired sessions
    await enqueueCleanupJob({
      cleanupType: 'expired-sessions',
      dryRun: false,
    });

    // Clean up old completed/failed jobs from queue (older than 7 days)
    await enqueueCleanupJob({
      cleanupType: 'failed-jobs',
      olderThanDays: 7,
      dryRun: false,
    });

    lastCleanupRun = new Date();
    console.log('[Scheduler] Cleanup jobs enqueued');
  } catch (error) {
    console.error('[Scheduler] Error running cleanup jobs:', error);
  }
}

/**
 * Main scheduler tick
 */
async function schedulerTick(): Promise<void> {
  if (!isRunning) return;

  try {
    await checkScheduledSearches();
  } catch (error) {
    console.error('[Scheduler] Error in scheduler tick:', error);
  }
}

/**
 * Start the scheduler
 */
export function startScheduler(pollInterval: number = DEFAULT_POLL_INTERVAL): void {
  if (isRunning) {
    console.log('[Scheduler] Already running');
    return;
  }

  isRunning = true;

  console.log('[Scheduler] Starting job scheduler', {
    pollInterval: `${pollInterval / 1000}s`,
    cleanupInterval: `${CLEANUP_INTERVAL / (60 * 60 * 1000)}h`,
  });

  // Run initial check (don't await, but catch errors)
  schedulerTick().catch((err) => {
    console.error('[Scheduler] Error in initial tick:', err);
  });

  // Start polling for scheduled searches
  schedulerTimer = setInterval(() => {
    schedulerTick().catch((err) => {
      console.error('[Scheduler] Error in scheduler tick:', err);
    });
  }, pollInterval);

  // Start cleanup job runner
  cleanupTimer = setInterval(() => {
    runCleanupJobs().catch((err) => {
      console.error('[Scheduler] Error in cleanup jobs:', err);
    });
  }, CLEANUP_INTERVAL);

  // Run initial cleanup if never run
  if (!lastCleanupRun) {
    runCleanupJobs().catch((err) => {
      console.error('[Scheduler] Error in initial cleanup:', err);
    });
  }

  console.log('[Scheduler] Job scheduler started');
}

/**
 * Stop the scheduler
 */
export function stopScheduler(): void {
  if (!isRunning) {
    console.log('[Scheduler] Not running');
    return;
  }

  console.log('[Scheduler] Stopping job scheduler...');
  isRunning = false;

  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }

  if (cleanupTimer) {
    clearInterval(cleanupTimer);
    cleanupTimer = null;
  }

  console.log('[Scheduler] Job scheduler stopped');
}

/**
 * Check if scheduler is running
 */
export function isSchedulerRunning(): boolean {
  return isRunning;
}

/**
 * Manually trigger a saved search to run now
 */
export async function triggerSearchNow(searchId: string): Promise<string | null> {
  try {
    const searches = await db
      .select()
      .from(savedSearches)
      .where(eq(savedSearches.id, searchId))
      .limit(1);

    if (searches.length === 0) {
      console.error(`[Scheduler] Search ${searchId} not found`);
      return null;
    }

    const search = searches[0];
    const searchParams = (search.searchParams ?? {}) as Record<string, unknown>;
    const sources = (search.sources ?? ['adzuna']) as ScraperType[];

    const jobData: ScrapeJobData = {
      userId: search.userId,
      searchId: search.id,
      sources,
      searchParams: {
        keywords: (searchParams.keywords as string) || '',
        location: searchParams.location as string | undefined,
        radius: searchParams.radius as number | undefined,
        remote: searchParams.remote as boolean | undefined,
        maxAge: searchParams.maxAge as number | undefined,
      },
    };

    const jobId = await enqueueScrapeJob(jobData, { priority: 20 }); // High priority
    console.log(`[Scheduler] Manually triggered scrape job ${jobId} for search ${searchId}`);

    return jobId;
  } catch (error) {
    console.error(`[Scheduler] Error triggering search ${searchId}:`, error);
    return null;
  }
}

/**
 * Get scheduler status
 */
export function getSchedulerStatus(): {
  running: boolean;
  lastCleanupRun: Date | null;
} {
  return {
    running: isRunning,
    lastCleanupRun,
  };
}
