/**
 * Job Processor
 * Processes jobs from the queue by calling appropriate handlers
 */

import { handleClassifyJob } from './handlers/classify.handler';
import { handleCleanupJob } from './handlers/cleanup.handler';
import { handleNotificationJob } from './handlers/notification.handler';
import { handleScrapeJob } from './handlers/scrape.handler';
import {
  dequeue,
  getQueueStats,
  markJobCompleted,
  markJobFailed,
  markJobRunning,
  releaseStaleLocks,
} from './queue';
import type { Job, JobHandler, JobHandlers, JobType, ProcessOptions } from './types';

// ============================================================================
// Processor Configuration
// ============================================================================

/**
 * Default process options
 */
const DEFAULT_OPTIONS: Required<ProcessOptions> = {
  concurrency: 2,
  pollInterval: 5000, // 5 seconds
  lockTimeout: 300000, // 5 minutes
  types: [],
};

/**
 * Job handlers registry
 */
const handlers: JobHandlers = {
  scrape: handleScrapeJob as JobHandler,
  'ai-classify': handleClassifyJob as JobHandler,
  notification: handleNotificationJob as JobHandler,
  cleanup: handleCleanupJob as JobHandler,
};

// ============================================================================
// Processor State
// ============================================================================

let isRunning = false;
let processingCount = 0;
let pollTimer: ReturnType<typeof setInterval> | null = null;
let staleLockTimer: ReturnType<typeof setInterval> | null = null;
let options: Required<ProcessOptions> = DEFAULT_OPTIONS;

// ============================================================================
// Processor Functions
// ============================================================================

/**
 * Process a single job
 */
async function processJob(job: Job): Promise<void> {
  const handler = handlers[job.type];

  if (!handler) {
    console.error(`[Processor] No handler registered for job type: ${job.type}`);
    await markJobFailed(job.id, `No handler for job type: ${job.type}`);
    return;
  }

  try {
    console.log(
      `[Processor] Starting job ${job.id} (type: ${job.type}, attempt: ${job.attempts + 1}/${job.maxAttempts})`
    );

    // Mark job as running
    await markJobRunning(job.id);

    // Execute the handler
    const startTime = Date.now();
    const result = await handler(job);
    const duration = Date.now() - startTime;

    // Mark job as completed
    await markJobCompleted(job.id, result as Record<string, unknown>);

    console.log(`[Processor] Job ${job.id} completed in ${duration}ms`);
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error(`[Processor] Job ${job.id} failed:`, errorMessage);
    await markJobFailed(job.id, errorMessage);
  }
}

/**
 * Poll for available jobs and process them
 */
async function poll(): Promise<void> {
  if (!isRunning) return;
  if (processingCount >= options.concurrency) return;

  try {
    // Dequeue a job
    const typesToProcess = options.types.length > 0 ? options.types : undefined;
    const job = await dequeue(typesToProcess);

    if (!job) return;

    // Process the job (track count properly)
    processingCount++;

    // Use void to indicate we're intentionally not awaiting
    void processJob(job)
      .catch((err) => {
        console.error(`[Processor] Unhandled error in job ${job.id}:`, err);
      })
      .finally(() => {
        processingCount--;
        // After completing a job, try to get another if we're still running
        if (isRunning && processingCount < options.concurrency) {
          // Use setTimeout(0) instead of setImmediate for better compatibility
          setTimeout(() => poll(), 0);
        }
      });

    // If we have more capacity, try to get another job immediately
    if (processingCount < options.concurrency) {
      // Use setTimeout(0) instead of setImmediate for better compatibility
      setTimeout(() => poll(), 0);
    }
  } catch (error) {
    console.error('[Processor] Poll error:', error);
  }
}

/**
 * Start the job processor
 */
export function startProcessor(opts: ProcessOptions = {}): void {
  if (isRunning) {
    console.log('[Processor] Already running');
    return;
  }

  options = { ...DEFAULT_OPTIONS, ...opts };
  isRunning = true;

  console.log('[Processor] Starting job processor', {
    concurrency: options.concurrency,
    pollInterval: options.pollInterval,
    types: options.types.length > 0 ? options.types : 'all',
  });

  // Start polling for jobs
  poll();
  pollTimer = setInterval(poll, options.pollInterval);

  // Start stale lock cleanup (every 2 minutes)
  staleLockTimer = setInterval(
    async () => {
      try {
        const released = await releaseStaleLocks();
        if (released > 0) {
          console.log(`[Processor] Released ${released} stale locks`);
        }
      } catch (error) {
        console.error('[Processor] Error releasing stale locks:', error);
      }
    },
    2 * 60 * 1000
  );

  console.log('[Processor] Job processor started');
}

/**
 * Stop the job processor
 */
export function stopProcessor(): void {
  if (!isRunning) {
    console.log('[Processor] Not running');
    return;
  }

  console.log('[Processor] Stopping job processor...');
  isRunning = false;

  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }

  if (staleLockTimer) {
    clearInterval(staleLockTimer);
    staleLockTimer = null;
  }

  console.log('[Processor] Job processor stopped');
}

/**
 * Check if processor is running
 */
export function isProcessorRunning(): boolean {
  return isRunning;
}

/**
 * Get processor status
 */
export async function getProcessorStatus(): Promise<{
  running: boolean;
  processing: number;
  concurrency: number;
  queueStats: Awaited<ReturnType<typeof getQueueStats>>;
}> {
  return {
    running: isRunning,
    processing: processingCount,
    concurrency: options.concurrency,
    queueStats: await getQueueStats(),
  };
}

/**
 * Register a custom job handler
 */
export function registerHandler(type: JobType, handler: JobHandler): void {
  handlers[type] = handler;
  console.log(`[Processor] Registered handler for job type: ${type}`);
}

/**
 * Process jobs immediately (bypass polling)
 * Useful for testing or manual triggering
 */
export async function processNow(count = 1): Promise<number> {
  let processed = 0;
  const typesToProcess = options.types.length > 0 ? options.types : undefined;

  for (let i = 0; i < count; i++) {
    const job = await dequeue(typesToProcess);
    if (!job) break;

    await processJob(job);
    processed++;
  }

  return processed;
}
