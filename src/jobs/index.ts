/**
 * Job Queue System
 * Export module for job queue, processor, and scheduler
 */

// Types
export type {
  JobType,
  JobStatus,
  BaseJob,
  Job,
  ScrapeJobData,
  ClassifyJobData,
  NotificationJobData,
  CleanupJobData,
  ScrapeJobResult,
  ClassifyJobResult,
  NotificationJobResult,
  CleanupJobResult,
  EnqueueOptions,
  ProcessOptions,
  JobHandler,
  JobHandlers,
} from './types';

// Queue functions
export {
  enqueue,
  enqueueScrapeJob,
  enqueueClassifyJob,
  enqueueNotificationJob,
  enqueueCleanupJob,
  dequeue,
  getJob,
  getPendingCount,
  getRunningCount,
  getQueueStats,
  cancelJob,
  cleanupOldJobs,
  initializeJobQueue,
} from './queue';

// Processor functions
export {
  startProcessor,
  stopProcessor,
  isProcessorRunning,
  getProcessorStatus,
  registerHandler,
  processNow,
} from './processor';

// Scheduler functions
export {
  startScheduler,
  stopScheduler,
  isSchedulerRunning,
  triggerSearchNow,
  getSchedulerStatus,
} from './scheduler';

// Handler exports (for testing/custom use)
export { handleScrapeJob } from './handlers/scrape.handler';
export {
  handleClassifyJob,
  classifyListingsDirectly,
  classificationService,
  type ExtendedClassifyJobResult,
} from './handlers/classify.handler';
export type { ClassificationResult } from './handlers/classify.handler';
export { handleNotificationJob, buildNotificationContent } from './handlers/notification.handler';
export { handleCleanupJob } from './handlers/cleanup.handler';

// ============================================================================
// Job System Initialization
// ============================================================================

import { startProcessor, stopProcessor } from './processor';
import { initializeJobQueue } from './queue';
import { startScheduler, stopScheduler } from './scheduler';

/**
 * Options for initializing the job system
 */
export interface JobSystemOptions {
  /** Enable job processing */
  enableProcessor?: boolean;
  /** Enable scheduler */
  enableScheduler?: boolean;
  /** Processor concurrency */
  processorConcurrency?: number;
  /** Processor poll interval in ms */
  processorPollInterval?: number;
  /** Scheduler poll interval in ms */
  schedulerPollInterval?: number;
}

/**
 * Default job system options
 */
const DEFAULT_JOB_SYSTEM_OPTIONS: Required<JobSystemOptions> = {
  enableProcessor: true,
  enableScheduler: true,
  processorConcurrency: 2,
  processorPollInterval: 5000,
  schedulerPollInterval: 5 * 60 * 1000,
};

let isInitialized = false;

/**
 * Initialize and start the job system
 */
export function initializeJobSystem(options: JobSystemOptions = {}): void {
  if (isInitialized) {
    console.log('[JobSystem] Already initialized');
    return;
  }

  const opts = { ...DEFAULT_JOB_SYSTEM_OPTIONS, ...options };

  console.log('[JobSystem] Initializing job system...');

  // Initialize the job queue table
  initializeJobQueue();

  // Start the processor if enabled
  if (opts.enableProcessor) {
    startProcessor({
      concurrency: opts.processorConcurrency,
      pollInterval: opts.processorPollInterval,
    });
  }

  // Start the scheduler if enabled
  if (opts.enableScheduler) {
    startScheduler(opts.schedulerPollInterval);
  }

  isInitialized = true;
  console.log('[JobSystem] Job system initialized');
}

/**
 * Shutdown the job system gracefully
 */
export function shutdownJobSystem(): void {
  if (!isInitialized) {
    console.log('[JobSystem] Not initialized');
    return;
  }

  console.log('[JobSystem] Shutting down job system...');

  // Stop the scheduler first
  stopScheduler();

  // Stop the processor
  stopProcessor();

  isInitialized = false;
  console.log('[JobSystem] Job system shutdown complete');
}

/**
 * Check if job system is initialized
 */
export function isJobSystemInitialized(): boolean {
  return isInitialized;
}
