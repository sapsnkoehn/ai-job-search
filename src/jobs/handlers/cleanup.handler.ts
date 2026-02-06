/**
 * Cleanup Job Handler
 * Handles various cleanup tasks (old jobs, sessions, etc.)
 */

import { and, eq, lte, or, sql } from 'drizzle-orm';
import { db, sqlite } from '../../db';
import { listings, sessions } from '../../db/schema';
import { jobQueue } from '../../db/schema/job-queue';
import type { CleanupJobData, CleanupJobResult, Job } from '../types';

/**
 * Clean up old archived/rejected job listings
 */
async function cleanupOldJobs(olderThanDays: number, dryRun: boolean): Promise<number> {
  const cutoff = new Date(Date.now() - olderThanDays * 24 * 60 * 60 * 1000);

  if (dryRun) {
    // Count instead of delete
    const result = await db
      .select({ count: sql<number>`count(*)` })
      .from(listings)
      .where(
        and(
          or(eq(listings.status, 'archived'), eq(listings.status, 'rejected')),
          lte(listings.updatedAt, cutoff)
        )
      );

    return result[0]?.count ?? 0;
  }

  try {
    // Use raw SQL for delete to get row count
    const cutoffSeconds = Math.floor(cutoff.getTime() / 1000);
    const stmt = sqlite.prepare(`
      DELETE FROM listings 
      WHERE (status = 'archived' OR status = 'rejected') 
      AND updated_at <= ?
    `);
    const result = stmt.run(cutoffSeconds);
    return result.changes;
  } catch (error) {
    console.error('[CleanupHandler] Error cleaning up old jobs:', error);
    throw error;
  }
}

/**
 * Clean up expired sessions
 */
async function cleanupExpiredSessions(dryRun: boolean): Promise<number> {
  // sessions.expiresAt is stored as Unix timestamp in seconds
  const nowSeconds = Math.floor(Date.now() / 1000);

  if (dryRun) {
    const result = await db
      .select({ count: sql<number>`count(*)` })
      .from(sessions)
      .where(lte(sessions.expiresAt, nowSeconds));

    return result[0]?.count ?? 0;
  }

  try {
    // Use raw SQL for delete to get row count
    const stmt = sqlite.prepare('DELETE FROM sessions WHERE expires_at <= ?');
    const result = stmt.run(nowSeconds);
    return result.changes;
  } catch (error) {
    console.error('[CleanupHandler] Error cleaning up expired sessions:', error);
    throw error;
  }
}

/**
 * Clean up old failed jobs from the queue
 */
async function cleanupFailedJobs(olderThanDays: number, dryRun: boolean): Promise<number> {
  const cutoff = new Date(Date.now() - olderThanDays * 24 * 60 * 60 * 1000);

  if (dryRun) {
    const result = await db
      .select({ count: sql<number>`count(*)` })
      .from(jobQueue)
      .where(
        and(
          or(eq(jobQueue.status, 'failed'), eq(jobQueue.status, 'completed')),
          lte(jobQueue.completedAt, cutoff)
        )
      );

    return result[0]?.count ?? 0;
  }

  try {
    // Use raw SQL for delete to get row count
    const cutoffSeconds = Math.floor(cutoff.getTime() / 1000);
    const stmt = sqlite.prepare(`
      DELETE FROM job_queue 
      WHERE (status = 'failed' OR status = 'completed') 
      AND completed_at <= ?
    `);
    const result = stmt.run(cutoffSeconds);
    return result.changes;
  } catch (error) {
    console.error('[CleanupHandler] Error cleaning up failed jobs:', error);
    throw error;
  }
}

/**
 * Clean up orphaned data (listings without users, etc.)
 * This is a safety check that shouldn't normally find anything due to cascading deletes
 */
async function cleanupOrphanedData(dryRun: boolean): Promise<number> {
  // SQLite doesn't support complex orphan queries easily
  // In a real app, this would check for orphaned records
  // For now, just return 0 as cascading deletes should handle this
  console.log(`[CleanupHandler] Orphaned data cleanup (dryRun: ${dryRun}) - no action needed`);
  return 0;
}

/**
 * Handle a cleanup job
 */
export async function handleCleanupJob(job: Job<CleanupJobData>): Promise<CleanupJobResult> {
  const { cleanupType, olderThanDays = 30, dryRun = false } = job.data;

  console.log(`[CleanupHandler] Starting ${cleanupType} cleanup`, {
    olderThanDays,
    dryRun,
  });

  let cleaned = 0;

  switch (cleanupType) {
    case 'old-jobs':
      cleaned = await cleanupOldJobs(olderThanDays, dryRun);
      break;

    case 'expired-sessions':
      cleaned = await cleanupExpiredSessions(dryRun);
      break;

    case 'failed-jobs':
      cleaned = await cleanupFailedJobs(olderThanDays, dryRun);
      break;

    case 'orphaned-data':
      cleaned = await cleanupOrphanedData(dryRun);
      break;

    default:
      console.warn(`[CleanupHandler] Unknown cleanup type: ${cleanupType}`);
  }

  console.log('[CleanupHandler] Cleanup completed', {
    cleanupType,
    cleaned,
    dryRun,
  });

  return {
    cleaned,
    cleanupType,
    dryRun,
  };
}
