/**
 * AI Classification Service
 * Handles OpenAI-powered job listing classification and relevance scoring
 */

import OpenAI from 'openai';
import { config } from '../config';
import type { listings as listingsSchema } from '../db/schema/listings';
import type { userPreferences as userPreferencesSchema } from '../db/schema/user-preferences';

// ============================================================================
// Types
// ============================================================================

/**
 * Classification result for a single job listing
 */
export interface ClassificationResult {
  listingId: string;
  relevanceScore: number; // 0-100
  matchReasons: string[];
  concerns: string[];
  suggestedTags: string[];
  summary: string;
}

/**
 * Extended user preferences for classification
 */
export interface UserPreferencesInput {
  desiredRole?: string | null;
  desiredTitles?: string[] | null;
  skills?: string[] | null;
  yearsExperience?: number | null;
  preferredLocation?: string | null;
  remotePreference?: 'remote' | 'hybrid' | 'onsite' | 'any' | null;
  salaryExpectationMin?: number | null;
  salaryExpectationMax?: number | null;
  salaryCurrency?: string | null;
  // Additional fields from ClassifyJobData.preferences
  keywords?: string[];
  excludeKeywords?: string[];
  preferredLocations?: string[];
  minSalary?: number;
  // Company preferences (optional future extension)
  preferredCompanyTypes?: string[];
  preferredCompanySizes?: ('startup' | 'small' | 'medium' | 'large' | 'enterprise')[];
}

/**
 * Job listing input for classification
 */
export interface ListingInput {
  id: string;
  title: string;
  company: string;
  location?: string | null;
  salary?: string | null;
  salaryMin?: number | null;
  salaryMax?: number | null;
  salaryCurrency?: string | null;
  description?: string | null;
  isRemote?: boolean | null;
  employmentType?: string | null;
  experienceLevel?: string | null;
}

/**
 * OpenAI response structure for classification
 */
interface OpenAIClassificationResponse {
  relevanceScore: number;
  matchReasons: string[];
  concerns: string[];
  suggestedTags: string[];
  summary: string;
}

/**
 * Batch classification options
 */
export interface BatchClassificationOptions {
  /** Maximum concurrent API calls */
  concurrency?: number;
  /** Delay between API calls in ms (for rate limiting) */
  delayMs?: number;
  /** Maximum retries per listing */
  maxRetries?: number;
  /** Retry delay in ms */
  retryDelayMs?: number;
}

// ============================================================================
// Constants
// ============================================================================

const DEFAULT_MODEL = 'gpt-4o-mini';
const DEFAULT_TEMPERATURE = 0.3; // Lower temperature for more consistent results
const DEFAULT_MAX_TOKENS = 1000;

const DEFAULT_BATCH_OPTIONS: Required<BatchClassificationOptions> = {
  concurrency: 3,
  delayMs: 200,
  maxRetries: 3,
  retryDelayMs: 1000,
};

// ============================================================================
// Service Class
// ============================================================================

/**
 * Classification Service
 * Handles all AI-powered job classification operations
 */
export class ClassificationService {
  private openai: OpenAI | null = null;
  private isInitialized = false;

  /**
   * Initialize the OpenAI client
   * Lazy initialization to allow running without API key for testing
   */
  private initialize(): void {
    if (this.isInitialized) return;

    const apiKey = config.OPENAI_API_KEY;
    if (!apiKey) {
      console.warn(
        '[ClassificationService] OPENAI_API_KEY not configured - AI classification disabled'
      );
      this.isInitialized = true;
      return;
    }

    this.openai = new OpenAI({
      apiKey,
    });

    this.isInitialized = true;
    console.log('[ClassificationService] OpenAI client initialized');
  }

  /**
   * Check if the service is available (has API key configured)
   */
  isAvailable(): boolean {
    this.initialize();
    return this.openai !== null;
  }

  /**
   * Build the system prompt for classification
   */
  private buildSystemPrompt(): string {
    return `You are an expert job matching assistant that analyzes job listings against user preferences.
Your task is to evaluate how well a job listing matches a candidate's profile and preferences.

You must respond with a JSON object containing:
- relevanceScore: A number from 0-100 indicating how well the job matches (100 = perfect match)
- matchReasons: An array of 2-5 specific reasons why this job is a good match
- concerns: An array of 0-3 potential concerns or mismatches
- suggestedTags: An array of 2-4 relevant tags for categorization (e.g., "remote", "senior-level", "startup", "high-salary")
- summary: A 2-3 sentence summary of the job and its fit for the candidate

Scoring Guidelines:
- 90-100: Excellent match - meets most/all criteria, highly recommended
- 70-89: Good match - meets key criteria, worth applying
- 50-69: Moderate match - some alignment but notable gaps
- 30-49: Weak match - limited alignment with preferences
- 0-29: Poor match - does not align with candidate's goals

Consider these factors in order of importance:
1. Job title/role alignment with desired position
2. Required skills match
3. Location and remote work preferences
4. Salary range alignment
5. Experience level match
6. Company type/industry fit

Be concise and specific in your analysis. Focus on actionable insights.`;
  }

  /**
   * Build the user prompt for a specific listing and preferences
   */
  private buildUserPrompt(listing: ListingInput, preferences: UserPreferencesInput): string {
    // Build user profile section
    const profileParts: string[] = [];

    if (preferences.desiredRole) {
      profileParts.push(`Desired Role: ${preferences.desiredRole}`);
    }

    if (preferences.desiredTitles?.length) {
      profileParts.push(`Target Titles: ${preferences.desiredTitles.join(', ')}`);
    }

    if (preferences.skills?.length) {
      profileParts.push(`Skills: ${preferences.skills.join(', ')}`);
    }

    if (preferences.yearsExperience !== null && preferences.yearsExperience !== undefined) {
      profileParts.push(`Years of Experience: ${preferences.yearsExperience}`);
    }

    if (preferences.preferredLocation) {
      profileParts.push(`Preferred Location: ${preferences.preferredLocation}`);
    }

    if (preferences.preferredLocations?.length) {
      profileParts.push(`Acceptable Locations: ${preferences.preferredLocations.join(', ')}`);
    }

    if (preferences.remotePreference && preferences.remotePreference !== 'any') {
      const remoteMap = {
        remote: 'Remote work strongly preferred',
        hybrid: 'Hybrid work preferred',
        onsite: 'On-site work preferred',
      };
      profileParts.push(
        `Remote Preference: ${remoteMap[preferences.remotePreference] || preferences.remotePreference}`
      );
    }

    if (preferences.salaryExpectationMin || preferences.salaryExpectationMax) {
      const currency = preferences.salaryCurrency || 'EUR';
      if (preferences.salaryExpectationMin && preferences.salaryExpectationMax) {
        profileParts.push(
          `Salary Expectation: ${currency} ${preferences.salaryExpectationMin.toLocaleString()} - ${preferences.salaryExpectationMax.toLocaleString()}`
        );
      } else if (preferences.salaryExpectationMin) {
        profileParts.push(
          `Minimum Salary: ${currency} ${preferences.salaryExpectationMin.toLocaleString()}+`
        );
      }
    }

    if (preferences.keywords?.length) {
      profileParts.push(`Preferred Keywords: ${preferences.keywords.join(', ')}`);
    }

    if (preferences.excludeKeywords?.length) {
      profileParts.push(`Keywords to Avoid: ${preferences.excludeKeywords.join(', ')}`);
    }

    if (preferences.preferredCompanyTypes?.length) {
      profileParts.push(`Preferred Company Types: ${preferences.preferredCompanyTypes.join(', ')}`);
    }

    if (preferences.preferredCompanySizes?.length) {
      profileParts.push(`Preferred Company Sizes: ${preferences.preferredCompanySizes.join(', ')}`);
    }

    // Build job listing section
    const listingParts: string[] = [`Title: ${listing.title}`, `Company: ${listing.company}`];

    if (listing.location) {
      listingParts.push(`Location: ${listing.location}`);
    }

    if (listing.isRemote) {
      listingParts.push('Remote: Yes');
    }

    if (listing.salary) {
      listingParts.push(`Salary: ${listing.salary}`);
    } else if (listing.salaryMin || listing.salaryMax) {
      const currency = listing.salaryCurrency || 'EUR';
      if (listing.salaryMin && listing.salaryMax) {
        listingParts.push(
          `Salary Range: ${currency} ${listing.salaryMin.toLocaleString()} - ${listing.salaryMax.toLocaleString()}`
        );
      } else if (listing.salaryMin) {
        listingParts.push(`Minimum Salary: ${currency} ${listing.salaryMin.toLocaleString()}+`);
      } else if (listing.salaryMax) {
        listingParts.push(
          `Maximum Salary: Up to ${currency} ${listing.salaryMax.toLocaleString()}`
        );
      }
    }

    if (listing.employmentType) {
      listingParts.push(`Employment Type: ${listing.employmentType}`);
    }

    if (listing.experienceLevel) {
      listingParts.push(`Experience Level: ${listing.experienceLevel}`);
    }

    if (listing.description) {
      // Truncate description to avoid token limits
      const maxDescLength = 2000;
      const truncatedDesc =
        listing.description.length > maxDescLength
          ? `${listing.description.substring(0, maxDescLength)}...`
          : listing.description;
      listingParts.push(`\nDescription:\n${truncatedDesc}`);
    }

    return `## Candidate Profile
${profileParts.length > 0 ? profileParts.join('\n') : 'No specific preferences provided'}

## Job Listing
${listingParts.join('\n')}

Analyze this job listing against the candidate profile and provide your assessment in JSON format.`;
  }

  /**
   * Parse and validate the OpenAI response
   */
  private parseResponse(content: string, listingId: string): ClassificationResult {
    try {
      // Try to extract JSON from the response (handle markdown code blocks)
      let jsonStr = content;

      // Check for markdown code blocks
      const jsonMatch = content.match(/```(?:json)?\s*([\s\S]*?)```/);
      if (jsonMatch) {
        jsonStr = jsonMatch[1].trim();
      }

      const parsed = JSON.parse(jsonStr) as OpenAIClassificationResponse;

      // Validate and clamp relevance score
      const relevanceScore = Math.max(0, Math.min(100, Math.round(parsed.relevanceScore ?? 50)));

      // Validate arrays
      const matchReasons = Array.isArray(parsed.matchReasons)
        ? parsed.matchReasons.filter((r): r is string => typeof r === 'string').slice(0, 5)
        : [];

      const concerns = Array.isArray(parsed.concerns)
        ? parsed.concerns.filter((c): c is string => typeof c === 'string').slice(0, 3)
        : [];

      const suggestedTags = Array.isArray(parsed.suggestedTags)
        ? parsed.suggestedTags.filter((t): t is string => typeof t === 'string').slice(0, 4)
        : [];

      // Validate summary
      const summary =
        typeof parsed.summary === 'string' && parsed.summary.length > 0
          ? parsed.summary.substring(0, 500)
          : 'No summary available';

      return {
        listingId,
        relevanceScore,
        matchReasons,
        concerns,
        suggestedTags,
        summary,
      };
    } catch (error) {
      console.error(
        `[ClassificationService] Failed to parse OpenAI response for listing ${listingId}:`,
        error
      );

      // Return a default result on parse failure
      return {
        listingId,
        relevanceScore: 50,
        matchReasons: ['Unable to analyze - using default score'],
        concerns: ['AI analysis failed'],
        suggestedTags: [],
        summary: 'Classification analysis failed. Please review manually.',
      };
    }
  }

  /**
   * Classify a single job listing
   */
  async classifyListing(
    listing: ListingInput,
    preferences: UserPreferencesInput
  ): Promise<ClassificationResult> {
    this.initialize();

    // If OpenAI is not available, return a basic classification
    if (!this.openai) {
      return this.createFallbackClassification(listing, preferences);
    }

    try {
      const response = await this.openai.chat.completions.create({
        model: DEFAULT_MODEL,
        temperature: DEFAULT_TEMPERATURE,
        max_tokens: DEFAULT_MAX_TOKENS,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content: this.buildSystemPrompt(),
          },
          {
            role: 'user',
            content: this.buildUserPrompt(listing, preferences),
          },
        ],
      });

      const content = response.choices[0]?.message?.content;
      if (!content) {
        throw new Error('Empty response from OpenAI');
      }

      return this.parseResponse(content, listing.id);
    } catch (error) {
      // Handle specific OpenAI errors
      if (error instanceof OpenAI.APIError) {
        console.error(`[ClassificationService] OpenAI API error for listing ${listing.id}:`, {
          status: error.status,
          message: error.message,
          code: error.code,
        });

        // Handle rate limiting
        if (error.status === 429) {
          throw new RateLimitError('OpenAI rate limit exceeded', error.headers?.['retry-after']);
        }

        // Handle authentication errors - return fallback instead of throwing
        if (error.status === 401 || error.status === 403) {
          console.warn('[ClassificationService] Authentication failed, using fallback classification');
          return this.createFallbackClassification(listing, preferences);
        }

        // Handle other API errors
        throw new ClassificationError(`OpenAI API error: ${error.message}`, listing.id);
      }

      throw error;
    }
  }

  /**
   * Classify a single listing with retry logic
   */
  async classifyWithRetry(
    listing: ListingInput,
    preferences: UserPreferencesInput,
    maxRetries = 3,
    retryDelayMs = 1000
  ): Promise<ClassificationResult> {
    let lastError: Error | null = null;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        return await this.classifyListing(listing, preferences);
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));

        // Don't retry on certain errors
        if (error instanceof ClassificationError) {
          // Parse errors shouldn't be retried
          throw error;
        }

        console.warn(
          `[ClassificationService] Classification attempt ${attempt}/${maxRetries} failed for listing ${listing.id}:`,
          lastError.message
        );

        // Handle rate limiting with exponential backoff
        if (error instanceof RateLimitError) {
          const waitTime = error.retryAfter
            ? Number.parseInt(error.retryAfter, 10) * 1000
            : retryDelayMs * 2 ** (attempt - 1);
          console.log(`[ClassificationService] Rate limited, waiting ${waitTime}ms before retry`);
          await this.sleep(waitTime);
          continue;
        }

        // Standard exponential backoff
        if (attempt < maxRetries) {
          const backoffTime = retryDelayMs * 2 ** (attempt - 1);
          await this.sleep(backoffTime);
        }
      }
    }

    // All retries exhausted - return fallback
    console.error(`[ClassificationService] All retries exhausted for listing ${listing.id}`);
    return this.createFallbackClassification(listing, preferences);
  }

  /**
   * Classify multiple listings in batch
   */
  async classifyBatch(
    listings: ListingInput[],
    preferences: UserPreferencesInput,
    options: BatchClassificationOptions = {}
  ): Promise<ClassificationResult[]> {
    const opts = { ...DEFAULT_BATCH_OPTIONS, ...options };
    const results: ClassificationResult[] = [];

    console.log(
      `[ClassificationService] Starting batch classification of ${listings.length} listings`
    );

    // Process listings with controlled concurrency
    const chunks = this.chunkArray(listings, opts.concurrency);

    for (const chunk of chunks) {
      const chunkPromises = chunk.map(async (listing) => {
        try {
          return await this.classifyWithRetry(
            listing,
            preferences,
            opts.maxRetries,
            opts.retryDelayMs
          );
        } catch (error) {
          console.error(`[ClassificationService] Failed to classify listing ${listing.id}:`, error);
          return this.createFallbackClassification(listing, preferences);
        }
      });

      const chunkResults = await Promise.all(chunkPromises);
      results.push(...chunkResults);

      // Add delay between chunks to avoid rate limiting
      if (opts.delayMs > 0 && chunks.indexOf(chunk) < chunks.length - 1) {
        await this.sleep(opts.delayMs);
      }
    }

    console.log(
      `[ClassificationService] Batch classification complete: ${results.length} listings processed`
    );
    return results;
  }

  /**
   * Create a fallback classification using simple keyword matching
   * Used when OpenAI is unavailable or fails
   */
  private createFallbackClassification(
    listing: ListingInput,
    preferences: UserPreferencesInput
  ): ClassificationResult {
    let score = 50; // Base score
    const matchReasons: string[] = [];
    const concerns: string[] = [];
    const suggestedTags: string[] = [];

    const textToSearch =
      `${listing.title} ${listing.company} ${listing.description ?? ''}`.toLowerCase();

    // Check desired role/titles
    if (preferences.desiredRole) {
      if (textToSearch.includes(preferences.desiredRole.toLowerCase())) {
        score += 15;
        matchReasons.push(`Title matches desired role: ${preferences.desiredRole}`);
      }
    }

    if (preferences.desiredTitles?.length) {
      const matchingTitles = preferences.desiredTitles.filter((t) =>
        listing.title.toLowerCase().includes(t.toLowerCase())
      );
      if (matchingTitles.length > 0) {
        score += 10 * matchingTitles.length;
        matchReasons.push(`Title matches: ${matchingTitles.join(', ')}`);
      }
    }

    // Check skills
    if (preferences.skills?.length) {
      const matchingSkills = preferences.skills.filter((skill) =>
        textToSearch.includes(skill.toLowerCase())
      );
      const matchRatio = matchingSkills.length / preferences.skills.length;
      score += Math.round(matchRatio * 20);

      if (matchingSkills.length > 0) {
        matchReasons.push(`Skills mentioned: ${matchingSkills.slice(0, 3).join(', ')}`);
      }
      if (matchRatio < 0.5 && preferences.skills.length > 3) {
        concerns.push('Limited skill overlap with requirements');
      }
    }

    // Check keywords
    if (preferences.keywords?.length) {
      for (const keyword of preferences.keywords) {
        if (textToSearch.includes(keyword.toLowerCase())) {
          score += 5;
        }
      }
    }

    // Check exclude keywords
    if (preferences.excludeKeywords?.length) {
      for (const keyword of preferences.excludeKeywords) {
        if (textToSearch.includes(keyword.toLowerCase())) {
          score -= 15;
          concerns.push(`Contains excluded keyword: ${keyword}`);
        }
      }
    }

    // Check remote preference
    if (preferences.remotePreference === 'remote' && listing.isRemote) {
      score += 10;
      matchReasons.push('Remote work available');
      suggestedTags.push('remote');
    } else if (preferences.remotePreference === 'remote' && !listing.isRemote) {
      score -= 10;
      concerns.push('Position may not be remote');
    }

    if (listing.isRemote) {
      suggestedTags.push('remote');
    }

    // Check location
    if (preferences.preferredLocation && listing.location) {
      if (listing.location.toLowerCase().includes(preferences.preferredLocation.toLowerCase())) {
        score += 10;
        matchReasons.push(`Location matches: ${listing.location}`);
      }
    }

    // Check salary
    if (preferences.salaryExpectationMin && listing.salaryMax) {
      if (listing.salaryMax >= preferences.salaryExpectationMin) {
        matchReasons.push('Salary range overlaps with expectations');
      } else {
        score -= 15;
        concerns.push('Salary may be below expectations');
      }
    }

    // Add experience level tag
    if (listing.experienceLevel) {
      suggestedTags.push(listing.experienceLevel);
    }

    // Add employment type tag
    if (listing.employmentType) {
      suggestedTags.push(listing.employmentType);
    }

    // Ensure at least one match reason or concern
    if (matchReasons.length === 0) {
      matchReasons.push('Basic job listing - review required');
    }

    // Clamp score
    score = Math.max(0, Math.min(100, score));

    // Generate simple summary
    const summary = listing.description
      ? this.generateSimpleSummary(listing.title, listing.company, listing.description)
      : `${listing.title} position at ${listing.company}. Review the full listing for details.`;

    return {
      listingId: listing.id,
      relevanceScore: score,
      matchReasons,
      concerns,
      suggestedTags: [...new Set(suggestedTags)].slice(0, 4), // Remove duplicates
      summary,
    };
  }

  /**
   * Generate a simple summary without AI
   */
  private generateSimpleSummary(title: string, company: string, description: string): string {
    const truncated = description.substring(0, 300).trim();
    const lastSentenceEnd = Math.max(
      truncated.lastIndexOf('.'),
      truncated.lastIndexOf('!'),
      truncated.lastIndexOf('?')
    );

    const summaryText =
      lastSentenceEnd > 100 ? truncated.substring(0, lastSentenceEnd + 1) : `${truncated}...`;

    return `${title} at ${company}. ${summaryText}`;
  }

  /**
   * Helper to chunk an array
   */
  private chunkArray<T>(array: T[], size: number): T[][] {
    const chunks: T[][] = [];
    for (let i = 0; i < array.length; i += size) {
      chunks.push(array.slice(i, i + size));
    }
    return chunks;
  }

  /**
   * Helper for async sleep
   */
  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

// ============================================================================
// Custom Errors
// ============================================================================

/**
 * Error thrown when classification fails
 */
export class ClassificationError extends Error {
  constructor(
    message: string,
    public listingId: string
  ) {
    super(message);
    this.name = 'ClassificationError';
  }
}

/**
 * Error thrown when rate limited
 */
export class RateLimitError extends Error {
  constructor(
    message: string,
    public retryAfter?: string
  ) {
    super(message);
    this.name = 'RateLimitError';
  }
}

// ============================================================================
// Singleton Instance
// ============================================================================

/**
 * Default classification service instance
 */
export const classificationService = new ClassificationService();
