/**
 * Unit Tests for Job Queue
 * Tests for src/jobs/queue.ts
 *
 * Note: These tests use a simplified in-memory database setup
 * since the actual queue relies on the real database.
 */

import { Database } from 'bun:sqlite';
import { and, asc, desc, eq, isNull, lte, or, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as schema from '../../src/db/schema';

// ============================================================================
// Test Database Setup
// ============================================================================

interface TestQueueContext {
  sqlite: Database;
  db: ReturnType<typeof drizzle<typeof schema>>;
}

function createTestQueueDb(): TestQueueContext {
  const sqlite = new Database(':memory:');

  sqlite.exec('PRAGMA foreign_keys = ON;');

  // Create job_queue table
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
    CREATE INDEX IF NOT EXISTS job_queue_priority_idx ON job_queue(priority);
  `);

  const db = drizzle(sqlite, { schema });

  return { sqlite, db };
}

// ============================================================================
// Queue Helper Functions (Simplified versions for testing)
// ============================================================================

function generateJobId(): string {
  const timestamp = Date.now().toString(36);
  const random = Math.random().toString(36).substring(2, 8);
  return `job_${timestamp}_${random}`;
}

interface EnqueueOptions {
  priority?: number;
  maxAttempts?: number;
  delay?: number;
  scheduledFor?: Date;
}

async function enqueue<T extends Record<string, unknown>>(
  sqlite: Database,
  type: 'scrape' | 'ai-classify' | 'notification' | 'cleanup',
  data: T,
  options: EnqueueOptions = {}
): Promise<string> {
  const id = generateJobId();
  const priority = options.priority ?? 0;
  const maxAttempts = options.maxAttempts ?? 3;

  let scheduledFor = options.scheduledFor ?? new Date();
  if (options.delay && options.delay > 0) {
    scheduledFor = new Date(Date.now() + options.delay * 1000);
  }

  const stmt = sqlite.prepare(`
    INSERT INTO job_queue (id, type, status, priority, attempts, max_attempts, data, scheduled_for, created_at)
    VALUES (?, ?, 'pending', ?, 0, ?, ?, ?, ?)
  `);

  stmt.run(
    id,
    type,
    priority,
    maxAttempts,
    JSON.stringify(data),
    Math.floor(scheduledFor.getTime() / 1000),
    Math.floor(Date.now() / 1000)
  );

  return id;
}

interface Job {
  id: string;
  type: string;
  status: string;
  priority: number;
  attempts: number;
  maxAttempts: number;
  data: Record<string, unknown>;
  scheduledFor: Date | null;
  lockedAt: Date | null;
  lockedBy: string | null;
}

async function dequeue(sqlite: Database, types?: string[]): Promise<Job | null> {
  const now = Math.floor(Date.now() / 1000);
  const lockExpiry = now - 5 * 60; // 5 minute lock timeout
  const workerId = `worker-${process.pid}-${Date.now()}`;

  // Build query
  let whereClause =
    "status = 'pending' AND (scheduled_for IS NULL OR scheduled_for <= ?) AND (locked_at IS NULL OR locked_at <= ?)";
  const params: (string | number)[] = [now, lockExpiry];

  if (types && types.length > 0) {
    whereClause += ` AND type IN (${types.map(() => '?').join(',')})`;
    params.push(...types);
  }

  const selectStmt = sqlite.prepare(`
    SELECT * FROM job_queue 
    WHERE ${whereClause}
    ORDER BY priority DESC, created_at ASC
    LIMIT 1
  `);

  const row = selectStmt.get(...params) as
    | {
        id: string;
        type: string;
        status: string;
        priority: number;
        attempts: number;
        max_attempts: number;
        data: string;
        scheduled_for: number | null;
        locked_at: number | null;
        locked_by: string | null;
      }
    | undefined;

  if (!row) {
    return null;
  }

  // Lock the job
  const updateStmt = sqlite.prepare(`
    UPDATE job_queue SET locked_at = ?, locked_by = ?
    WHERE id = ?
  `);
  updateStmt.run(now, workerId, row.id);

  return {
    id: row.id,
    type: row.type,
    status: row.status,
    priority: row.priority,
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
    data: row.data ? JSON.parse(row.data) : {},
    scheduledFor: row.scheduled_for ? new Date(row.scheduled_for * 1000) : null,
    lockedAt: new Date(now * 1000),
    lockedBy: workerId,
  };
}

async function getJob(sqlite: Database, jobId: string): Promise<Job | null> {
  const stmt = sqlite.prepare('SELECT * FROM job_queue WHERE id = ?');
  const row = stmt.get(jobId) as
    | {
        id: string;
        type: string;
        status: string;
        priority: number;
        attempts: number;
        max_attempts: number;
        data: string;
        scheduled_for: number | null;
        locked_at: number | null;
        locked_by: string | null;
      }
    | undefined;

  if (!row) return null;

  return {
    id: row.id,
    type: row.type,
    status: row.status,
    priority: row.priority,
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
    data: row.data ? JSON.parse(row.data) : {},
    scheduledFor: row.scheduled_for ? new Date(row.scheduled_for * 1000) : null,
    lockedAt: row.locked_at ? new Date(row.locked_at * 1000) : null,
    lockedBy: row.locked_by,
  };
}

async function markJobRunning(sqlite: Database, jobId: string): Promise<void> {
  const stmt = sqlite.prepare(`
    UPDATE job_queue 
    SET status = 'running', started_at = ?, attempts = attempts + 1
    WHERE id = ?
  `);
  stmt.run(Math.floor(Date.now() / 1000), jobId);
}

async function markJobCompleted(
  sqlite: Database,
  jobId: string,
  result?: Record<string, unknown>
): Promise<void> {
  const stmt = sqlite.prepare(`
    UPDATE job_queue 
    SET status = 'completed', completed_at = ?, result = ?, locked_at = NULL, locked_by = NULL
    WHERE id = ?
  `);
  stmt.run(Math.floor(Date.now() / 1000), result ? JSON.stringify(result) : null, jobId);
}

async function markJobFailed(sqlite: Database, jobId: string, error: string): Promise<void> {
  const job = await getJob(sqlite, jobId);
  if (!job) return;

  const shouldRetry = job.attempts < job.maxAttempts;

  if (shouldRetry) {
    const backoffSeconds = 2 ** job.attempts * 30;
    const scheduledFor = Math.floor((Date.now() + backoffSeconds * 1000) / 1000);

    const stmt = sqlite.prepare(`
      UPDATE job_queue 
      SET status = 'pending', error = ?, scheduled_for = ?, locked_at = NULL, locked_by = NULL
      WHERE id = ?
    `);
    stmt.run(error, scheduledFor, jobId);
  } else {
    const stmt = sqlite.prepare(`
      UPDATE job_queue 
      SET status = 'failed', error = ?, completed_at = ?, locked_at = NULL, locked_by = NULL
      WHERE id = ?
    `);
    stmt.run(error, Math.floor(Date.now() / 1000), jobId);
  }
}

async function getPendingCount(sqlite: Database, type?: string): Promise<number> {
  let query = "SELECT COUNT(*) as count FROM job_queue WHERE status = 'pending'";
  const params: string[] = [];

  if (type) {
    query += ' AND type = ?';
    params.push(type);
  }

  const stmt = sqlite.prepare(query);
  const result = stmt.get(...params) as { count: number };
  return result.count;
}

// ============================================================================
// Test Suite
// ============================================================================

describe('Job Queue', () => {
  let ctx: TestQueueContext;

  beforeEach(() => {
    ctx = createTestQueueDb();
  });

  afterEach(() => {
    ctx.sqlite.close();
  });

  // ============================================================================
  // Enqueue Tests
  // ============================================================================
  describe('enqueue', () => {
    it('should enqueue a job with default options', async () => {
      const jobId = await enqueue(ctx.sqlite, 'scrape', { userId: 'user-1' });

      expect(jobId).toBeDefined();
      expect(jobId).toMatch(/^job_/);

      const job = await getJob(ctx.sqlite, jobId);
      expect(job).not.toBeNull();
      expect(job?.type).toBe('scrape');
      expect(job?.status).toBe('pending');
      expect(job?.priority).toBe(0);
      expect(job?.attempts).toBe(0);
      expect(job?.maxAttempts).toBe(3);
    });

    it('should enqueue a job with custom priority', async () => {
      const jobId = await enqueue(
        ctx.sqlite,
        'notification',
        { message: 'test' },
        { priority: 10 }
      );

      const job = await getJob(ctx.sqlite, jobId);
      expect(job?.priority).toBe(10);
    });

    it('should enqueue a job with custom max attempts', async () => {
      const jobId = await enqueue(
        ctx.sqlite,
        'ai-classify',
        { listingIds: [] },
        { maxAttempts: 5 }
      );

      const job = await getJob(ctx.sqlite, jobId);
      expect(job?.maxAttempts).toBe(5);
    });

    it('should enqueue a job with delay', async () => {
      const beforeTime = Date.now();
      const jobId = await enqueue(
        ctx.sqlite,
        'cleanup',
        { cleanupType: 'old-jobs' },
        { delay: 60 }
      );

      const job = await getJob(ctx.sqlite, jobId);
      expect(job?.scheduledFor).not.toBeNull();

      const scheduledTime = job?.scheduledFor?.getTime();
      expect(scheduledTime).toBeGreaterThan(beforeTime + 50000); // At least 50 seconds in future
    });

    it('should enqueue a job with specific scheduled time', async () => {
      const scheduledFor = new Date(Date.now() + 3600 * 1000); // 1 hour from now
      const jobId = await enqueue(ctx.sqlite, 'scrape', { userId: 'user-1' }, { scheduledFor });

      const job = await getJob(ctx.sqlite, jobId);
      // Allow for some time difference due to second-level precision
      const jobTime = job?.scheduledFor?.getTime() ?? 0;
      expect(Math.abs(jobTime - scheduledFor.getTime())).toBeLessThan(1000);
    });

    it('should store job data correctly', async () => {
      const data = {
        userId: 'user-123',
        sources: ['adzuna', 'stepstone'],
        searchParams: { keywords: 'developer', location: 'Berlin' },
      };

      const jobId = await enqueue(ctx.sqlite, 'scrape', data);
      const job = await getJob(ctx.sqlite, jobId);

      expect(job?.data).toEqual(data);
    });
  });

  // ============================================================================
  // Dequeue Tests
  // ============================================================================
  describe('dequeue', () => {
    it('should return null when queue is empty', async () => {
      const job = await dequeue(ctx.sqlite);
      expect(job).toBeNull();
    });

    it('should dequeue the next available job', async () => {
      const jobId = await enqueue(ctx.sqlite, 'scrape', { userId: 'user-1' });

      const job = await dequeue(ctx.sqlite);

      expect(job).not.toBeNull();
      expect(job?.id).toBe(jobId);
      expect(job?.type).toBe('scrape');
    });

    it('should lock the dequeued job', async () => {
      const jobId = await enqueue(ctx.sqlite, 'scrape', { userId: 'user-1' });

      const job = await dequeue(ctx.sqlite);

      expect(job?.lockedAt).not.toBeNull();
      expect(job?.lockedBy).toMatch(/^worker-/);
    });

    it('should filter by job type', async () => {
      await enqueue(ctx.sqlite, 'scrape', { userId: 'user-1' });
      await enqueue(ctx.sqlite, 'notification', { message: 'test' });
      await enqueue(ctx.sqlite, 'cleanup', { cleanupType: 'old-jobs' });

      const job = await dequeue(ctx.sqlite, ['notification', 'cleanup']);

      expect(job?.type).not.toBe('scrape');
      expect(['notification', 'cleanup']).toContain(job?.type);
    });

    it('should not dequeue jobs scheduled for the future', async () => {
      const scheduledFor = new Date(Date.now() + 3600 * 1000); // 1 hour from now
      await enqueue(ctx.sqlite, 'scrape', { userId: 'user-1' }, { scheduledFor });

      const job = await dequeue(ctx.sqlite);

      expect(job).toBeNull();
    });

    it('should dequeue jobs scheduled for now or past', async () => {
      const scheduledFor = new Date(Date.now() - 1000); // 1 second ago
      const jobId = await enqueue(ctx.sqlite, 'scrape', { userId: 'user-1' }, { scheduledFor });

      const job = await dequeue(ctx.sqlite);

      expect(job).not.toBeNull();
      expect(job?.id).toBe(jobId);
    });
  });

  // ============================================================================
  // Priority Ordering Tests
  // ============================================================================
  describe('priority ordering', () => {
    it('should dequeue higher priority jobs first', async () => {
      const lowPriorityId = await enqueue(
        ctx.sqlite,
        'scrape',
        { priority: 'low' },
        { priority: 1 }
      );
      const highPriorityId = await enqueue(
        ctx.sqlite,
        'scrape',
        { priority: 'high' },
        { priority: 10 }
      );
      const mediumPriorityId = await enqueue(
        ctx.sqlite,
        'scrape',
        { priority: 'medium' },
        { priority: 5 }
      );

      // Should get high priority first
      const job1 = await dequeue(ctx.sqlite);
      expect(job1?.id).toBe(highPriorityId);
      expect(job1?.data.priority).toBe('high');

      // Then medium priority
      const job2 = await dequeue(ctx.sqlite);
      expect(job2?.id).toBe(mediumPriorityId);
      expect(job2?.data.priority).toBe('medium');

      // Then low priority
      const job3 = await dequeue(ctx.sqlite);
      expect(job3?.id).toBe(lowPriorityId);
      expect(job3?.data.priority).toBe('low');
    });

    it('should respect FIFO order within same priority', async () => {
      // Add small delay between jobs to ensure different created_at timestamps
      const job1Id = await enqueue(ctx.sqlite, 'scrape', { order: 1 }, { priority: 5 });
      await new Promise((r) => setTimeout(r, 10));
      const job2Id = await enqueue(ctx.sqlite, 'scrape', { order: 2 }, { priority: 5 });
      await new Promise((r) => setTimeout(r, 10));
      const job3Id = await enqueue(ctx.sqlite, 'scrape', { order: 3 }, { priority: 5 });

      // Should get in order
      const first = await dequeue(ctx.sqlite);
      expect(first?.id).toBe(job1Id);

      const second = await dequeue(ctx.sqlite);
      expect(second?.id).toBe(job2Id);

      const third = await dequeue(ctx.sqlite);
      expect(third?.id).toBe(job3Id);
    });
  });

  // ============================================================================
  // Retry Logic Tests
  // ============================================================================
  describe('retry logic', () => {
    it('should increment attempts when marking as running', async () => {
      const jobId = await enqueue(ctx.sqlite, 'scrape', { userId: 'user-1' });

      await markJobRunning(ctx.sqlite, jobId);

      const job = await getJob(ctx.sqlite, jobId);
      expect(job?.attempts).toBe(1);
      expect(job?.status).toBe('running');
    });

    it('should retry failed job when attempts < maxAttempts', async () => {
      const jobId = await enqueue(ctx.sqlite, 'scrape', { userId: 'user-1' }, { maxAttempts: 3 });

      // First attempt fails
      await markJobRunning(ctx.sqlite, jobId);
      await markJobFailed(ctx.sqlite, jobId, 'Network error');

      const job = await getJob(ctx.sqlite, jobId);

      expect(job?.status).toBe('pending'); // Back to pending for retry
      expect(job?.scheduledFor).not.toBeNull(); // Scheduled for future
    });

    it('should mark as failed permanently when attempts >= maxAttempts', async () => {
      const jobId = await enqueue(ctx.sqlite, 'scrape', { userId: 'user-1' }, { maxAttempts: 1 });

      // Run and fail
      await markJobRunning(ctx.sqlite, jobId);
      await markJobFailed(ctx.sqlite, jobId, 'Permanent failure');

      const job = await getJob(ctx.sqlite, jobId);

      expect(job?.status).toBe('failed');
    });

    it('should calculate exponential backoff for retries', async () => {
      const jobId = await enqueue(ctx.sqlite, 'scrape', { userId: 'user-1' }, { maxAttempts: 5 });

      // First failure (attempt 1) - 30s backoff
      await markJobRunning(ctx.sqlite, jobId);
      const beforeFirst = Date.now();
      await markJobFailed(ctx.sqlite, jobId, 'Error 1');

      let job = await getJob(ctx.sqlite, jobId);
      expect(job?.scheduledFor?.getTime()).toBeGreaterThan(beforeFirst + 25000);

      // Second failure (attempt 2) - 60s backoff
      await markJobRunning(ctx.sqlite, jobId);
      const beforeSecond = Date.now();
      await markJobFailed(ctx.sqlite, jobId, 'Error 2');

      job = await getJob(ctx.sqlite, jobId);
      expect(job?.scheduledFor?.getTime()).toBeGreaterThan(beforeSecond + 55000);
    });
  });

  // ============================================================================
  // Job Status Tests
  // ============================================================================
  describe('job status', () => {
    it('should mark job as completed', async () => {
      const jobId = await enqueue(ctx.sqlite, 'scrape', { userId: 'user-1' });
      await markJobRunning(ctx.sqlite, jobId);

      await markJobCompleted(ctx.sqlite, jobId, { processed: 10 });

      const job = await getJob(ctx.sqlite, jobId);
      expect(job?.status).toBe('completed');
    });

    it('should store result when completed', async () => {
      const jobId = await enqueue(ctx.sqlite, 'scrape', { userId: 'user-1' });
      await markJobRunning(ctx.sqlite, jobId);

      const result = { jobsFound: 25, jobsCreated: 20 };
      await markJobCompleted(ctx.sqlite, jobId, result);

      // Check result was stored
      const stmt = ctx.sqlite.prepare('SELECT result FROM job_queue WHERE id = ?');
      const row = stmt.get(jobId) as { result: string };
      expect(JSON.parse(row.result)).toEqual(result);
    });

    it('should clear lock when completed', async () => {
      const jobId = await enqueue(ctx.sqlite, 'scrape', { userId: 'user-1' });
      await dequeue(ctx.sqlite); // This locks the job

      await markJobCompleted(ctx.sqlite, jobId);

      const job = await getJob(ctx.sqlite, jobId);
      expect(job?.lockedAt).toBeNull();
      expect(job?.lockedBy).toBeNull();
    });
  });

  // ============================================================================
  // Pending Count Tests
  // ============================================================================
  describe('getPendingCount', () => {
    it('should return 0 for empty queue', async () => {
      const count = await getPendingCount(ctx.sqlite);
      expect(count).toBe(0);
    });

    it('should count pending jobs', async () => {
      await enqueue(ctx.sqlite, 'scrape', { userId: 'user-1' });
      await enqueue(ctx.sqlite, 'scrape', { userId: 'user-2' });
      await enqueue(ctx.sqlite, 'notification', { message: 'test' });

      const count = await getPendingCount(ctx.sqlite);
      expect(count).toBe(3);
    });

    it('should filter by job type', async () => {
      await enqueue(ctx.sqlite, 'scrape', { userId: 'user-1' });
      await enqueue(ctx.sqlite, 'scrape', { userId: 'user-2' });
      await enqueue(ctx.sqlite, 'notification', { message: 'test' });

      const scrapeCount = await getPendingCount(ctx.sqlite, 'scrape');
      expect(scrapeCount).toBe(2);

      const notificationCount = await getPendingCount(ctx.sqlite, 'notification');
      expect(notificationCount).toBe(1);
    });

    it('should not count non-pending jobs', async () => {
      const jobId1 = await enqueue(ctx.sqlite, 'scrape', { userId: 'user-1' });
      await enqueue(ctx.sqlite, 'scrape', { userId: 'user-2' });

      // Complete one job
      await markJobRunning(ctx.sqlite, jobId1);
      await markJobCompleted(ctx.sqlite, jobId1);

      const count = await getPendingCount(ctx.sqlite);
      expect(count).toBe(1);
    });
  });
});
