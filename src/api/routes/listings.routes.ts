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
import type { ScraperFactoryConfig } from '../../scrapers/factory';
import { ScraperFactory } from '../../scrapers/factory';
import type { ScraperType } from '../../scrapers/types';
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
// GET /api/listings/:id/debug-classification - Preview classification prompts
// Must be defined before /:id to avoid route conflicts
// ============================================================================

listingsRoutes.get('/:id/debug-classification', async (c) => {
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
  // Use fullText when available for better AI analysis
  const listingInput = {
    id: listing.id,
    title: listing.title,
    company: listing.company,
    location: listing.location,
    salary: listing.salary,
    salaryMin: listing.salaryMin,
    salaryMax: listing.salaryMax,
    salaryCurrency: listing.salaryCurrency,
    description: listing.fullText || listing.description,
    isRemote: listing.isRemote,
    employmentType: listing.employmentType,
    experienceLevel: listing.experienceLevel,
  };

  // Get classification prompts preview (does not call OpenAI)
  const prompts = classificationService.getClassificationPrompts(listingInput, preferencesInput);

  return c.json({
    listing: {
      id: listing.id,
      title: listing.title,
      company: listing.company,
    },
    prompts,
    hasPreferences: !!prefs,
    apiKeyConfigured: classificationService.isAvailable(),
  });
});

// ============================================================================
// POST /api/listings/:id/debug-reclassify - Reclassify with full debug output
// Must be defined before /:id to avoid route conflicts
// ============================================================================

listingsRoutes.post('/:id/debug-reclassify', async (c) => {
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
  // Use fullText when available for better AI analysis
  const listingInput = {
    id: listing.id,
    title: listing.title,
    company: listing.company,
    location: listing.location,
    salary: listing.salary,
    salaryMin: listing.salaryMin,
    salaryMax: listing.salaryMax,
    salaryCurrency: listing.salaryCurrency,
    description: listing.fullText || listing.description,
    isRemote: listing.isRemote,
    employmentType: listing.employmentType,
    experienceLevel: listing.experienceLevel,
  };

  try {
    // Run classification with debug output (skipping nano stage for full analysis)
    const debugResult = await classificationService.classifyWithDebug(
      listingInput,
      preferencesInput,
      { skipNanoStage: true }
    );

    // Update the listing with new classification results
    const [updatedListing] = await db
      .update(listings)
      .set({
        relevanceScore: debugResult.parsed.relevanceScore,
        aiSummary: debugResult.parsed.summary,
        updatedAt: new Date(),
      })
      .where(eq(listings.id, id))
      .returning();

    return c.json({
      listing: updatedListing,
      debug: debugResult,
    });
  } catch (error) {
    console.error(`[DebugReclassifyEndpoint] Classification failed for listing ${id}:`, error);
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
// POST /api/listings/:id/debug-scrape - Re-scrape a listing for debugging
// Returns raw scraped data and optionally updates the listing
// Must be defined before /:id to avoid route conflicts
// ============================================================================

/**
 * Get scraper factory configuration from environment variables
 */
function getScraperFactoryConfig(): ScraperFactoryConfig {
  return {
    adzunaApiKey: process.env.ADZUNA_APP_KEY,
    adzunaApiSecret: process.env.ADZUNA_APP_ID,
    adzunaCountry: 'de',
    careerjetCountry: 'de',
    arbeitsagenturApiKey: process.env.ARBEITSAGENTUR_API_KEY,
  };
}

listingsRoutes.post('/:id/debug-scrape', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  const updateListing = c.req.query('update') === 'true';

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

  // Check if the source is a valid scraper type
  const source = listing.source as ScraperType;
  const validSources: ScraperType[] = ['adzuna', 'arbeitsagentur', 'careerjet', 'stepstone'];

  if (!validSources.includes(source)) {
    return c.json(
      {
        error: 'Invalid Source',
        message: `Cannot re-scrape from source: ${source}`,
        statusCode: 400,
      },
      400
    );
  }

  // Get scraper for this source
  const factoryConfig = getScraperFactoryConfig();
  const factory = new ScraperFactory(factoryConfig);
  const scraper = factory.get(source);

  if (!scraper || !scraper.isAvailable) {
    return c.json(
      {
        error: 'Scraper Unavailable',
        message: `Scraper for ${source} is not available or not configured`,
        statusCode: 503,
      },
      503
    );
  }

  try {
    let scrapedData = null;
    let fetchMethod = 'none';

    // Primary method: Use fetchSingleJob with the listing URL
    if (scraper.fetchSingleJob && listing.url) {
      console.log(`[DebugScrapeEndpoint] Using fetchSingleJob for ${listing.url}`);
      scrapedData = await scraper.fetchSingleJob(listing.url, listing.externalId || undefined);
      fetchMethod = 'fetchSingleJob';
    }

    // Fallback: Try getJobDetails with externalId
    if (!scrapedData && scraper.getJobDetails && listing.externalId) {
      console.log(`[DebugScrapeEndpoint] Falling back to getJobDetails for ${listing.externalId}`);
      scrapedData = await scraper.getJobDetails(listing.externalId);
      fetchMethod = 'getJobDetails';
    }

    // Build stored listing data for comparison
    const storedListing = {
      id: listing.id,
      externalId: listing.externalId,
      title: listing.title,
      company: listing.company,
      location: listing.location,
      description: listing.description,
      fullText: listing.fullText,
      salary: listing.salary,
      salaryMin: listing.salaryMin,
      salaryMax: listing.salaryMax,
      salaryCurrency: listing.salaryCurrency,
      url: listing.url,
      source: listing.source,
      isRemote: listing.isRemote,
      postedAt: listing.postedAt,
      scrapedAt: listing.scrapedAt,
      createdAt: listing.createdAt,
    };

    // Optionally update the listing with fresh data
    let updated = false;
    if (updateListing && scrapedData) {
      console.log(`[DebugScrapeEndpoint] Updating listing ${id} with fresh data`);
      await db
        .update(listings)
        .set({
          title: scrapedData.title || listing.title,
          company: scrapedData.company || listing.company,
          location: scrapedData.location || listing.location,
          description: scrapedData.snippet || listing.description,
          fullText: scrapedData.fullText || listing.fullText,
          salary: scrapedData.salary
            ? `${scrapedData.salary.currency} ${scrapedData.salary.min || ''}${scrapedData.salary.max ? '-' + scrapedData.salary.max : ''}`
            : listing.salary,
          salaryMin: scrapedData.salary?.min || listing.salaryMin,
          salaryMax: scrapedData.salary?.max || listing.salaryMax,
          salaryCurrency: scrapedData.salary?.currency || listing.salaryCurrency,
          isRemote: scrapedData.isRemote ?? listing.isRemote,
          postedAt: scrapedData.datePosted ? new Date(scrapedData.datePosted) : listing.postedAt,
          scrapedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(listings.id, id));
      updated = true;
    }

    return c.json({
      success: true,
      listing: {
        id: listing.id,
        source: listing.source,
        externalId: listing.externalId,
        url: listing.url,
      },
      debug: {
        parsed: scrapedData,
        stored: storedListing,
        scraperAvailable: scraper.isAvailable,
        scraperName: scraper.name,
        fetchMethod,
        updated,
      },
    });
  } catch (error) {
    console.error(`[DebugScrapeEndpoint] Error re-scraping listing ${id}:`, error);
    return c.json(
      {
        error: 'Scrape Failed',
        message: error instanceof Error ? error.message : 'Failed to re-scrape listing',
        statusCode: 500,
        debug: {
          listingId: listing.id,
          source: listing.source,
          externalId: listing.externalId,
        },
      },
      500
    );
  }
});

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
  // Use fullText when available for better AI analysis
  const listingInput = {
    id: listing.id,
    title: listing.title,
    company: listing.company,
    location: listing.location,
    salary: listing.salary,
    salaryMin: listing.salaryMin,
    salaryMax: listing.salaryMax,
    salaryCurrency: listing.salaryCurrency,
    description: listing.fullText || listing.description,
    isRemote: listing.isRemote,
    employmentType: listing.employmentType,
    experienceLevel: listing.experienceLevel,
  };

  try {
    // Run classification directly (skip nano stage for reclassification to always get full analysis)
    const result = await classificationService.classifyTwoStage(listingInput, preferencesInput, {
      skipNanoStage: true,
    });

    // Update the listing with new classification results
    const [updatedListing] = await db
      .update(listings)
      .set({
        relevanceScore: result.relevanceScore,
        aiSummary: result.summary,
        matchReasons: result.matchReasons,
        concerns: result.concerns,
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
