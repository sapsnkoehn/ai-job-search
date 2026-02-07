/**
 * Listings Routes
 * Handles CRUD operations for job listings
 */

import { zValidator } from '@hono/zod-validator';
import { and, asc, count, desc, eq, gte, inArray, like, lte, or, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { db } from '../../db';
import { type JobSource, type ListingStatus, listings } from '../../db/schema/listings';
import { userPreferences } from '../../db/schema/user-preferences';
import { type AuthVariables, authMiddleware } from '../../middleware/auth';
import { bulkOperationRateLimiter } from '../../middleware/rate-limit';
import { classificationService } from '../../services/classification.service';
import {
  bulkDeleteSchema,
  bulkUpdateSchema,
  listListingsQuerySchema,
  updateListingSchema,
} from '../validators/listings.validators';

/**
 * Listings router
 * All routes are mounted at /api/listings
 * All routes require authentication
 */
const listingsRoutes = new Hono<{ Variables: AuthVariables }>();

// Apply auth middleware to all routes
listingsRoutes.use('*', authMiddleware);

/**
 * Escape special characters in LIKE patterns to prevent SQL injection issues
 * Escapes %, _, and \ characters
 */
function escapeLikePattern(input: string): string {
  return input.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}

// ============================================================================
// GET /api/listings/stats - Get listing statistics
// Must be defined before /:id to avoid route conflicts
// ============================================================================

listingsRoutes.get('/stats', async (c) => {
  const userId = c.get('userId');

  // Get total count
  const [totalResult] = await db
    .select({ count: count() })
    .from(listings)
    .where(eq(listings.userId, userId));

  const total = totalResult?.count ?? 0;

  // Get counts by status
  const statusCounts = await db
    .select({
      status: listings.status,
      count: count(),
    })
    .from(listings)
    .where(eq(listings.userId, userId))
    .groupBy(listings.status);

  const byStatus: Record<string, number> = {};
  for (const item of statusCounts) {
    byStatus[item.status] = item.count;
  }

  // Get counts by source
  const sourceCounts = await db
    .select({
      source: listings.source,
      count: count(),
    })
    .from(listings)
    .where(eq(listings.userId, userId))
    .groupBy(listings.source);

  const bySource: Record<string, number> = {};
  for (const item of sourceCounts) {
    bySource[item.source] = item.count;
  }

  // Get average relevance score
  const [avgResult] = await db
    .select({
      avgScore: sql<number>`avg(${listings.relevanceScore})`,
    })
    .from(listings)
    .where(and(eq(listings.userId, userId), sql`${listings.relevanceScore} IS NOT NULL`));

  const avgScore = avgResult?.avgScore ? Math.round(avgResult.avgScore * 100) / 100 : null;

  return c.json({
    total,
    byStatus,
    bySource,
    avgScore,
  });
});

// ============================================================================
// POST /api/listings/bulk-update - Bulk update listings
// Must be defined before /:id to avoid route conflicts
// Rate limited to prevent abuse
// ============================================================================

listingsRoutes.post(
  '/bulk-update',
  bulkOperationRateLimiter,
  zValidator('json', bulkUpdateSchema),
  async (c) => {
    const userId = c.get('userId');
    const { ids, updates } = c.req.valid('json');

    // Verify all listings belong to user
    const existingListings = await db
      .select({ id: listings.id })
      .from(listings)
      .where(and(inArray(listings.id, ids), eq(listings.userId, userId)));

    const validIds = existingListings.map((l) => l.id);

    if (validIds.length === 0) {
      return c.json(
        {
          error: 'Not Found',
          message: 'No valid listings found',
          statusCode: 404,
        },
        404
      );
    }

    // Perform update
    await db
      .update(listings)
      .set({
        ...updates,
        updatedAt: new Date(),
      })
      .where(inArray(listings.id, validIds));

    return c.json({ updated: validIds.length });
  }
);

// ============================================================================
// DELETE /api/listings/bulk - Bulk delete listings
// Must be defined before /:id to avoid route conflicts
// Rate limited to prevent abuse
// ============================================================================

listingsRoutes.delete(
  '/bulk',
  bulkOperationRateLimiter,
  zValidator('json', bulkDeleteSchema),
  async (c) => {
    const userId = c.get('userId');
    const { ids } = c.req.valid('json');

    // Verify all listings belong to user and delete
    const result = await db
      .delete(listings)
      .where(and(inArray(listings.id, ids), eq(listings.userId, userId)))
      .returning({ id: listings.id });

    return c.json({ deleted: result.length });
  }
);

// ============================================================================
// POST /api/listings/:id/reclassify - Reclassify a single listing
// Must be defined before /:id to avoid route conflicts
// ============================================================================

listingsRoutes.post('/:id/reclassify', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');

  // Get the listing
  const listing = await db.query.listings.findFirst({
    where: and(eq(listings.id, id), eq(listings.userId, userId)),
  });

  if (!listing) {
    return c.json(
      {
        error: 'Not Found',
        message: 'Listing not found',
        statusCode: 404,
      },
      404
    );
  }

  // Get user preferences for classification
  const prefs = await db.query.userPreferences.findFirst({
    where: eq(userPreferences.userId, userId),
  });

  // Build preferences input for classification
  const preferencesInput = {
    desiredRole: prefs?.desiredRole ?? undefined,
    desiredTitles: prefs?.desiredTitles ?? undefined,
    skills: prefs?.skills ?? undefined,
    yearsExperience: prefs?.yearsExperience ?? undefined,
    preferredLocation: prefs?.preferredLocation ?? undefined,
    remotePreference: prefs?.remotePreference ?? undefined,
    salaryExpectationMin: prefs?.salaryExpectationMin ?? undefined,
    salaryExpectationMax: prefs?.salaryExpectationMax ?? undefined,
    salaryCurrency: prefs?.salaryCurrency ?? undefined,
    preferredCompanySizes: prefs?.preferredCompanySizes ?? undefined,
    maxCommuteKm: prefs?.maxCommuteKm ?? undefined,
    willingToRelocate: prefs?.willingToRelocate ?? undefined,
    educationLevel: prefs?.educationLevel ?? undefined,
    preferredIndustries: prefs?.preferredIndustries ?? undefined,
    excludedCompanies: prefs?.excludedCompanies ?? undefined,
    employmentTypes: prefs?.employmentTypes ?? undefined,
    careerGoals: prefs?.careerGoals ?? undefined,
    dealBreakers: prefs?.dealBreakers ?? undefined,
    niceToHaves: prefs?.niceToHaves ?? undefined,
    nanoModel: prefs?.nanoModel ?? undefined,
    fullModel: prefs?.fullModel ?? undefined,
    nanoThreshold: prefs?.nanoThreshold ?? undefined,
  };

  // Build listing input for classification
  const listingInput = {
    id: listing.id,
    title: listing.title,
    company: listing.company,
    location: listing.location,
    salary: listing.salary,
    salaryMin: listing.salaryMin,
    salaryMax: listing.salaryMax,
    salaryCurrency: listing.salaryCurrency,
    description: listing.description,
    isRemote: listing.isRemote,
    employmentType: listing.employmentType,
    experienceLevel: listing.experienceLevel,
  };

  try {
    // Run classification directly (skip nano stage for reclassification to always get full analysis)
    const result = await classificationService.classifyTwoStage(
      listingInput,
      preferencesInput,
      { skipNanoStage: true }
    );

    // Update the listing with new classification results
    const [updatedListing] = await db
      .update(listings)
      .set({
        relevanceScore: result.relevanceScore,
        aiSummary: result.summary,
        updatedAt: new Date(),
      })
      .where(eq(listings.id, id))
      .returning();

    return c.json({
      listing: updatedListing,
      classification: {
        score: result.relevanceScore,
        matchReasons: result.matchReasons,
        concerns: result.concerns,
        suggestedTags: result.suggestedTags,
        summary: result.summary,
        modelUsed: result.modelUsed,
      },
    });
  } catch (error) {
    console.error(`[ReclassifyEndpoint] Classification failed for listing ${id}:`, error);
    return c.json(
      {
        error: 'Classification Failed',
        message: error instanceof Error ? error.message : 'Failed to reclassify listing',
        statusCode: 500,
      },
      500
    );
  }
});

// ============================================================================
// GET /api/listings - List user's job listings
// ============================================================================

listingsRoutes.get('/', zValidator('query', listListingsQuerySchema), async (c) => {
  const userId = c.get('userId');
  const { page, limit, status, source, search, sortBy, sortOrder, minScore, dateFrom, dateTo } =
    c.req.valid('query');
  const offset = (page - 1) * limit;

  // Build where conditions
  const conditions = [eq(listings.userId, userId)];

  if (status) {
    conditions.push(eq(listings.status, status));
  }

  if (source) {
    conditions.push(eq(listings.source, source));
  }

  if (search) {
    const escapedSearch = escapeLikePattern(search);
    const searchPattern = `%${escapedSearch}%`;
    const searchCondition = or(
      like(listings.title, searchPattern),
      like(listings.company, searchPattern),
      like(listings.location, searchPattern),
      like(listings.description, searchPattern)
    );
    if (searchCondition) {
      conditions.push(searchCondition);
    }
  }

  if (minScore !== undefined) {
    conditions.push(gte(listings.relevanceScore, minScore));
  }

  if (dateFrom) {
    conditions.push(gte(listings.createdAt, dateFrom));
  }

  if (dateTo) {
    conditions.push(lte(listings.createdAt, dateTo));
  }

  const whereClause = and(...conditions);

  // Get total count
  const [countResult] = await db.select({ count: count() }).from(listings).where(whereClause);

  const total = countResult?.count ?? 0;

  // Build sort order
  const sortColumn = {
    createdAt: listings.createdAt,
    postedAt: listings.postedAt,
    relevanceScore: listings.relevanceScore,
    company: listings.company,
    title: listings.title,
    salaryMax: listings.salaryMax,
  }[sortBy];

  const orderFn = sortOrder === 'desc' ? desc : asc;

  // Get paginated listings
  const listingList = await db
    .select()
    .from(listings)
    .where(whereClause)
    .orderBy(orderFn(sortColumn))
    .limit(limit)
    .offset(offset);

  const totalPages = Math.ceil(total / limit);

  // Get quick stats for this query
  const [statusStats] = await db
    .select({
      new: sql<number>`sum(case when ${listings.status} = 'new' then 1 else 0 end)`,
      saved: sql<number>`sum(case when ${listings.status} = 'saved' then 1 else 0 end)`,
      applied: sql<number>`sum(case when ${listings.status} = 'applied' then 1 else 0 end)`,
    })
    .from(listings)
    .where(eq(listings.userId, userId));

  return c.json({
    listings: listingList,
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasNext: page < totalPages,
      hasPrev: page > 1,
    },
    stats: {
      new: statusStats?.new ?? 0,
      saved: statusStats?.saved ?? 0,
      applied: statusStats?.applied ?? 0,
    },
  });
});

// ============================================================================
// GET /api/listings/:id - Get single listing
// ============================================================================

listingsRoutes.get('/:id', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');

  const listing = await db.query.listings.findFirst({
    where: and(eq(listings.id, id), eq(listings.userId, userId)),
  });

  if (!listing) {
    return c.json(
      {
        error: 'Not Found',
        message: 'Listing not found',
        statusCode: 404,
      },
      404
    );
  }

  return c.json({ listing });
});

// ============================================================================
// PATCH /api/listings/:id - Update listing
// ============================================================================

listingsRoutes.patch('/:id', zValidator('json', updateListingSchema), async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  const updates = c.req.valid('json');

  // Check if listing exists and belongs to user
  const existingListing = await db.query.listings.findFirst({
    where: and(eq(listings.id, id), eq(listings.userId, userId)),
  });

  if (!existingListing) {
    return c.json(
      {
        error: 'Not Found',
        message: 'Listing not found',
        statusCode: 404,
      },
      404
    );
  }

  // Update listing
  const [updatedListing] = await db
    .update(listings)
    .set({
      ...updates,
      updatedAt: new Date(),
    })
    .where(eq(listings.id, id))
    .returning();

  return c.json({ listing: updatedListing });
});

// ============================================================================
// DELETE /api/listings/:id - Delete listing
// ============================================================================

listingsRoutes.delete('/:id', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');

  // Check if listing exists and belongs to user
  const existingListing = await db.query.listings.findFirst({
    where: and(eq(listings.id, id), eq(listings.userId, userId)),
  });

  if (!existingListing) {
    return c.json(
      {
        error: 'Not Found',
        message: 'Listing not found',
        statusCode: 404,
      },
      404
    );
  }

  // Delete listing
  await db.delete(listings).where(eq(listings.id, id));

  return c.json({ message: 'Listing deleted' });
});

export { listingsRoutes };
