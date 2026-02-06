/**
 * Saved Searches Routes
 * Handles CRUD operations for saved job searches
 */

import { zValidator } from '@hono/zod-validator';
import { and, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { nanoid } from 'nanoid';
import { db } from '../../db';
import { savedSearches } from '../../db/schema/saved-searches';
import { enqueueScrapeJob } from '../../jobs';
import { type AuthVariables, authMiddleware } from '../../middleware/auth';
import type { ScraperType } from '../../scrapers/types';
import { createSearchSchema, updateSearchSchema } from '../validators/searches.validators';

/**
 * Searches router
 * All routes are mounted at /api/searches
 * All routes require authentication
 */
const searchesRoutes = new Hono<{ Variables: AuthVariables }>();

// Apply auth middleware to all routes
searchesRoutes.use('*', authMiddleware);

// ============================================================================
// GET /api/searches - List user's saved searches
// ============================================================================

searchesRoutes.get('/', async (c) => {
  const userId = c.get('userId');

  const searches = await db.query.savedSearches.findMany({
    where: eq(savedSearches.userId, userId),
    orderBy: (savedSearches, { desc }) => [desc(savedSearches.createdAt)],
  });

  return c.json({ searches });
});

// ============================================================================
// POST /api/searches - Create saved search
// ============================================================================

searchesRoutes.post('/', zValidator('json', createSearchSchema), async (c) => {
  const userId = c.get('userId');
  const data = c.req.valid('json');

  const searchId = nanoid();

  // Calculate next run time based on schedule
  const nextRunAt = calculateNextRunTime(data.schedule);

  const [newSearch] = await db
    .insert(savedSearches)
    .values({
      id: searchId,
      userId,
      name: data.name,
      description: data.description || null,
      searchParams: data.searchParams,
      sources: data.sources,
      schedule: data.schedule,
      isActive: data.isActive,
      notifyOnResults: data.notifyOnResults,
      minRelevanceScore: data.minRelevanceScore,
      nextRunAt,
    })
    .returning();

  return c.json({ search: newSearch }, 201);
});

// ============================================================================
// GET /api/searches/:id - Get single saved search
// ============================================================================

searchesRoutes.get('/:id', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');

  const search = await db.query.savedSearches.findFirst({
    where: and(eq(savedSearches.id, id), eq(savedSearches.userId, userId)),
  });

  if (!search) {
    return c.json(
      {
        error: 'Not Found',
        message: 'Saved search not found',
        statusCode: 404,
      },
      404
    );
  }

  return c.json({ search });
});

// ============================================================================
// PUT /api/searches/:id - Update saved search
// ============================================================================

searchesRoutes.put('/:id', zValidator('json', updateSearchSchema), async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  const updates = c.req.valid('json');

  // Check if search exists and belongs to user
  const existingSearch = await db.query.savedSearches.findFirst({
    where: and(eq(savedSearches.id, id), eq(savedSearches.userId, userId)),
  });

  if (!existingSearch) {
    return c.json(
      {
        error: 'Not Found',
        message: 'Saved search not found',
        statusCode: 404,
      },
      404
    );
  }

  // Recalculate next run time if schedule changed
  let nextRunAt = existingSearch.nextRunAt;
  if (updates.schedule && updates.schedule !== existingSearch.schedule) {
    nextRunAt = calculateNextRunTime(updates.schedule);
  }

  // Update search
  const [updatedSearch] = await db
    .update(savedSearches)
    .set({
      ...updates,
      nextRunAt,
      updatedAt: new Date(),
    })
    .where(eq(savedSearches.id, id))
    .returning();

  return c.json({ search: updatedSearch });
});

// ============================================================================
// DELETE /api/searches/:id - Delete saved search
// ============================================================================

searchesRoutes.delete('/:id', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');

  // Check if search exists and belongs to user
  const existingSearch = await db.query.savedSearches.findFirst({
    where: and(eq(savedSearches.id, id), eq(savedSearches.userId, userId)),
  });

  if (!existingSearch) {
    return c.json(
      {
        error: 'Not Found',
        message: 'Saved search not found',
        statusCode: 404,
      },
      404
    );
  }

  // Delete search
  await db.delete(savedSearches).where(eq(savedSearches.id, id));

  return c.json({ message: 'Saved search deleted' });
});

// ============================================================================
// POST /api/searches/:id/run - Run a saved search
// ============================================================================

searchesRoutes.post('/:id/run', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');

  // Check if search exists and belongs to user
  const existingSearch = await db.query.savedSearches.findFirst({
    where: and(eq(savedSearches.id, id), eq(savedSearches.userId, userId)),
  });

  if (!existingSearch) {
    return c.json(
      {
        error: 'Not Found',
        message: 'Saved search not found',
        statusCode: 404,
      },
      404
    );
  }

  // Validate search has required parameters
  const searchParams = existingSearch.searchParams as {
    keywords?: string;
    location?: string;
  } | null;
  if (!searchParams || !searchParams.keywords) {
    return c.json(
      {
        error: 'Bad Request',
        message: 'Search is missing required keywords parameter',
        statusCode: 400,
      },
      400
    );
  }

  // Validate sources
  const sources = existingSearch.sources as ScraperType[] | null;
  if (!sources || sources.length === 0) {
    return c.json(
      {
        error: 'Bad Request',
        message: 'Search must have at least one source configured',
        statusCode: 400,
      },
      400
    );
  }

  // Enqueue the actual scrape job
  const jobId = await enqueueScrapeJob({
    userId,
    searchId: id,
    sources,
    searchParams: {
      keywords: searchParams.keywords,
      location: searchParams.location,
    },
  });

  console.log(
    `[SearchesRoutes] Enqueued scrape job ${jobId} for search ${id} (${existingSearch.name})`
  );

  // Update last run time and run count
  await db
    .update(savedSearches)
    .set({
      lastRunAt: new Date(),
      runCount: existingSearch.runCount + 1,
      nextRunAt: calculateNextRunTime(existingSearch.schedule),
      updatedAt: new Date(),
    })
    .where(eq(savedSearches.id, id));

  return c.json({
    message: 'Search job queued successfully',
    jobId,
    search: {
      id: existingSearch.id,
      name: existingSearch.name,
      searchParams: existingSearch.searchParams,
      sources: existingSearch.sources,
    },
  });
});

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Calculate the next run time based on schedule
 */
function calculateNextRunTime(schedule: string): Date {
  const now = new Date();

  switch (schedule) {
    case 'hourly':
      return new Date(now.getTime() + 60 * 60 * 1000);
    case 'daily':
      return new Date(now.getTime() + 24 * 60 * 60 * 1000);
    case 'weekly':
      return new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    default:
      // For manual or unknown, set far in the future (won't auto-run)
      return new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000);
  }
}

export { searchesRoutes };
