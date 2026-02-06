/**
 * Job Status Types
 * Shared types for job queue status display
 */

// ============================================================================
// Job Type & Status Enums
// ============================================================================

/**
 * Types of jobs that can be queued
 */
export const JOB_TYPES = ['scrape', 'ai-classify', 'notification', 'cleanup'] as const;
export type JobType = (typeof JOB_TYPES)[number];

/**
 * Possible job statuses
 */
export const JOB_STATUSES = ['pending', 'running', 'completed', 'failed'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

// ============================================================================
// Job Display Types (for API responses)
// ============================================================================

/**
 * Job response type for API - includes human-friendly fields
 */
export interface JobResponse {
  id: string;
  type: JobType;
  status: JobStatus;
  priority: number;
  attempts: number;
  maxAttempts: number;
  /** Job data (search params, etc.) */
  data: Record<string, unknown> | null;
  /** Results when completed */
  result?: Record<string, unknown> | null;
  /** Error message when failed */
  error?: string;
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
  /** Human-friendly description, e.g., "Searching for 'software developer' on Adzuna, StepStone" */
  description: string;
  /** Progress message, e.g., "Found 34 jobs" or "Processing..." */
  progress?: string;
}

/**
 * Summary of job counts by status
 */
export interface JobSummary {
  pending: number;
  running: number;
  completed: number;
  failed: number;
}

// ============================================================================
// API Request/Response Types
// ============================================================================

/**
 * Query params for listing jobs
 */
export interface ListJobsQuery {
  /** Filter by status (comma-separated) */
  status?: string;
  /** Maximum number of jobs to return */
  limit?: number;
  /** Only include jobs newer than this (ISO date or ms since epoch) */
  since?: string;
}

/**
 * Response for GET /api/jobs
 */
export interface ListJobsResponse {
  jobs: JobResponse[];
  summary: JobSummary;
}

/**
 * Response for GET /api/jobs/:id
 */
export interface GetJobResponse {
  job: JobResponse;
}
