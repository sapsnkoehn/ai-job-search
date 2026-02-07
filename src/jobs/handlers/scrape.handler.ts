/**
 * Scrape Job Handler
 * Handles scraping jobs by running the scraper orchestrator
 * Automatically triggers AI classification for new listings
 */

import { and, eq } from 'drizzle-orm';
import { db } from '../../db';
import { listings, savedSearches } from '../../db/schema';
import type { ScraperFactoryConfig } from '../../scrapers/factory';
import { createOrchestrator } from '../../scrapers/orchestrator';
import type { JobListing } from '../../scrapers/types';
import type { ScraperType } from '../../scrapers/types';
import { enqueueClassifyJob } from '../queue';
import type { Job, ScrapeJobData, ScrapeJobResult } from '../types';

// ============================================================================
// Configuration
// ============================================================================

/**
 * Get scraper factory configuration from environment variables
 * This ensures API credentials are properly passed to scrapers
 */
function getScraperFactoryConfig(): ScraperFactoryConfig {
  return {
    // Adzuna credentials (app_key = apiKey, app_id = apiSecret)
    adzunaApiKey: process.env.ADZUNA_APP_KEY,
    adzunaApiSecret: process.env.ADZUNA_APP_ID,
    adzunaCountry: 'de',
    // CareerJet (no API key needed, uses HTML scraping)
    careerjetCountry: 'de',
    // Arbeitsagentur (optional API key)
    arbeitsagenturApiKey: process.env.ARBEITSAGENTUR_API_KEY,
  };
}

/**
 * Whether to automatically classify new listings after scraping
 */
const AUTO_CLASSIFY_ENABLED = true;

/**
 * Minimum number of listings to trigger classification
 */
const MIN_LISTINGS_FOR_CLASSIFICATION = 1;

/**
 * Maximum number of listings to classify in a single batch
 */
const MAX_LISTINGS_PER_CLASSIFICATION = 50;

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Generate a unique listing ID
 */
function generateListingId(): string {
  const timestamp = Date.now().toString(36);
  const random = Math.random().toString(36).substring(2, 8);
  return `lst_${timestamp}_${random}`;
}

/**
 * Safely parse a date string, returning null if invalid
 */
function safeParseDate(dateStr: string | undefined): Date | null {
  if (!dateStr) return null;
  try {
    const date = new Date(dateStr);
    // Check if the date is valid (not NaN)
    if (Number.isNaN(date.getTime())) {
      return null;
    }
    return date;
  } catch {
    return null;
  }
}

/**
 * Convert a scraped job to a database listing
 */
function convertToListing(job: JobListing, userId: string): typeof listings.$inferInsert {
  // Parse salary info
  let salaryMin: number | undefined;
  let salaryMax: number | undefined;
  let salaryCurrency: string | undefined;
  let salaryDisplay: string | undefined;

  if (job.salary) {
    salaryMin = job.salary.min;
    salaryMax = job.salary.max;
    salaryCurrency = job.salary.currency;

    // Create display string
    if (salaryMin && salaryMax) {
      salaryDisplay = `${salaryCurrency}${salaryMin.toLocaleString()} - ${salaryCurrency}${salaryMax.toLocaleString()} ${job.salary.period}`;
    } else if (salaryMin) {
      salaryDisplay = `${salaryCurrency}${salaryMin.toLocaleString()}+ ${job.salary.period}`;
    } else if (salaryMax) {
      salaryDisplay = `Up to ${salaryCurrency}${salaryMax.toLocaleString()} ${job.salary.period}`;
    }
  }

  // Safely parse the posted date
  const postedAt = safeParseDate(job.datePosted);

  return {
    id: generateListingId(),
    userId,
    title: job.title,
    company: job.company,
    location: job.location,
    salary: salaryDisplay ?? null,
    salaryMin: salaryMin ?? null,
    salaryMax: salaryMax ?? null,
    salaryCurrency: salaryCurrency ?? 'EUR',
    description: job.snippet, // Short snippet/summary
    fullText: job.fullText ?? null, // Full job description (when available)
    url: job.link,
    source: job.source,
    externalId: job.externalId,
    status: 'new',
    isRemote: job.isRemote ?? false,
    postedAt,
    scrapedAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

/**
 * Enqueue classification jobs for newly scraped listings
 * Batches listings to avoid overwhelming the AI service
 */
async function enqueueClassificationForListings(
  userId: string,
  listingIds: string[]
): Promise<string[]> {
  if (!AUTO_CLASSIFY_ENABLED || listingIds.length < MIN_LISTINGS_FOR_CLASSIFICATION) {
    return [];
  }

  const jobIds: string[] = [];

  // Split into batches if necessary
  for (let i = 0; i < listingIds.length; i += MAX_LISTINGS_PER_CLASSIFICATION) {
    const batch = listingIds.slice(i, i + MAX_LISTINGS_PER_CLASSIFICATION);

    try {
      const jobId = await enqueueClassifyJob(
        {
          userId,
          listingIds: batch,
        },
        {
          // Lower priority so scraping jobs aren't blocked
          priority: 3,
          // Small delay to allow scraping to complete
          delay: 5,
        }
      );

      jobIds.push(jobId);
      console.log(
        `[ScrapeHandler] Enqueued classification job ${jobId} for ${batch.length} listings`
      );
    } catch (error) {
      console.error('[ScrapeHandler] Error enqueueing classification job:', error);
    }
  }

  return jobIds;
}

// ============================================================================
// Main Handler
// ============================================================================

/**
 * Handle a scrape job
 * Scrapes job listings from specified sources and stores them in the database
 * Automatically enqueues classification jobs for new listings
 */
export async function handleScrapeJob(job: Job<ScrapeJobData>): Promise<ScrapeJobResult> {
  const startTime = Date.now();
  const { userId, searchId, sources, searchParams } = job.data;

  console.log(`[ScrapeHandler] Starting scrape job for user ${userId}`, {
    sources,
    keywords: searchParams.keywords,
    location: searchParams.location,
  });

  // Get factory config with environment credentials
  const factoryConfig = getScraperFactoryConfig();

  // Log credential availability (without exposing actual values)
  console.log('[ScrapeHandler] Scraper credentials:', {
    adzunaAppId: factoryConfig.adzunaApiSecret ? 'SET' : 'NOT SET',
    adzunaAppKey: factoryConfig.adzunaApiKey ? 'SET' : 'NOT SET',
    arbeitsagenturKey: factoryConfig.arbeitsagenturApiKey ? 'SET' : 'NOT SET',
  });

  // Create orchestrator with credentials from environment
  const orchestrator = createOrchestrator(factoryConfig, { sources: sources as ScraperType[] });

  // Log scraper availability
  const availability = orchestrator.getAvailability();
  console.log('[ScrapeHandler] Scraper availability:', availability);

  // Run the search
  const result = await orchestrator.searchSources(searchParams, sources as ScraperType[]);

  console.log(`[ScrapeHandler] Scrape completed: ${result.jobs.length} jobs found`);

  // Log per-source results
  for (const [source, sourceResult] of Object.entries(result.bySource)) {
    console.log(
      `[ScrapeHandler] ${source}: ${sourceResult.jobs.length} jobs, ${sourceResult.errors.length} errors`
    );
    if (sourceResult.errors.length > 0) {
      console.log(`[ScrapeHandler] ${source} errors:`, sourceResult.errors);
    }
  }

  // Track results by source
  const bySource: Record<string, { found: number; created: number }> = {};
  let totalCreated = 0;
  let totalDuplicates = 0;
  const newListingIds: string[] = [];

  // Process each job listing
  for (const jobListing of result.jobs) {
    const source = jobListing.source;
    if (!bySource[source]) {
      bySource[source] = { found: 0, created: 0 };
    }
    bySource[source].found++;

    try {
      // Check if listing already exists for this user
      const existing = await db
        .select({ id: listings.id })
        .from(listings)
        .where(
          and(
            eq(listings.userId, userId),
            eq(listings.source, jobListing.source),
            eq(listings.externalId, jobListing.externalId)
          )
        )
        .limit(1);

      if (existing.length > 0) {
        totalDuplicates++;
        continue;
      }

      // Insert new listing
      const newListing = convertToListing(jobListing, userId);
      await db.insert(listings).values(newListing);
      bySource[source].created++;
      totalCreated++;

      // Track new listing ID for classification
      newListingIds.push(newListing.id);
    } catch (error) {
      console.error('[ScrapeHandler] Error inserting listing:', error);
      // Continue with other listings
    }
  }

  // Update saved search if provided
  if (searchId) {
    try {
      await db
        .update(savedSearches)
        .set({
          lastRunAt: new Date(),
          lastResultCount: totalCreated,
          runCount: result.jobs.length,
          totalResults: totalCreated,
          updatedAt: new Date(),
        })
        .where(eq(savedSearches.id, searchId));
    } catch (error) {
      console.error('[ScrapeHandler] Error updating saved search:', error);
    }
  }

  // Enqueue classification jobs for new listings
  if (newListingIds.length > 0) {
    const classifyJobIds = await enqueueClassificationForListings(userId, newListingIds);
    console.log(
      `[ScrapeHandler] Enqueued ${classifyJobIds.length} classification job(s) for ${newListingIds.length} new listings`
    );
  }

  const duration = Date.now() - startTime;

  console.log(`[ScrapeHandler] Job completed in ${duration}ms`, {
    jobsFound: result.jobs.length,
    jobsCreated: totalCreated,
    duplicatesSkipped: totalDuplicates,
    classificationEnqueued: newListingIds.length > 0,
  });

  return {
    jobsFound: result.jobs.length,
    jobsCreated: totalCreated,
    duplicatesSkipped: totalDuplicates,
    bySource,
    duration,
  };
}
