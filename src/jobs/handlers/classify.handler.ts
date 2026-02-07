/**
 * AI Classification Job Handler
 * Handles AI-powered job classification and relevance scoring using OpenAI
 * Implements two-stage classification: nano filter → full analysis
 */

import { eq, inArray } from 'drizzle-orm';
import { db } from '../../db';
import { jobListingTags, listings, tags, userPreferences } from '../../db/schema';
import {
  type ClassificationResult,
  type ListingInput,
  type TwoStageOptions,
  type UserPreferencesInput,
  classificationService,
} from '../../services/classification.service';
import type { ClassifyJobData, ClassifyJobResult, Job } from '../types';

// ============================================================================
// Extended Result Type
// ============================================================================

/**
 * Extended classification job result with detailed information
 */
export interface ExtendedClassifyJobResult extends ClassifyJobResult {
  /** Individual classification results */
  results: ClassificationResult[];
  /** IDs of listings that failed classification */
  failedIds: string[];
  /** Whether AI classification was used */
  usedAI: boolean;
  /** Number filtered out by nano stage */
  nanoFiltered: number;
  /** Number fully analyzed */
  fullAnalyzed: number;
}

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Generate a unique tag ID
 */
function generateTagId(): string {
  const timestamp = Date.now().toString(36);
  const random = Math.random().toString(36).substring(2, 8);
  return `tag_${timestamp}_${random}`;
}

/**
 * Convert database listing to classification input
 * Prefers fullText (complete description) over description (snippet) for better AI analysis
 */
function listingToInput(listing: typeof listings.$inferSelect): ListingInput {
  return {
    id: listing.id,
    title: listing.title,
    company: listing.company,
    location: listing.location,
    salary: listing.salary,
    salaryMin: listing.salaryMin,
    salaryMax: listing.salaryMax,
    salaryCurrency: listing.salaryCurrency,
    // Use fullText for AI classification when available, fall back to description (snippet)
    description: listing.fullText || listing.description,
    isRemote: listing.isRemote,
    employmentType: listing.employmentType,
    experienceLevel: listing.experienceLevel,
  };
}

/**
 * Merge ClassifyJobData preferences with user preferences from database
 * Creates a full UserPreferencesInput for classification
 */
function mergePreferences(
  dbPrefs: typeof userPreferences.$inferSelect | null,
  jobPrefs?: ClassifyJobData['preferences']
): UserPreferencesInput {
  const merged: UserPreferencesInput = {};

  // Add all database preferences (full profile)
  if (dbPrefs) {
    // Role preferences
    merged.desiredRole = dbPrefs.desiredRole;
    merged.desiredTitles = dbPrefs.desiredTitles;

    // Skills and experience
    merged.skills = dbPrefs.skills;
    merged.yearsExperience = dbPrefs.yearsExperience;
    merged.educationLevel = dbPrefs.educationLevel;

    // Location preferences
    merged.preferredLocation = dbPrefs.preferredLocation;
    merged.maxCommuteKm = dbPrefs.maxCommuteKm;
    merged.remotePreference = dbPrefs.remotePreference;
    merged.willingToRelocate = dbPrefs.willingToRelocate;

    // Salary preferences
    merged.salaryExpectationMin = dbPrefs.salaryExpectationMin;
    merged.salaryExpectationMax = dbPrefs.salaryExpectationMax;
    merged.salaryCurrency = dbPrefs.salaryCurrency;

    // Company preferences
    merged.preferredCompanySizes = dbPrefs.preferredCompanySizes;
    merged.preferredIndustries = dbPrefs.preferredIndustries;
    merged.excludedCompanies = dbPrefs.excludedCompanies;

    // Employment types
    merged.employmentTypes = dbPrefs.employmentTypes;

    // AI context
    merged.careerGoals = dbPrefs.careerGoals;
    merged.dealBreakers = dbPrefs.dealBreakers;
    merged.niceToHaves = dbPrefs.niceToHaves;

    // Classifier settings
    merged.nanoModel = dbPrefs.nanoModel;
    merged.fullModel = dbPrefs.fullModel;
    merged.nanoThreshold = dbPrefs.nanoThreshold;
  }

  // Override/extend with job-specific preferences
  if (jobPrefs) {
    if (jobPrefs.keywords?.length) {
      merged.keywords = jobPrefs.keywords;
    }
    if (jobPrefs.excludeKeywords?.length) {
      merged.excludeKeywords = jobPrefs.excludeKeywords;
    }
    if (jobPrefs.preferredLocations?.length) {
      merged.preferredLocations = jobPrefs.preferredLocations;
    }
    if (jobPrefs.minSalary !== undefined) {
      merged.salaryExpectationMin = jobPrefs.minSalary;
    }
  }

  return merged;
}

/**
 * Normalize tag name (lowercase, trim, replace spaces with hyphens)
 */
function normalizeTagName(name: string): string {
  return name.toLowerCase().trim().replace(/\s+/g, '-');
}

/**
 * Get or create tags for a user
 * Returns a map of normalized tag names to tag IDs
 */
async function getOrCreateTags(userId: string, tagNames: string[]): Promise<Map<string, string>> {
  const normalizedNames = [...new Set(tagNames.map(normalizeTagName))];
  const tagMap = new Map<string, string>();

  if (normalizedNames.length === 0) return tagMap;

  // First, try to find existing tags
  const existingTags = await db.select().from(tags).where(eq(tags.userId, userId));

  const existingTagMap = new Map(existingTags.map((t) => [normalizeTagName(t.name), t.id]));

  // Create missing tags
  const missingNames = normalizedNames.filter((n) => !existingTagMap.has(n));

  for (const name of missingNames) {
    const tagId = generateTagId();
    try {
      await db.insert(tags).values({
        id: tagId,
        userId,
        name,
        color: getTagColor(name),
      });
      existingTagMap.set(name, tagId);
    } catch (error) {
      // Tag might have been created concurrently, try to fetch it
      const existing = existingTags.find((t) => normalizeTagName(t.name) === name);
      if (existing) {
        existingTagMap.set(name, existing.id);
      }
    }
  }

  // Build result map
  for (const name of normalizedNames) {
    const tagId = existingTagMap.get(name);
    if (tagId) {
      tagMap.set(name, tagId);
    }
  }

  return tagMap;
}

/**
 * Get a color for a tag based on its name
 */
function getTagColor(name: string): string {
  const colors: Record<string, string> = {
    remote: '#10b981', // Green
    hybrid: '#f59e0b', // Amber
    onsite: '#6366f1', // Indigo
    'full-time': '#3b82f6', // Blue
    'part-time': '#8b5cf6', // Purple
    contract: '#ec4899', // Pink
    freelance: '#14b8a6', // Teal
    internship: '#f97316', // Orange
    entry: '#84cc16', // Lime
    junior: '#22c55e', // Green
    mid: '#3b82f6', // Blue
    senior: '#8b5cf6', // Purple
    lead: '#f59e0b', // Amber
    executive: '#ef4444', // Red
    startup: '#ec4899', // Pink
    'high-salary': '#10b981', // Green
    urgent: '#ef4444', // Red
  };

  const normalized = normalizeTagName(name);
  return colors[normalized] || '#6b7280'; // Default gray
}

/**
 * Associate tags with a listing
 */
async function associateListingTags(listingId: string, tagIds: string[]): Promise<void> {
  if (tagIds.length === 0) return;

  // First, remove existing tag associations
  await db.delete(jobListingTags).where(eq(jobListingTags.listingId, listingId));

  // Then, add new associations
  const values = tagIds.map((tagId) => ({
    listingId,
    tagId,
  }));

  await db.insert(jobListingTags).values(values);

  // Update tag usage counts
  for (const tagId of tagIds) {
    const countResult = await db
      .select()
      .from(jobListingTags)
      .where(eq(jobListingTags.tagId, tagId));

    await db
      .update(tags)
      .set({
        usageCount: countResult.length,
      })
      .where(eq(tags.id, tagId));
  }
}

// ============================================================================
// Main Handler
// ============================================================================

/**
 * Handle an AI classification job
 * Uses two-stage classification:
 * 1. Nano model for quick filtering (cheap, fast)
 * 2. Full model for detailed analysis (only on jobs passing stage 1)
 */
export async function handleClassifyJob(job: Job<ClassifyJobData>): Promise<ClassifyJobResult> {
  const startTime = Date.now();
  const { userId, listingIds, preferences: jobPreferences } = job.data;

  console.log(
    `[ClassifyHandler] Starting two-stage classification for ${listingIds.length} listings`,
    {
      userId,
      hasJobPreferences: !!jobPreferences,
    }
  );

  // Fetch user preferences from database (full profile)
  const dbPrefsResult = await db
    .select()
    .from(userPreferences)
    .where(eq(userPreferences.userId, userId))
    .limit(1);

  const dbPrefs = dbPrefsResult[0] ?? null;
  const mergedPreferences = mergePreferences(dbPrefs, jobPreferences);

  // Log classifier configuration
  const nanoModel = mergedPreferences.nanoModel || 'gpt-5-nano';
  const fullModel = mergedPreferences.fullModel || 'gpt-5.2';
  const nanoThreshold = mergedPreferences.nanoThreshold ?? 0.5;

  console.log('[ClassifyHandler] Merged preferences:', {
    hasDbPrefs: !!dbPrefs,
    desiredRole: mergedPreferences.desiredRole,
    skillCount: mergedPreferences.skills?.length ?? 0,
    keywordCount: mergedPreferences.keywords?.length ?? 0,
    careerGoals: !!mergedPreferences.careerGoals,
    dealBreakers: mergedPreferences.dealBreakers?.length ?? 0,
    niceToHaves: mergedPreferences.niceToHaves?.length ?? 0,
    nanoModel,
    fullModel,
    nanoThreshold,
  });

  // Handle missing profile gracefully
  if (!dbPrefs) {
    console.warn('[ClassifyHandler] No user profile found - using job preferences only');
    // Don't fail, just use defaults
  }

  // Fetch the listings to classify
  const listingsToClassify = await db
    .select()
    .from(listings)
    .where(inArray(listings.id, listingIds));

  // Filter to only user's listings
  const validListings = listingsToClassify.filter((l) => l.userId === userId);

  if (validListings.length !== listingsToClassify.length) {
    console.warn(
      `[ClassifyHandler] ${listingsToClassify.length - validListings.length} listings did not belong to user ${userId}`
    );
  }

  if (validListings.length === 0) {
    console.warn('[ClassifyHandler] No valid listings to classify');
    return {
      classified: 0,
      averageScore: 0,
      duration: Date.now() - startTime,
    };
  }

  // Convert to classification input format
  const listingInputs = validListings.map(listingToInput);

  // Check if AI classification is available
  const usedAI = classificationService.isAvailable();

  console.log(
    `[ClassifyHandler] AI classification ${usedAI ? 'enabled' : 'disabled (using fallback)'}`
  );

  // Configure two-stage options
  const twoStageOptions: TwoStageOptions = {
    concurrency: 3,
    delayMs: 200,
    maxRetries: 3,
    retryDelayMs: 1000,
    nanoThreshold,
    nanoModel,
    fullModel,
  };

  // Run two-stage batch classification
  const classificationResults = await classificationService.classifyBatchTwoStage(
    listingInputs,
    mergedPreferences,
    twoStageOptions
  );

  // Process results and update database
  let totalScore = 0;
  let classified = 0;
  let nanoFiltered = 0;
  let fullAnalyzed = 0;
  const failedIds: string[] = [];

  // Collect all suggested tags for batch creation
  const allSuggestedTags = new Set<string>();
  for (const result of classificationResults) {
    for (const tag of result.suggestedTags) {
      allSuggestedTags.add(tag);
    }

    // Count stages
    if (result.stage === 'nano') {
      nanoFiltered++;
    } else {
      fullAnalyzed++;
    }
  }

  // Pre-create all tags
  const tagMap = await getOrCreateTags(userId, [...allSuggestedTags]);

  // Update each listing
  for (const result of classificationResults) {
    try {
      // Update the listing with classification results
      // Include stage and model info in aiSummary for transparency
      const enhancedSummary =
        result.stage === 'nano'
          ? `[Filtered: ${result.nanoConfidence?.toFixed(2) ?? 'N/A'}] ${result.summary}`
          : result.summary;

      await db
        .update(listings)
        .set({
          relevanceScore: result.relevanceScore,
          aiSummary: enhancedSummary,
          matchReasons: result.matchReasons,
          concerns: result.concerns,
          updatedAt: new Date(),
        })
        .where(eq(listings.id, result.listingId));

      // Associate tags (only for full-analyzed jobs, they have meaningful tags)
      if (result.stage === 'full' && result.suggestedTags.length > 0) {
        const tagIds = result.suggestedTags
          .map((t) => tagMap.get(normalizeTagName(t)))
          .filter((id): id is string => !!id);

        if (tagIds.length > 0) {
          await associateListingTags(result.listingId, tagIds);
        }
      }

      totalScore += result.relevanceScore;
      classified++;

      console.log(`[ClassifyHandler] Classified listing ${result.listingId}:`, {
        score: result.relevanceScore,
        stage: result.stage,
        model: result.modelUsed,
        nanoConfidence: result.nanoConfidence,
        matchReasons: result.matchReasons.length,
        concerns: result.concerns.length,
        tags: result.suggestedTags,
      });
    } catch (error) {
      console.error(`[ClassifyHandler] Error updating listing ${result.listingId}:`, error);
      failedIds.push(result.listingId);
    }
  }

  const duration = Date.now() - startTime;
  const averageScore = classified > 0 ? totalScore / classified : 0;

  console.log('[ClassifyHandler] Two-stage classification complete', {
    classified,
    failed: failedIds.length,
    nanoFiltered,
    fullAnalyzed,
    averageScore: averageScore.toFixed(2),
    duration: `${duration}ms`,
    usedAI,
  });

  // Return standard result
  return {
    classified,
    averageScore,
    duration,
  };
}

// ============================================================================
// Manual Classification Trigger
// ============================================================================

/**
 * Classify listings directly without going through the job queue
 * Useful for API endpoints that need immediate results
 * Uses two-stage classification
 */
export async function classifyListingsDirectly(
  userId: string,
  listingIds: string[],
  preferences?: ClassifyJobData['preferences']
): Promise<ExtendedClassifyJobResult> {
  const startTime = Date.now();

  // Fetch user preferences (full profile)
  const dbPrefsResult = await db
    .select()
    .from(userPreferences)
    .where(eq(userPreferences.userId, userId))
    .limit(1);

  const dbPrefs = dbPrefsResult[0] ?? null;
  const mergedPreferences = mergePreferences(dbPrefs, preferences);

  // Fetch listings
  const listingsToClassify = await db
    .select()
    .from(listings)
    .where(inArray(listings.id, listingIds));

  const validListings = listingsToClassify.filter((l) => l.userId === userId);

  if (validListings.length === 0) {
    return {
      classified: 0,
      averageScore: 0,
      duration: Date.now() - startTime,
      results: [],
      failedIds: [],
      usedAI: classificationService.isAvailable(),
      nanoFiltered: 0,
      fullAnalyzed: 0,
    };
  }

  const listingInputs = validListings.map(listingToInput);
  const usedAI = classificationService.isAvailable();

  // Configure two-stage options
  const twoStageOptions: TwoStageOptions = {
    nanoThreshold: mergedPreferences.nanoThreshold ?? 0.5,
    nanoModel: mergedPreferences.nanoModel ?? undefined,
    fullModel: mergedPreferences.fullModel ?? undefined,
  };

  // Run two-stage classification
  const results = await classificationService.classifyBatchTwoStage(
    listingInputs,
    mergedPreferences,
    twoStageOptions
  );

  // Update database
  let totalScore = 0;
  let classified = 0;
  let nanoFiltered = 0;
  let fullAnalyzed = 0;
  const failedIds: string[] = [];

  const allSuggestedTags = new Set<string>();
  for (const result of results) {
    for (const tag of result.suggestedTags) {
      allSuggestedTags.add(tag);
    }
    if (result.stage === 'nano') {
      nanoFiltered++;
    } else {
      fullAnalyzed++;
    }
  }

  const tagMap = await getOrCreateTags(userId, [...allSuggestedTags]);

  for (const result of results) {
    try {
      const enhancedSummary =
        result.stage === 'nano'
          ? `[Filtered: ${result.nanoConfidence?.toFixed(2) ?? 'N/A'}] ${result.summary}`
          : result.summary;

      await db
        .update(listings)
        .set({
          relevanceScore: result.relevanceScore,
          aiSummary: enhancedSummary,
          matchReasons: result.matchReasons,
          concerns: result.concerns,
          updatedAt: new Date(),
        })
        .where(eq(listings.id, result.listingId));

      if (result.stage === 'full' && result.suggestedTags.length > 0) {
        const tagIds = result.suggestedTags
          .map((t) => tagMap.get(normalizeTagName(t)))
          .filter((id): id is string => !!id);

        if (tagIds.length > 0) {
          await associateListingTags(result.listingId, tagIds);
        }
      }

      totalScore += result.relevanceScore;
      classified++;
    } catch (error) {
      console.error(`[ClassifyHandler] Error updating listing ${result.listingId}:`, error);
      failedIds.push(result.listingId);
    }
  }

  return {
    classified,
    averageScore: classified > 0 ? totalScore / classified : 0,
    duration: Date.now() - startTime,
    results,
    failedIds,
    usedAI,
    nanoFiltered,
    fullAnalyzed,
  };
}

// ============================================================================
// Export for Integration
// ============================================================================

export { classificationService, type ClassificationResult };
