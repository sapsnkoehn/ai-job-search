/**
 * Scraper Orchestrator
 * Coordinates multiple scrapers to run in parallel and aggregates results
 */

import type { JobSource } from '../db/schema/listings';
import { ScraperFactory, type ScraperFactoryConfig } from './factory';
import type {
  AggregatedResult,
  IScraper,
  JobListing,
  ScraperResult,
  ScraperType,
  SearchParams,
} from './types';

/**
 * Options for the orchestrator
 */
export interface OrchestratorOptions {
  /** Maximum concurrent scrapers */
  maxConcurrent?: number;
  /** Stop all scrapers if one fails */
  stopOnError?: boolean;
  /** Timeout for the entire search operation (ms) */
  timeout?: number;
  /** Which sources to search (default: all available) */
  sources?: ScraperType[];
}

/**
 * Default orchestrator options
 */
const defaultOptions: Required<OrchestratorOptions> = {
  maxConcurrent: 3,
  stopOnError: false,
  timeout: 120000, // 2 minutes
  sources: ['adzuna', 'arbeitsagentur', 'careerjet', 'stepstone'],
};

/**
 * Orchestrates multiple job scrapers
 */
export class ScraperOrchestrator {
  private factory: ScraperFactory;
  private options: Required<OrchestratorOptions>;

  constructor(factoryConfig: ScraperFactoryConfig = {}, options: OrchestratorOptions = {}) {
    this.factory = new ScraperFactory(factoryConfig);
    this.options = { ...defaultOptions, ...options };
  }

  /**
   * Search across all configured sources in parallel
   */
  async searchAll(params: SearchParams): Promise<AggregatedResult> {
    const startTime = Date.now();

    // Get available scrapers
    const scrapers = this.getScrapersForSearch();

    if (scrapers.length === 0) {
      return this.emptyAggregatedResult(startTime);
    }

    // Run scrapers with concurrency limit
    const results = await this.runScrapersWithConcurrency(scrapers, params);

    // Aggregate results
    return this.aggregateResults(results, startTime);
  }

  /**
   * Search using specific sources
   * Filters out invalid/unavailable sources gracefully
   */
  async searchSources(params: SearchParams, sources: ScraperType[]): Promise<AggregatedResult> {
    const startTime = Date.now();

    // Filter to valid, available scrapers (handles invalid types gracefully)
    const scrapers = sources
      .map((source) => this.factory.get(source))
      .filter((scraper): scraper is IScraper => scraper !== null && scraper.isAvailable);

    if (scrapers.length === 0) {
      console.warn('[Orchestrator] No available scrapers for requested sources:', sources);
      return this.emptyAggregatedResult(startTime);
    }

    const results = await this.runScrapersWithConcurrency(scrapers, params);
    return this.aggregateResults(results, startTime);
  }

  /**
   * Get scrapers to use for search
   * Handles invalid types gracefully by filtering them out
   */
  private getScrapersForSearch(): IScraper[] {
    return this.options.sources
      .map((source) => this.factory.get(source))
      .filter((scraper): scraper is IScraper => scraper !== null && scraper.isAvailable);
  }

  /**
   * Run scrapers with concurrency control
   */
  private async runScrapersWithConcurrency(
    scrapers: IScraper[],
    params: SearchParams
  ): Promise<ScraperResult[]> {
    const results: ScraperResult[] = [];
    const pending: Promise<ScraperResult>[] = [];
    let index = 0;
    let timedOut = false;

    // Create timeout with proper cleanup
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutId = setTimeout(() => {
        timedOut = true;
        reject(new Error('Search timeout'));
      }, this.options.timeout);
    });

    const runNext = async (): Promise<void> => {
      if (index >= scrapers.length || timedOut) return;

      const scraper = scrapers[index++];
      const searchPromise = this.runScraperSafely(scraper, params);

      pending.push(searchPromise);

      try {
        const result = await Promise.race([searchPromise, timeoutPromise]);
        results.push(result);

        // Check for stop condition
        if (this.options.stopOnError && result.errors.length > 0) {
          const hasFatalError = result.errors.some((e) => !e.recoverable);
          if (hasFatalError) {
            throw new Error(`Fatal error in ${scraper.name}`);
          }
        }
      } catch (error) {
        // Add error result
        results.push({
          jobs: [],
          totalFound: 0,
          pagesScraped: 0,
          errors: [
            {
              code: 'ORCHESTRATOR_ERROR',
              message: error instanceof Error ? error.message : 'Unknown error',
              recoverable: false,
              timestamp: new Date(),
            },
          ],
          duration: 0,
          source: scraper.source,
        });
      }

      // Run next scraper if under concurrency limit and not timed out
      const activeCount = pending.filter((p) => p).length - results.length;
      if (!timedOut && activeCount < this.options.maxConcurrent && index < scrapers.length) {
        await runNext();
      }
    };

    // Start initial batch up to concurrency limit
    const initialBatch = Math.min(this.options.maxConcurrent, scrapers.length);
    const startPromises: Promise<void>[] = [];

    for (let i = 0; i < initialBatch; i++) {
      startPromises.push(runNext());
    }

    // Wait for all to complete
    try {
      await Promise.all(pending);
    } catch {
      // Errors are already captured in results
    } finally {
      // Clean up timeout to prevent memory leak
      if (timeoutId) {
        clearTimeout(timeoutId);
      }
    }

    return results;
  }

  /**
   * Run a single scraper with error handling
   */
  private async runScraperSafely(scraper: IScraper, params: SearchParams): Promise<ScraperResult> {
    try {
      console.log(`[Orchestrator] Starting ${scraper.name} search...`);
      const result = await scraper.search(params);
      console.log(
        `[Orchestrator] ${scraper.name} found ${result.jobs.length} jobs (${result.totalFound} total)`
      );
      return result;
    } catch (error) {
      console.error(`[Orchestrator] ${scraper.name} failed:`, error);
      return {
        jobs: [],
        totalFound: 0,
        pagesScraped: 0,
        errors: [
          {
            code: 'SCRAPER_CRASH',
            message: error instanceof Error ? error.message : 'Scraper crashed',
            recoverable: false,
            timestamp: new Date(),
          },
        ],
        duration: 0,
        source: scraper.source,
      };
    }
  }

  /**
   * Aggregate results from multiple scrapers
   */
  private aggregateResults(results: ScraperResult[], startTime: number): AggregatedResult {
    // Combine all jobs
    const allJobs: JobListing[] = [];
    const bySource: Record<JobSource, ScraperResult> = {} as Record<JobSource, ScraperResult>;
    let totalFound = 0;

    for (const result of results) {
      allJobs.push(...result.jobs);
      bySource[result.source] = result;
      totalFound += result.totalFound;
    }

    // Deduplicate jobs
    const { deduplicated, duplicatesRemoved } = this.deduplicateJobs(allJobs);

    return {
      jobs: deduplicated,
      totalFound,
      bySource,
      duration: Date.now() - startTime,
      duplicatesRemoved,
    };
  }

  /**
   * Remove duplicate jobs based on title + company
   */
  private deduplicateJobs(jobs: JobListing[]): {
    deduplicated: JobListing[];
    duplicatesRemoved: number;
  } {
    const seen = new Map<string, JobListing>();

    for (const job of jobs) {
      const key = this.generateDedupeKey(job);

      // Keep the one with more information
      const existing = seen.get(key);
      if (!existing) {
        seen.set(key, job);
      } else {
        // Prefer jobs with more complete data
        const existingScore = this.calculateCompletenessScore(existing);
        const newScore = this.calculateCompletenessScore(job);

        if (newScore > existingScore) {
          seen.set(key, job);
        }
      }
    }

    const deduplicated = Array.from(seen.values());

    return {
      deduplicated,
      duplicatesRemoved: jobs.length - deduplicated.length,
    };
  }

  /**
   * Generate a key for deduplication
   * Normalizes title and company to catch duplicates
   */
  private generateDedupeKey(job: JobListing): string {
    // Normalize title: lowercase, remove special chars, trim
    const normalizedTitle = job.title
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    // Normalize company: lowercase, remove common suffixes
    const normalizedCompany = job.company
      .toLowerCase()
      .replace(/\s*(gmbh|ag|inc|ltd|llc|corp|co\.|&\s*co\.?)\s*/gi, '')
      .replace(/[^a-z0-9\s]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    return `${normalizedTitle}|${normalizedCompany}`;
  }

  /**
   * Calculate how complete a job listing is
   * Used to prefer more complete listings when deduplicating
   */
  private calculateCompletenessScore(job: JobListing): number {
    let score = 0;

    if (job.title) score += 1;
    if (job.company) score += 1;
    if (job.location) score += 1;
    if (job.snippet && job.snippet.length > 50) score += 1;
    if (job.fullText) score += 2;
    if (job.salary) score += 2;
    if (job.link) score += 1;
    if (job.datePosted) score += 1;

    return score;
  }

  /**
   * Create an empty aggregated result
   */
  private emptyAggregatedResult(startTime: number): AggregatedResult {
    return {
      jobs: [],
      totalFound: 0,
      bySource: {} as Record<JobSource, ScraperResult>,
      duration: Date.now() - startTime,
      duplicatesRemoved: 0,
    };
  }

  /**
   * Get information about available scrapers
   */
  getAvailability(): Record<ScraperType, boolean> {
    return this.factory.getAvailability();
  }
}

/**
 * Create a scraper orchestrator with configuration
 */
export function createOrchestrator(
  factoryConfig?: ScraperFactoryConfig,
  options?: OrchestratorOptions
): ScraperOrchestrator {
  return new ScraperOrchestrator(factoryConfig, options);
}
