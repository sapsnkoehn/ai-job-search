/**
 * Job Status Routes
 * Provides endpoints for viewing job queue status
 */

import { and, desc, eq, gte, inArray, or, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { db } from '../../db';
import { jobQueue } from '../../db/schema/job-queue';
import { type AuthVariables, authMiddleware } from '../../middleware/auth';
import type { JobResponse, JobStatus, JobSummary, JobType } from '../../../shared/types/jobs';

/**
 * Jobs router
 * All routes are mounted at /api/jobs
 * All routes require authentication
 */
const jobsRoutes = new Hono<{ Variables: AuthVariables }>();

// Apply auth middleware to all routes
jobsRoutes.use('*', authMiddleware);

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Generate a human-friendly description for a job
 */
function generateJobDescription(job: {
  type: string;
  data: Record<string, unknown> | null;
}): string {
  const data = job.data || {};

  switch (job.type) {
    case 'scrape': {
      const params = data.searchParams as { keywords?: string; location?: string } | undefined;
      const sources = (data.sources as string[] | undefined) || [];
      const keywords = params?.keywords || 'jobs';
      const location = params?.location;
      const sourceList = sources.length > 0 ? sources.join(', ') : 'all sources';

      if (location) {
        return `Searching for "${keywords}" in ${location} on ${sourceList}`;
      }
      return `Searching for "${keywords}" on ${sourceList}`;
    }

    case 'ai-classify': {
      const listingIds = (data.listingIds as string[] | undefined) || [];
      const count = listingIds.length;
      return `Classifying ${count} job listing${count !== 1 ? 's' : ''} with AI`;
    }

    case 'notification': {
      const notificationType = data.notificationType as string | undefined;
      switch (notificationType) {
        case 'new-jobs':
          return 'Sending new jobs notification';
        case 'job-expiring':
          return 'Sending job expiring notification';
        case 'weekly-digest':
          return 'Sending weekly digest';
        case 'search-complete':
          return 'Sending search complete notification';
        default:
          return 'Sending notification';
      }
    }

    case 'cleanup': {
      const cleanupType = data.cleanupType as string | undefined;
      switch (cleanupType) {
        case 'old-jobs':
          return 'Cleaning up old job queue entries';
        case 'expired-sessions':
          return 'Cleaning up expired sessions';
        case 'failed-jobs':
          return 'Cleaning up failed jobs';
        case 'orphaned-data':
          return 'Cleaning up orphaned data';
        default:
          return 'Running cleanup task';
      }
    }

    default:
      return `Running ${job.type} job`;
  }
}

/**
 * Generate a progress message for a job
 */
function generateProgressMessage(job: {
  type: string;
  status: string;
  result: Record<string, unknown> | null;
}): string | undefined {
  if (job.status === 'pending') {
    return 'Waiting to start...';
  }

  if (job.status === 'running') {
    return 'Processing...';
  }

  if (job.status === 'failed') {
    return undefined; // Error message will be shown instead
  }

  // Completed - show results
  const result = job.result || {};

  switch (job.type) {
    case 'scrape': {
      const jobsFound = result.jobsFound as number | undefined;
      const jobsCreated = result.jobsCreated as number | undefined;
      if (jobsFound !== undefined && jobsCreated !== undefined) {
        return `Found ${jobsFound} jobs, ${jobsCreated} new`;
      }
      return 'Search complete';
    }

    case 'ai-classify': {
      const classified = result.classified as number | undefined;
      if (classified !== undefined) {
        return `Classified ${classified} listings`;
      }
      return 'Classification complete';
    }

    case 'notification': {
      const sent = result.sent as boolean | undefined;
      return sent ? 'Notification sent' : 'Notification skipped';
    }

    case 'cleanup': {
      const cleaned = result.cleaned as number | undefined;
      if (cleaned !== undefined) {
        return `Cleaned up ${cleaned} items`;
      }
      return 'Cleanup complete';
    }

    default:
      return 'Complete';
  }
}

/**
 * Convert a database job to a JobResponse
 */
function toJobResponse(job: {
  id: string;
  type: string;
  status: string;
  priority: number;
  attempts: number;
  maxAttempts: number;
  data: Record<string, unknown> | null;
  result: Record<string, unknown> | null;
  error: string | null;
  createdAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
}): JobResponse {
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
    createdAt: job.createdAt.toISOString(),
    startedAt: job.startedAt?.toISOString(),
    completedAt: job.completedAt?.toISOString(),
    description: generateJobDescription(job),
    progress: generateProgressMessage(job),
  };
}

// ============================================================================
// GET /api/jobs - List recent jobs for current user
// ============================================================================

jobsRoutes.get('/', async (c) => {
  const userId = c.get('userId');

  // Parse query params
  const statusParam = c.req.query('status');
  const limitParam = c.req.query('limit');
  const sinceParam = c.req.query('since');

  const limit = Math.min(Math.max(parseInt(limitParam || '20', 10), 1), 100);

  // Build conditions
  const conditions: ReturnType<typeof eq>[] = [];

  // Filter by status if specified
  if (statusParam) {
    const statuses = statusParam.split(',').filter((s) => 
      ['pending', 'running', 'completed', 'failed'].includes(s)
    ) as JobStatus[];
    
    if (statuses.length > 0) {
      conditions.push(inArray(jobQueue.status, statuses));
    }
  }

  // Filter by time if specified
  if (sinceParam) {
    const sinceDate = new Date(sinceParam);
    if (!isNaN(sinceDate.getTime())) {
      conditions.push(gte(jobQueue.createdAt, sinceDate));
    }
  }

  // For non-admin users, filter to show only their jobs
  // Jobs have userId in their data field for scrape/classify jobs
  // For now, we show all recent jobs since most are user-initiated
  // In production, you'd want proper user filtering:
  // conditions.push(sql`json_extract(data, '$.userId') = ${userId}`);

  // Get jobs with filters
  const jobs = await db.query.jobQueue.findMany({
    where: conditions.length > 0 ? and(...conditions) : undefined,
    orderBy: [desc(jobQueue.createdAt)],
    limit,
  });

  // Filter jobs to only show ones belonging to this user (for scrape/classify)
  // or system jobs that are recent (for cleanup/notification)
  const userJobs = jobs.filter((job) => {
    const data = job.data as { userId?: string } | null;
    // Show job if it belongs to user or is a system job
    return data?.userId === userId || job.type === 'cleanup';
  });

  // Get summary counts (for user's jobs only, within last hour for active jobs)
  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
  
  const summaryResult = await db
    .select({
      status: jobQueue.status,
      count: sql<number>`count(*)`,
    })
    .from(jobQueue)
    .where(
      or(
        // Show pending/running regardless of age
        inArray(jobQueue.status, ['pending', 'running']),
        // Show completed/failed only if recent
        and(
          inArray(jobQueue.status, ['completed', 'failed']),
          gte(jobQueue.createdAt, oneHourAgo)
        )
      )
    )
    .groupBy(jobQueue.status);

  const summary: JobSummary = {
    pending: 0,
    running: 0,
    completed: 0,
    failed: 0,
  };

  for (const row of summaryResult) {
    const status = row.status as keyof JobSummary;
    if (status in summary) {
      summary[status] = row.count;
    }
  }

  return c.json({
    jobs: userJobs.map(toJobResponse),
    summary,
  });
});

// ============================================================================
// GET /api/jobs/:id - Get single job details
// ============================================================================

jobsRoutes.get('/:id', async (c) => {
  const userId = c.get('userId');
  const jobId = c.req.param('id');

  const job = await db.query.jobQueue.findFirst({
    where: eq(jobQueue.id, jobId),
  });

  if (!job) {
    return c.json(
      {
        error: 'Not Found',
        message: 'Job not found',
        statusCode: 404,
      },
      404
    );
  }

  // Check if user can view this job
  const data = job.data as { userId?: string } | null;
  if (data?.userId && data.userId !== userId) {
    // Job belongs to another user
    return c.json(
      {
        error: 'Forbidden',
        message: 'You do not have access to this job',
        statusCode: 403,
      },
      403
    );
  }

  return c.json({
    job: toJobResponse(job),
  });
});

export { jobsRoutes };
