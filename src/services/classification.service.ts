/**
 * AI Classification Service
 * Handles OpenAI-powered job listing classification and relevance scoring
 * Uses two-stage classification: nano model for quick filtering, full model for detailed analysis
 */

import OpenAI from 'openai';
import { config } from '../config';
import type { listings as listingsSchema } from '../db/schema/listings';
import type { userPreferences as userPreferencesSchema } from '../db/schema/user-preferences';
import type {
  CompanySize,
  EducationLevel,
  EmploymentTypePreference,
  RemotePreference,
} from '../db/schema/user-preferences';

// ============================================================================
// Types
// ============================================================================

/**
 * Quick classification result from nano model (Stage 1)
 */
export interface QuickClassification {
  relevant: boolean;
  confidence: number; // 0.0 - 1.0
  quickReason: string;
}

/**
 * Full classification result from full model (Stage 2)
 */
export interface FullClassification {
  score: number; // 0-100
  matchReasons: string[];
  concerns: string[];
  suggestedTags: string[];
  summary: string;
}

/**
 * Combined classification result from two-stage process
 */
export interface ClassificationResult {
  listingId: string;
  relevanceScore: number; // 0-100
  matchReasons: string[];
  concerns: string[];
  suggestedTags: string[];
  summary: string;
  /** Which stage produced the final result */
  stage: 'nano' | 'full';
  /** Nano model confidence (if nano was run) */
  nanoConfidence?: number;
  /** Which model was used for the final result */
  modelUsed: string;
}

/**
 * Extended user preferences for classification (legacy compatibility)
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
  preferredCompanySizes?: CompanySize[] | null;
  // Extended profile fields for full classification
  maxCommuteKm?: number | null;
  willingToRelocate?: boolean | null;
  educationLevel?: EducationLevel | null;
  preferredIndustries?: string[] | null;
  excludedCompanies?: string[] | null;
  employmentTypes?: EmploymentTypePreference[] | null;
  careerGoals?: string | null;
  dealBreakers?: string[] | null;
  niceToHaves?: string[] | null;
  // Classifier settings
  nanoModel?: string | null;
  fullModel?: string | null;
  nanoThreshold?: number | null;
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
 * OpenAI response structure for quick classification
 */
interface OpenAIQuickResponse {
  relevant: boolean;
  confidence: number;
  reason: string;
}

/**
 * OpenAI response structure for full classification
 */
interface OpenAIFullResponse {
  score: number;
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

/**
 * Classification prompts preview (for debugging)
 */
export interface ClassificationPromptsPreview {
  nano: {
    system: string;
    user: string;
  };
  full: {
    system: string;
    user: string;
  };
  models: {
    nano: string;
    full: string;
  };
  settings: {
    nanoThreshold: number;
    nanoMaxTokens: number;
    fullMaxTokens: number;
    temperature: number;
  };
}

/**
 * Debug info for a single classification stage
 */
export interface ClassificationStageDebug {
  stage: 'nano' | 'full';
  model: string;
  request: {
    systemPrompt: string;
    userPrompt: string;
    maxTokens: number;
    temperature?: number;
    responseFormat?: string;
  };
  rawResponse: {
    id: string;
    model: string;
    content: string;
    finishReason: string | null;
    usage: {
      prompt_tokens: number;
      completion_tokens: number;
      total_tokens: number;
    } | null;
  } | null;
  parsed: QuickClassification | FullClassification | null;
  timeMs: number;
  error?: string;
}

/**
 * Full debug result from classification
 */
export interface ClassificationDebugResult {
  prompts: ClassificationPromptsPreview;
  stages: ClassificationStageDebug[];
  parsed: ClassificationResult;
  totalTimeMs: number;
  error?: string;
}

/**
 * Two-stage classification options
 */
export interface TwoStageOptions extends BatchClassificationOptions {
  /** Nano model confidence threshold (0.0-1.0). Jobs below this are filtered out. Default: 0.5 */
  nanoThreshold?: number;
  /** Override nano model name */
  nanoModel?: string;
  /** Override full model name */
  fullModel?: string;
  /** Skip nano stage and run full classification on all listings */
  skipNanoStage?: boolean;
}

// ============================================================================
// Constants
// ============================================================================

const DEFAULT_NANO_MODEL = 'gpt-5-nano';
const DEFAULT_NANO_FALLBACK_MODEL = 'gpt-5-mini'; // Fallback if nano fails
const DEFAULT_FULL_MODEL = 'gpt-5.2';
const DEFAULT_TEMPERATURE = 0.3; // Lower temperature for more consistent results
// Token limits for classification responses
// Nano: needs ~300-500 tokens for JSON response {"relevant":true,"confidence":0.8,"reason":"..."}
// Previous value of 200 caused finish_reason: "length" errors
const DEFAULT_NANO_MAX_TOKENS = 500;
// Full: needs ~800-1500 tokens for detailed analysis with matchReasons, concerns, summary
const DEFAULT_FULL_MAX_TOKENS = 1500;
const DEFAULT_NANO_THRESHOLD = 0.5;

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
 * Handles all AI-powered job classification operations with two-stage classification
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

  // ============================================================================
  // Stage 1: Nano (Quick Filter) Classification
  // ============================================================================

  /**
   * Build the system prompt for nano (quick filter) classification
   * Uses a very simple format optimized for lightweight models
   */
  private buildNanoSystemPrompt(preferences: UserPreferencesInput): string {
    const desiredRole = preferences.desiredRole || 'software developer';
    const skills = preferences.skills?.slice(0, 3).join(', ') || 'programming';

    // Very simple prompt - nano models struggle with complex instructions
    return `Job filter. Candidate wants: ${desiredRole}. Skills: ${skills}.

IMPORTANT: Respond in the same language as the job listing. If the job is in German, respond in German. If in English, respond in English.

Reply with ONLY this JSON (no other text):
{"relevant":true,"confidence":0.8,"reason":"matches role"}

OR

{"relevant":false,"confidence":0.3,"reason":"wrong field"}`;
  }

  /**
   * Build the user prompt for nano classification
   * Kept very short to work with lightweight models
   */
  private buildNanoUserPrompt(listing: ListingInput): string {
    // Keep it minimal for nano model
    const parts: string[] = [`Job: ${listing.title}`, `Company: ${listing.company}`];

    if (listing.location) parts.push(`Location: ${listing.location}`);
    if (listing.isRemote) parts.push('Remote: Yes');

    // Very short description snippet for nano
    if (listing.description) {
      const snippet = listing.description.substring(0, 200).replace(/\s+/g, ' ').trim();
      parts.push(`Desc: ${snippet}`);
    }

    return parts.join(' | ');
  }

  /**
   * Perform quick (nano) classification on a single listing
   * Stage 1: Fast, cheap initial relevance check
   * Falls back to gpt-5-mini if nano returns empty response
   */
  async classifyQuick(
    listing: ListingInput,
    preferences: UserPreferencesInput,
    modelOverride?: string
  ): Promise<QuickClassification> {
    this.initialize();

    const model = modelOverride || preferences.nanoModel || DEFAULT_NANO_MODEL;

    // If OpenAI is not available, use fallback
    if (!this.openai) {
      return this.createQuickFallback(listing, preferences);
    }

    try {
      const result = await this.tryNanoClassification(listing, preferences, model);
      return result;
    } catch (error) {
      // If nano model fails, try fallback to gpt-5-mini
      if (model === DEFAULT_NANO_MODEL || model === 'gpt-5-nano') {
        console.warn(
          `[ClassificationService] gpt-5-nano failed for ${listing.id}, trying gpt-5-mini fallback`
        );
        try {
          return await this.tryNanoClassification(
            listing,
            preferences,
            DEFAULT_NANO_FALLBACK_MODEL
          );
        } catch (fallbackError) {
          console.error(
            `[ClassificationService] gpt-5-mini fallback also failed:`,
            fallbackError instanceof Error ? fallbackError.message : fallbackError
          );
        }
      }

      // Handle specific API errors
      if (error instanceof OpenAI.APIError) {
        console.error(`[ClassificationService] OpenAI API error in nano classification:`, {
          status: error.status,
          message: error.message,
          model,
        });

        if (error.status === 429) {
          throw new RateLimitError('OpenAI rate limit exceeded', error.headers?.['retry-after']);
        }

        if (error.status === 401 || error.status === 403) {
          return this.createQuickFallback(listing, preferences);
        }
      }

      // Return fallback instead of throwing
      console.warn(`[ClassificationService] Using keyword fallback for ${listing.id}`);
      return this.createQuickFallback(listing, preferences);
    }
  }

  /**
   * Internal method to attempt nano classification with a specific model
   */
  private async tryNanoClassification(
    listing: ListingInput,
    preferences: UserPreferencesInput,
    model: string
  ): Promise<QuickClassification> {
    if (!this.openai) {
      throw new Error('OpenAI client not initialized');
    }

    const systemPrompt = this.buildNanoSystemPrompt(preferences);
    const userPrompt = this.buildNanoUserPrompt(listing);

    console.log(`[ClassificationService] Nano classification attempt with model: ${model}`);
    console.log(`[ClassificationService] System prompt length: ${systemPrompt.length}`);
    console.log(`[ClassificationService] User prompt length: ${userPrompt.length}`);

    const response = await this.openai.chat.completions.create({
      model,
      // Note: gpt-5-nano only supports default temperature (1) and doesn't support response_format
      max_completion_tokens: DEFAULT_NANO_MAX_TOKENS,
      messages: [
        {
          role: 'system',
          content: systemPrompt,
        },
        {
          role: 'user',
          content: userPrompt,
        },
      ],
    });

    const content = response.choices[0]?.message?.content;
    const finishReason = response.choices[0]?.finish_reason;
    const usage = response.usage;

    console.log(`[ClassificationService] Nano response for ${listing.id}:`, {
      model,
      finishReason,
      contentLength: content?.length ?? 0,
      contentPreview: content?.substring(0, 100) ?? '(empty)',
      promptTokens: usage?.prompt_tokens,
      completionTokens: usage?.completion_tokens,
    });

    if (!content || content.trim() === '') {
      throw new Error(`Empty response from ${model} (finish_reason: ${finishReason})`);
    }

    return this.parseQuickResponse(content);
  }

  /**
   * Parse nano classification response
   * Handles various response formats from different models
   */
  private parseQuickResponse(content: string): QuickClassification {
    try {
      let jsonStr = content.trim();

      // Try to extract JSON from markdown code blocks
      const jsonMatch = content.match(/```(?:json)?\s*([\s\S]*?)```/);
      if (jsonMatch) {
        jsonStr = jsonMatch[1].trim();
      }

      // Try to find JSON object in the response
      const jsonObjectMatch = jsonStr.match(/\{[\s\S]*\}/);
      if (jsonObjectMatch) {
        jsonStr = jsonObjectMatch[0];
      }

      const parsed = JSON.parse(jsonStr) as OpenAIQuickResponse;

      return {
        relevant: Boolean(parsed.relevant),
        confidence: Math.max(0, Math.min(1, parsed.confidence ?? 0.5)),
        quickReason: typeof parsed.reason === 'string' ? parsed.reason : 'No reason provided',
      };
    } catch (parseError) {
      console.warn(
        `[ClassificationService] Failed to parse nano response as JSON:`,
        content.substring(0, 200)
      );

      // Try to extract relevance from plain text response
      const lowerContent = content.toLowerCase();
      const isRelevant =
        lowerContent.includes('relevant') && !lowerContent.includes('not relevant');
      const isNotRelevant =
        lowerContent.includes('not relevant') || lowerContent.includes('irrelevant');

      if (isNotRelevant) {
        return {
          relevant: false,
          confidence: 0.4,
          quickReason: 'Parsed as not relevant from text response',
        };
      }

      // Default to relevant on parse error to avoid false negatives
      return {
        relevant: true,
        confidence: 0.5,
        quickReason: 'Parse error - defaulting to relevant',
      };
    }
  }

  /**
   * Create a fallback quick classification using keyword matching
   */
  private createQuickFallback(
    listing: ListingInput,
    preferences: UserPreferencesInput
  ): QuickClassification {
    let score = 0.5; // Base confidence
    const reasons: string[] = [];

    const textToSearch =
      `${listing.title} ${listing.company} ${listing.description ?? ''}`.toLowerCase();

    // Check desired role
    if (preferences.desiredRole) {
      if (textToSearch.includes(preferences.desiredRole.toLowerCase())) {
        score += 0.2;
        reasons.push('role match');
      }
    }

    // Check skills
    if (preferences.skills?.length) {
      const matchingSkills = preferences.skills.filter((s) =>
        textToSearch.includes(s.toLowerCase())
      );
      const skillRatio = matchingSkills.length / preferences.skills.length;
      score += skillRatio * 0.2;
      if (matchingSkills.length > 0) {
        reasons.push(`${matchingSkills.length} skill(s) match`);
      }
    }

    // Check remote preference
    if (preferences.remotePreference === 'remote' && listing.isRemote) {
      score += 0.1;
      reasons.push('remote available');
    }

    // Check location
    if (preferences.preferredLocation && listing.location) {
      if (listing.location.toLowerCase().includes(preferences.preferredLocation.toLowerCase())) {
        score += 0.1;
        reasons.push('location match');
      }
    }

    score = Math.min(1, score);

    return {
      relevant: score >= 0.4,
      confidence: score,
      quickReason: reasons.length > 0 ? reasons.join(', ') : 'basic keyword analysis',
    };
  }

  // ============================================================================
  // Stage 2: Full Classification
  // ============================================================================

  /**
   * Build the comprehensive system prompt for full classification
   */
  private buildFullSystemPrompt(): string {
    return `You are a job matching expert. Analyze this job listing against the candidate's complete profile.

IMPORTANT: Your response (summary, matchReasons, concerns) must be in the SAME LANGUAGE as the job listing. If the job description is in German, write your summary, matchReasons, and concerns in German. If in English, respond in English. Match the language of the job description.

Analyze and respond with JSON:
{
  "score": 0-100,
  "matchReasons": ["reason1", "reason2"],
  "concerns": ["concern1"],
  "suggestedTags": ["tag1", "tag2"],
  "summary": "2-3 sentence summary"
}

Scoring Guidelines:
- 90-100: Excellent match - meets most/all criteria, highly recommended
- 70-89: Good match - meets key criteria, worth applying
- 50-69: Moderate match - some alignment but notable gaps
- 30-49: Weak match - limited alignment with preferences
- 0-29: Poor match - does not align with candidate's goals

Consider factors in order of importance:
1. Job title/role alignment with desired position
2. Required skills match
3. Location and remote work preferences
4. Salary range alignment
5. Experience level match
6. Company type/industry fit
7. Deal breakers and nice-to-haves

Provide 2-5 specific match reasons and 0-3 concerns. Be concise and actionable.`;
  }

  /**
   * Build the comprehensive user prompt for full classification
   */
  private buildFullUserPrompt(listing: ListingInput, preferences: UserPreferencesInput): string {
    // Build comprehensive profile section
    const profileParts: string[] = [];

    if (preferences.desiredRole) {
      profileParts.push(`- Desired Role: ${preferences.desiredRole}`);
    }

    if (preferences.desiredTitles?.length) {
      profileParts.push(`- Target Titles: ${preferences.desiredTitles.join(', ')}`);
    }

    if (preferences.skills?.length) {
      profileParts.push(`- Skills: ${preferences.skills.join(', ')}`);
    }

    if (preferences.yearsExperience !== null && preferences.yearsExperience !== undefined) {
      profileParts.push(`- Experience: ${preferences.yearsExperience} years`);
    }

    if (preferences.educationLevel) {
      profileParts.push(`- Education: ${preferences.educationLevel}`);
    }

    if (preferences.preferredLocation) {
      const commuteStr = preferences.maxCommuteKm
        ? ` (max commute: ${preferences.maxCommuteKm}km)`
        : '';
      profileParts.push(`- Location: ${preferences.preferredLocation}${commuteStr}`);
    }

    if (preferences.remotePreference && preferences.remotePreference !== 'any') {
      const remoteMap: Record<string, string> = {
        remote: 'Remote only',
        hybrid: 'Hybrid preferred',
        onsite: 'On-site preferred',
      };
      profileParts.push(`- Remote Preference: ${remoteMap[preferences.remotePreference]}`);
    }

    if (preferences.willingToRelocate !== null && preferences.willingToRelocate !== undefined) {
      profileParts.push(`- Willing to Relocate: ${preferences.willingToRelocate ? 'Yes' : 'No'}`);
    }

    if (preferences.salaryExpectationMin || preferences.salaryExpectationMax) {
      const currency = preferences.salaryCurrency || 'EUR';
      if (preferences.salaryExpectationMin && preferences.salaryExpectationMax) {
        profileParts.push(
          `- Salary Range: ${currency} ${preferences.salaryExpectationMin.toLocaleString()} - ${preferences.salaryExpectationMax.toLocaleString()}`
        );
      } else if (preferences.salaryExpectationMin) {
        profileParts.push(
          `- Minimum Salary: ${currency} ${preferences.salaryExpectationMin.toLocaleString()}+`
        );
      }
    }

    if (preferences.preferredCompanySizes?.length) {
      profileParts.push(`- Company Size: ${preferences.preferredCompanySizes.join(', ')}`);
    }

    if (preferences.preferredIndustries?.length) {
      profileParts.push(`- Industries: ${preferences.preferredIndustries.join(', ')}`);
    }

    if (preferences.excludedCompanies?.length) {
      profileParts.push(`- Excluded Companies: ${preferences.excludedCompanies.join(', ')}`);
    }

    if (preferences.employmentTypes?.length) {
      profileParts.push(`- Employment Types: ${preferences.employmentTypes.join(', ')}`);
    }

    if (preferences.careerGoals) {
      profileParts.push(`- Career Goals: ${preferences.careerGoals}`);
    }

    if (preferences.dealBreakers?.length) {
      profileParts.push(`- Deal Breakers: ${preferences.dealBreakers.join(', ')}`);
    }

    if (preferences.niceToHaves?.length) {
      profileParts.push(`- Nice to Haves: ${preferences.niceToHaves.join(', ')}`);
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

    return `CANDIDATE PROFILE:
${profileParts.length > 0 ? profileParts.join('\n') : 'No specific preferences provided'}

JOB LISTING:
${listingParts.join('\n')}

Analyze this job listing against the candidate profile and provide your assessment in JSON format.`;
  }

  /**
   * Perform full classification on a single listing
   * Stage 2: Comprehensive analysis with full profile
   */
  async classifyFull(
    listing: ListingInput,
    preferences: UserPreferencesInput,
    modelOverride?: string
  ): Promise<FullClassification> {
    this.initialize();

    const model = modelOverride || preferences.fullModel || DEFAULT_FULL_MODEL;

    // If OpenAI is not available, use fallback
    if (!this.openai) {
      return this.createFullFallback(listing, preferences);
    }

    try {
      const response = await this.openai.chat.completions.create({
        model,
        temperature: DEFAULT_TEMPERATURE,
        max_completion_tokens: DEFAULT_FULL_MAX_TOKENS,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content: this.buildFullSystemPrompt(),
          },
          {
            role: 'user',
            content: this.buildFullUserPrompt(listing, preferences),
          },
        ],
      });

      const content = response.choices[0]?.message?.content;
      if (!content) {
        throw new Error('Empty response from OpenAI');
      }

      return this.parseFullResponse(content);
    } catch (error) {
      if (error instanceof OpenAI.APIError) {
        console.error(`[ClassificationService] OpenAI API error in full classification:`, {
          status: error.status,
          message: error.message,
        });

        if (error.status === 429) {
          throw new RateLimitError('OpenAI rate limit exceeded', error.headers?.['retry-after']);
        }

        if (error.status === 401 || error.status === 403) {
          return this.createFullFallback(listing, preferences);
        }
      }

      throw error;
    }
  }

  /**
   * Parse full classification response
   */
  private parseFullResponse(content: string): FullClassification {
    try {
      let jsonStr = content;
      const jsonMatch = content.match(/```(?:json)?\s*([\s\S]*?)```/);
      if (jsonMatch) {
        jsonStr = jsonMatch[1].trim();
      }

      const parsed = JSON.parse(jsonStr) as OpenAIFullResponse;

      return {
        score: Math.max(0, Math.min(100, Math.round(parsed.score ?? 50))),
        matchReasons: Array.isArray(parsed.matchReasons)
          ? parsed.matchReasons.filter((r): r is string => typeof r === 'string').slice(0, 5)
          : [],
        concerns: Array.isArray(parsed.concerns)
          ? parsed.concerns.filter((c): c is string => typeof c === 'string').slice(0, 3)
          : [],
        suggestedTags: Array.isArray(parsed.suggestedTags)
          ? parsed.suggestedTags.filter((t): t is string => typeof t === 'string').slice(0, 4)
          : [],
        summary:
          typeof parsed.summary === 'string' && parsed.summary.length > 0
            ? parsed.summary.substring(0, 500)
            : 'No summary available',
      };
    } catch {
      return {
        score: 50,
        matchReasons: ['Unable to analyze - using default score'],
        concerns: ['AI analysis failed'],
        suggestedTags: [],
        summary: 'Classification analysis failed. Please review manually.',
      };
    }
  }

  /**
   * Create a fallback full classification using keyword matching
   */
  private createFullFallback(
    listing: ListingInput,
    preferences: UserPreferencesInput
  ): FullClassification {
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

    // Check excluded companies
    if (preferences.excludedCompanies?.length) {
      const companyLower = listing.company.toLowerCase();
      for (const excluded of preferences.excludedCompanies) {
        if (companyLower.includes(excluded.toLowerCase())) {
          score -= 30;
          concerns.push(`Excluded company: ${excluded}`);
        }
      }
    }

    // Check deal breakers
    if (preferences.dealBreakers?.length) {
      for (const dealBreaker of preferences.dealBreakers) {
        if (textToSearch.includes(dealBreaker.toLowerCase())) {
          score -= 20;
          concerns.push(`Contains deal breaker: ${dealBreaker}`);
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

    // Ensure at least one match reason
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
      score,
      matchReasons,
      concerns,
      suggestedTags: [...new Set(suggestedTags)].slice(0, 4),
      summary,
    };
  }

  // ============================================================================
  // Two-Stage Classification
  // ============================================================================

  /**
   * Perform two-stage classification on a single listing
   * Stage 1: Quick nano classification to filter out irrelevant jobs
   * Stage 2: Full classification only on jobs that pass Stage 1
   */
  async classifyTwoStage(
    listing: ListingInput,
    preferences: UserPreferencesInput,
    options: TwoStageOptions = {}
  ): Promise<ClassificationResult> {
    const threshold = options.nanoThreshold ?? preferences.nanoThreshold ?? DEFAULT_NANO_THRESHOLD;
    const nanoModel = options.nanoModel ?? preferences.nanoModel ?? DEFAULT_NANO_MODEL;
    const fullModel = options.fullModel ?? preferences.fullModel ?? DEFAULT_FULL_MODEL;

    // Stage 1: Quick classification (unless skipped)
    if (!options.skipNanoStage) {
      try {
        const quickResult = await this.classifyQuick(listing, preferences, nanoModel);

        // If not relevant or low confidence, return early with nano result
        if (!quickResult.relevant || quickResult.confidence < threshold) {
          // Create a user-friendly summary instead of technical filter message
          const userFriendlySummary = this.createUserFriendlyNanoSummary(
            listing,
            quickResult.quickReason,
            quickResult.confidence
          );

          return {
            listingId: listing.id,
            relevanceScore: Math.round(quickResult.confidence * 40), // Scale to 0-40 for filtered jobs
            matchReasons: [],
            concerns: [this.formatNanoConcern(quickResult.quickReason)],
            suggestedTags: [],
            summary: userFriendlySummary,
            stage: 'nano',
            nanoConfidence: quickResult.confidence,
            modelUsed: nanoModel,
          };
        }

        // Job passed nano filter, continue to full classification
        console.log(
          `[ClassificationService] Listing ${listing.id} passed nano filter (confidence: ${quickResult.confidence.toFixed(2)})`
        );

        // Stage 2: Full classification
        const fullResult = await this.classifyFull(listing, preferences, fullModel);

        return {
          listingId: listing.id,
          relevanceScore: fullResult.score,
          matchReasons: fullResult.matchReasons,
          concerns: fullResult.concerns,
          suggestedTags: fullResult.suggestedTags,
          summary: fullResult.summary,
          stage: 'full',
          nanoConfidence: quickResult.confidence,
          modelUsed: fullModel,
        };
      } catch (error) {
        // If nano fails, fall back to full classification
        console.warn(
          `[ClassificationService] Nano classification failed for ${listing.id}, falling back to full:`,
          error
        );
      }
    }

    // Direct full classification (nano skipped or failed)
    const fullResult = await this.classifyFull(listing, preferences, fullModel);

    return {
      listingId: listing.id,
      relevanceScore: fullResult.score,
      matchReasons: fullResult.matchReasons,
      concerns: fullResult.concerns,
      suggestedTags: fullResult.suggestedTags,
      summary: fullResult.summary,
      stage: 'full',
      modelUsed: fullModel,
    };
  }

  /**
   * Two-stage classification with retry logic
   */
  async classifyTwoStageWithRetry(
    listing: ListingInput,
    preferences: UserPreferencesInput,
    options: TwoStageOptions = {},
    maxRetries = 3,
    retryDelayMs = 1000
  ): Promise<ClassificationResult> {
    let lastError: Error | null = null;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        return await this.classifyTwoStage(listing, preferences, options);
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));

        console.warn(
          `[ClassificationService] Two-stage attempt ${attempt}/${maxRetries} failed for listing ${listing.id}:`,
          lastError.message
        );

        if (error instanceof RateLimitError) {
          const waitTime = error.retryAfter
            ? Number.parseInt(error.retryAfter, 10) * 1000
            : retryDelayMs * 2 ** (attempt - 1);
          await this.sleep(waitTime);
          continue;
        }

        if (attempt < maxRetries) {
          const backoffTime = retryDelayMs * 2 ** (attempt - 1);
          await this.sleep(backoffTime);
        }
      }
    }

    // All retries exhausted - return fallback
    console.error(`[ClassificationService] All retries exhausted for listing ${listing.id}`);
    const fallback = this.createFullFallback(listing, preferences);
    return {
      listingId: listing.id,
      relevanceScore: fallback.score,
      matchReasons: fallback.matchReasons,
      concerns: fallback.concerns,
      suggestedTags: fallback.suggestedTags,
      summary: fallback.summary,
      stage: 'full',
      modelUsed: 'fallback',
    };
  }

  // ============================================================================
  // Batch Classification
  // ============================================================================

  /**
   * Classify multiple listings using two-stage process
   */
  async classifyBatchTwoStage(
    listings: ListingInput[],
    preferences: UserPreferencesInput,
    options: TwoStageOptions = {}
  ): Promise<ClassificationResult[]> {
    const opts = { ...DEFAULT_BATCH_OPTIONS, ...options };
    const results: ClassificationResult[] = [];

    console.log(
      `[ClassificationService] Starting two-stage batch classification of ${listings.length} listings`
    );

    // Process listings with controlled concurrency
    const chunks = this.chunkArray(listings, opts.concurrency);

    for (const chunk of chunks) {
      const chunkPromises = chunk.map(async (listing) => {
        try {
          return await this.classifyTwoStageWithRetry(
            listing,
            preferences,
            options,
            opts.maxRetries,
            opts.retryDelayMs
          );
        } catch (error) {
          console.error(`[ClassificationService] Failed to classify listing ${listing.id}:`, error);
          const fallback = this.createFullFallback(listing, preferences);
          return {
            listingId: listing.id,
            relevanceScore: fallback.score,
            matchReasons: fallback.matchReasons,
            concerns: fallback.concerns,
            suggestedTags: fallback.suggestedTags,
            summary: fallback.summary,
            stage: 'full' as const,
            modelUsed: 'fallback',
          };
        }
      });

      const chunkResults = await Promise.all(chunkPromises);
      results.push(...chunkResults);

      if (opts.delayMs > 0 && chunks.indexOf(chunk) < chunks.length - 1) {
        await this.sleep(opts.delayMs);
      }
    }

    // Log statistics
    const nanoFiltered = results.filter((r) => r.stage === 'nano').length;
    const fullAnalyzed = results.filter((r) => r.stage === 'full').length;

    console.log(
      `[ClassificationService] Batch complete: ${results.length} total, ${nanoFiltered} filtered by nano, ${fullAnalyzed} fully analyzed`
    );

    return results;
  }

  // ============================================================================
  // Legacy Methods (for backward compatibility)
  // ============================================================================

  /**
   * Classify a single job listing (legacy method - uses two-stage internally)
   * @deprecated Use classifyTwoStage instead
   */
  async classifyListing(
    listing: ListingInput,
    preferences: UserPreferencesInput
  ): Promise<ClassificationResult> {
    return this.classifyTwoStage(listing, preferences);
  }

  /**
   * Classify a single listing with retry logic (legacy method)
   * @deprecated Use classifyTwoStageWithRetry instead
   */
  async classifyWithRetry(
    listing: ListingInput,
    preferences: UserPreferencesInput,
    maxRetries = 3,
    retryDelayMs = 1000
  ): Promise<ClassificationResult> {
    return this.classifyTwoStageWithRetry(listing, preferences, {}, maxRetries, retryDelayMs);
  }

  /**
   * Classify multiple listings in batch (legacy method - uses two-stage internally)
   * @deprecated Use classifyBatchTwoStage instead
   */
  async classifyBatch(
    listings: ListingInput[],
    preferences: UserPreferencesInput,
    options: BatchClassificationOptions = {}
  ): Promise<ClassificationResult[]> {
    return this.classifyBatchTwoStage(listings, preferences, options);
  }

  // ============================================================================
  // Debug Methods
  // ============================================================================

  /**
   * Get classification prompts without calling the API
   * Useful for debugging and previewing what will be sent to OpenAI
   */
  getClassificationPrompts(
    listing: ListingInput,
    preferences: UserPreferencesInput
  ): ClassificationPromptsPreview {
    const nanoSystemPrompt = this.buildNanoSystemPrompt(preferences);
    const nanoUserPrompt = this.buildNanoUserPrompt(listing);
    const fullSystemPrompt = this.buildFullSystemPrompt();
    const fullUserPrompt = this.buildFullUserPrompt(listing, preferences);

    return {
      nano: {
        system: nanoSystemPrompt,
        user: nanoUserPrompt,
      },
      full: {
        system: fullSystemPrompt,
        user: fullUserPrompt,
      },
      models: {
        nano: preferences.nanoModel || DEFAULT_NANO_MODEL,
        full: preferences.fullModel || DEFAULT_FULL_MODEL,
      },
      settings: {
        nanoThreshold: preferences.nanoThreshold ?? DEFAULT_NANO_THRESHOLD,
        nanoMaxTokens: DEFAULT_NANO_MAX_TOKENS,
        fullMaxTokens: DEFAULT_FULL_MAX_TOKENS,
        temperature: DEFAULT_TEMPERATURE,
      },
    };
  }

  /**
   * Classify a listing with full debug output
   * Returns prompts, raw API response, parsed result, and timing info
   */
  async classifyWithDebug(
    listing: ListingInput,
    preferences: UserPreferencesInput,
    options: TwoStageOptions = {}
  ): Promise<ClassificationDebugResult> {
    this.initialize();

    const startTime = Date.now();
    const threshold = options.nanoThreshold ?? preferences.nanoThreshold ?? DEFAULT_NANO_THRESHOLD;
    const nanoModel = options.nanoModel ?? preferences.nanoModel ?? DEFAULT_NANO_MODEL;
    const fullModel = options.fullModel ?? preferences.fullModel ?? DEFAULT_FULL_MODEL;

    // Get prompts
    const prompts = this.getClassificationPrompts(listing, preferences);

    // If OpenAI is not available, return fallback
    if (!this.openai) {
      const fallback = this.createFullFallback(listing, preferences);
      return {
        prompts,
        stages: [],
        parsed: {
          listingId: listing.id,
          relevanceScore: fallback.score,
          matchReasons: fallback.matchReasons,
          concerns: fallback.concerns,
          suggestedTags: fallback.suggestedTags,
          summary: fallback.summary,
          stage: 'full',
          modelUsed: 'fallback (no API key)',
        },
        totalTimeMs: Date.now() - startTime,
        error: 'OpenAI API key not configured - using keyword fallback',
      };
    }

    const stages: ClassificationStageDebug[] = [];

    // Stage 1: Nano classification (unless skipped)
    if (!options.skipNanoStage) {
      const nanoStartTime = Date.now();
      try {
        const nanoSystemPrompt = this.buildNanoSystemPrompt(preferences);
        const nanoUserPrompt = this.buildNanoUserPrompt(listing);

        const nanoResponse = await this.openai.chat.completions.create({
          model: nanoModel,
          max_completion_tokens: DEFAULT_NANO_MAX_TOKENS,
          messages: [
            { role: 'system', content: nanoSystemPrompt },
            { role: 'user', content: nanoUserPrompt },
          ],
        });

        const nanoContent = nanoResponse.choices[0]?.message?.content || '';
        const nanoParsed = this.parseQuickResponse(nanoContent);

        stages.push({
          stage: 'nano',
          model: nanoModel,
          request: {
            systemPrompt: nanoSystemPrompt,
            userPrompt: nanoUserPrompt,
            maxTokens: DEFAULT_NANO_MAX_TOKENS,
          },
          rawResponse: {
            id: nanoResponse.id,
            model: nanoResponse.model,
            content: nanoContent,
            finishReason: nanoResponse.choices[0]?.finish_reason || null,
            usage: nanoResponse.usage || null,
          },
          parsed: nanoParsed,
          timeMs: Date.now() - nanoStartTime,
        });

        // Check if we should continue to full classification
        if (!nanoParsed.relevant || nanoParsed.confidence < threshold) {
          // Create a user-friendly summary instead of technical filter message
          const userFriendlySummary = this.createUserFriendlyNanoSummary(
            listing,
            nanoParsed.quickReason,
            nanoParsed.confidence
          );

          return {
            prompts,
            stages,
            parsed: {
              listingId: listing.id,
              relevanceScore: Math.round(nanoParsed.confidence * 40),
              matchReasons: [],
              concerns: [this.formatNanoConcern(nanoParsed.quickReason)],
              suggestedTags: [],
              summary: userFriendlySummary,
              stage: 'nano',
              nanoConfidence: nanoParsed.confidence,
              modelUsed: nanoModel,
            },
            totalTimeMs: Date.now() - startTime,
          };
        }
      } catch (error) {
        stages.push({
          stage: 'nano',
          model: nanoModel,
          request: {
            systemPrompt: this.buildNanoSystemPrompt(preferences),
            userPrompt: this.buildNanoUserPrompt(listing),
            maxTokens: DEFAULT_NANO_MAX_TOKENS,
          },
          rawResponse: null,
          parsed: null,
          timeMs: Date.now() - nanoStartTime,
          error: error instanceof Error ? error.message : String(error),
        });
        // Continue to full classification on nano failure
      }
    }

    // Stage 2: Full classification
    const fullStartTime = Date.now();
    try {
      const fullSystemPrompt = this.buildFullSystemPrompt();
      const fullUserPrompt = this.buildFullUserPrompt(listing, preferences);

      const fullResponse = await this.openai.chat.completions.create({
        model: fullModel,
        temperature: DEFAULT_TEMPERATURE,
        max_completion_tokens: DEFAULT_FULL_MAX_TOKENS,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: fullSystemPrompt },
          { role: 'user', content: fullUserPrompt },
        ],
      });

      const fullContent = fullResponse.choices[0]?.message?.content || '';
      const fullParsed = this.parseFullResponse(fullContent);

      stages.push({
        stage: 'full',
        model: fullModel,
        request: {
          systemPrompt: fullSystemPrompt,
          userPrompt: fullUserPrompt,
          maxTokens: DEFAULT_FULL_MAX_TOKENS,
          temperature: DEFAULT_TEMPERATURE,
          responseFormat: 'json_object',
        },
        rawResponse: {
          id: fullResponse.id,
          model: fullResponse.model,
          content: fullContent,
          finishReason: fullResponse.choices[0]?.finish_reason || null,
          usage: fullResponse.usage || null,
        },
        parsed: fullParsed,
        timeMs: Date.now() - fullStartTime,
      });

      // Get nano confidence if we ran nano stage
      const nanoStage = stages.find((s) => s.stage === 'nano' && s.parsed);
      const nanoConfidence = nanoStage?.parsed
        ? (nanoStage.parsed as QuickClassification).confidence
        : undefined;

      return {
        prompts,
        stages,
        parsed: {
          listingId: listing.id,
          relevanceScore: fullParsed.score,
          matchReasons: fullParsed.matchReasons,
          concerns: fullParsed.concerns,
          suggestedTags: fullParsed.suggestedTags,
          summary: fullParsed.summary,
          stage: 'full',
          nanoConfidence,
          modelUsed: fullModel,
        },
        totalTimeMs: Date.now() - startTime,
      };
    } catch (error) {
      stages.push({
        stage: 'full',
        model: fullModel,
        request: {
          systemPrompt: this.buildFullSystemPrompt(),
          userPrompt: this.buildFullUserPrompt(listing, preferences),
          maxTokens: DEFAULT_FULL_MAX_TOKENS,
          temperature: DEFAULT_TEMPERATURE,
          responseFormat: 'json_object',
        },
        rawResponse: null,
        parsed: null,
        timeMs: Date.now() - fullStartTime,
        error: error instanceof Error ? error.message : String(error),
      });

      // Return fallback on error
      const fallback = this.createFullFallback(listing, preferences);
      return {
        prompts,
        stages,
        parsed: {
          listingId: listing.id,
          relevanceScore: fallback.score,
          matchReasons: fallback.matchReasons,
          concerns: fallback.concerns,
          suggestedTags: fallback.suggestedTags,
          summary: fallback.summary,
          stage: 'full',
          modelUsed: 'fallback',
        },
        totalTimeMs: Date.now() - startTime,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  // ============================================================================
  // Helper Methods
  // ============================================================================

  /**
   * Create a user-friendly summary for nano-filtered jobs
   * Instead of technical "[Filtered: 0.30]" messages, provide helpful context
   */
  private createUserFriendlyNanoSummary(
    listing: ListingInput,
    quickReason: string,
    confidence: number
  ): string {
    // Map common nano reasons to user-friendly explanations
    const reasonLower = quickReason.toLowerCase();

    if (reasonLower.includes('wrong field') || reasonLower.includes('different field')) {
      return `This ${listing.title} position at ${listing.company} appears to be in a different field than your target role. Review the full description to confirm.`;
    }

    if (reasonLower.includes('not relevant') || reasonLower.includes('irrelevant')) {
      return `Based on initial analysis, this position may not align well with your profile. The role requirements appear to differ from your experience and preferences.`;
    }

    if (reasonLower.includes('location') || reasonLower.includes('remote')) {
      return `This position at ${listing.company} may not match your location or remote work preferences. Review the details to confirm.`;
    }

    if (reasonLower.includes('experience') || reasonLower.includes('senior') || reasonLower.includes('junior')) {
      return `The experience level for this ${listing.title} role may not match your profile. Consider reviewing the requirements.`;
    }

    if (reasonLower.includes('skill') || reasonLower.includes('technology')) {
      return `This position may require different skills than those in your profile. Review the job requirements for more details.`;
    }

    // Default user-friendly message
    if (confidence < 0.3) {
      return `This position appears to have limited alignment with your profile preferences. Review the full description to determine if it's worth pursuing.`;
    }

    return `${listing.title} at ${listing.company}. Initial analysis suggests this may not be an ideal match, but review the details to confirm.`;
  }

  /**
   * Format nano concern reason to be user-friendly
   * Removes technical jargon and provides actionable feedback
   */
  private formatNanoConcern(quickReason: string): string {
    const reasonLower = quickReason.toLowerCase();

    if (reasonLower.includes('wrong field') || reasonLower.includes('different field')) {
      return 'Position may be in a different professional field';
    }

    if (reasonLower.includes('not relevant') || reasonLower.includes('irrelevant')) {
      return 'Limited alignment with your target role and preferences';
    }

    if (reasonLower.includes('parse error') || reasonLower.includes('default')) {
      return 'Unable to fully analyze - manual review recommended';
    }

    // Clean up technical prefixes and return
    const cleaned = quickReason
      .replace(/^(filtered|parsed|not)\s*(by|as|:)?\s*/i, '')
      .replace(/\s+/g, ' ')
      .trim();

    // Capitalize first letter
    return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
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
