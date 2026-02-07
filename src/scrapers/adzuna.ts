/**
 * Adzuna Job Scraper
 * Uses the Adzuna REST API to search for jobs
 * API Documentation: https://developer.adzuna.com/
 */

import type { JobSource } from '../db/schema/listings';
import { BaseScraper } from './base';
import type { JobListing, SalaryInfo, ScraperConfig, ScraperResult, SearchParams } from './types';

/**
 * Adzuna API response types
 */
interface AdzunaJob {
  id: string;
  title: string;
  company: { display_name: string };
  location: { display_name: string; area: string[] };
  description: string;
  redirect_url: string;
  created: string;
  salary_min?: number;
  salary_max?: number;
  salary_is_predicted?: string;
  contract_type?: string;
  contract_time?: string;
  category?: { label: string; tag: string };
  latitude?: number;
  longitude?: number;
}

interface AdzunaResponse {
  results: AdzunaJob[];
  count: number;
  mean: number;
  __CLASS__: string;
}

/**
 * Default configuration for Adzuna scraper
 */
export const defaultAdzunaConfig: Partial<ScraperConfig> = {
  name: 'adzuna',
  maxPages: 2, // Default to 2 pages for rate limiting
  rateLimit: 1, // 1 request per second
  retryAttempts: 3,
  timeout: 30000,
  baseUrl: 'https://api.adzuna.com/v1/api/jobs',
};

/**
 * Adzuna Job Scraper
 * Searches for jobs using the Adzuna API
 */
export class AdzunaScraper extends BaseScraper {
  readonly name = 'Adzuna';
  readonly source: JobSource = 'adzuna';
  private country: string;

  constructor(config: Partial<ScraperConfig> = {}, country = 'de') {
    super({
      ...defaultAdzunaConfig,
      ...config,
    } as ScraperConfig);
    this.country = country;
  }

  /**
   * Check if API credentials are available
   */
  override get isAvailable(): boolean {
    return !!(this.config.apiKey && this.config.apiSecret);
  }

  /**
   * Search for jobs using Adzuna API
   */
  async search(params: SearchParams): Promise<ScraperResult> {
    const startTime = Date.now();

    if (!this.isAvailable) {
      return this.emptyResult(
        this.createError('CONFIG_ERROR', 'Adzuna API credentials not configured', undefined, false),
        Date.now() - startTime
      );
    }

    const jobs: JobListing[] = [];
    const errors: ScraperResult['errors'] = [];
    let totalFound = 0;
    let pagesScraped = 0;

    const resultsPerPage = params.resultsPerPage || 50;
    const maxPages = Math.min(this.getEffectiveMaxPages(params.maxPages), 10); // Adzuna max is 10 pages

    console.log(`[${this.name}] Starting search with maxPages=${maxPages}`);

    try {
      for (let page = 1; page <= maxPages; page++) {
        console.log(`[${this.name}] Fetching page ${page} of ${maxPages}`);
        try {
          const url = this.buildSearchUrl(params, page, resultsPerPage);
          const response = await this.fetchWithRetry(url);

          if (!response.ok) {
            const errorText = await response.text();
            errors.push(
              this.createError(
                `HTTP_${response.status}`,
                `Adzuna API error: ${response.status} - ${errorText}`,
                page
              )
            );
            continue;
          }

          const data = (await response.json()) as AdzunaResponse;

          if (page === 1) {
            totalFound = data.count;
            console.log(`[${this.name}] Total jobs found: ${totalFound}`);
          }

          // Map Adzuna jobs to our format
          const pageJobs = data.results.map((job) => this.mapJob(job));
          jobs.push(...pageJobs);
          pagesScraped++;
          console.log(`[${this.name}] Page ${page}: found ${pageJobs.length} jobs`);

          // If we got fewer results than expected, we've reached the end
          if (data.results.length < resultsPerPage) {
            console.log(`[${this.name}] Reached end of results`);
            break;
          }

          // Delay before next page (except last)
          if (page < maxPages) {
            await this.delayBetweenPages(1500);
          }
        } catch (error) {
          errors.push(
            this.createError(
              'FETCH_ERROR',
              error instanceof Error ? error.message : 'Unknown fetch error',
              page
            )
          );
          // Continue to next page on error
        }
      }
    } catch (error) {
      errors.push(
        this.createError(
          'SEARCH_ERROR',
          error instanceof Error ? error.message : 'Unknown search error',
          undefined,
          false
        )
      );
    }

    console.log(`[${this.name}] Search complete: ${jobs.length} jobs from ${pagesScraped} pages`);

    return {
      jobs,
      totalFound,
      pagesScraped,
      errors,
      duration: Date.now() - startTime,
      source: this.source,
    };
  }

  /**
   * Build the search URL with parameters
   */
  private buildSearchUrl(params: SearchParams, page: number, resultsPerPage: number): string {
    const baseUrl = `${this.config.baseUrl}/${this.country}/search/${page}`;
    const urlParams = new URLSearchParams();

    // Required credentials
    // Note: Adzuna API uses app_id (stored in apiSecret) and app_key (stored in apiKey)
    // This mapping follows the ScraperConfig convention where:
    // - apiKey = the main API key (Adzuna's app_key)
    // - apiSecret = secondary credential/app ID (Adzuna's app_id)
    urlParams.set('app_id', this.config.apiSecret || '');
    urlParams.set('app_key', this.config.apiKey || '');

    // Search parameters
    urlParams.set('results_per_page', resultsPerPage.toString());

    if (params.keywords) {
      urlParams.set('what', params.keywords);
    }

    if (params.location) {
      urlParams.set('where', params.location);
    }

    if (params.radius) {
      urlParams.set('distance', params.radius.toString());
    }

    if (params.maxAge) {
      urlParams.set('max_days_old', params.maxAge.toString());
    }

    // Sort by date
    urlParams.set('sort_by', 'date');

    // Full time jobs if not specified otherwise
    urlParams.set('full_time', '1');

    return `${baseUrl}?${urlParams.toString()}`;
  }

  /**
   * Map Adzuna job to our JobListing format
   */
  private mapJob(job: AdzunaJob): JobListing {
    // Build salary info from Adzuna data
    let salary: SalaryInfo | undefined;
    if (job.salary_min || job.salary_max) {
      salary = {
        min: job.salary_min,
        max: job.salary_max,
        currency: this.country === 'gb' ? 'GBP' : this.country === 'us' ? 'USD' : 'EUR',
        period: 'yearly',
      };
    }

    // Build location string
    const location = job.location.display_name || job.location.area?.join(', ') || '';

    return this.normalizeJob({
      externalId: job.id,
      title: job.title,
      company: job.company?.display_name || 'Unknown Company',
      location,
      datePosted: job.created,
      link: job.redirect_url,
      snippet: job.description,
      fullText: job.description, // Adzuna API returns full descriptions in search results
      salary,
      isRemote: this.detectRemote(job.title, location),
      metadata: {
        category: job.category?.label,
        categoryTag: job.category?.tag,
        contractType: job.contract_type,
        contractTime: job.contract_time,
        salaryIsPredicted: job.salary_is_predicted === '1',
        latitude: job.latitude,
        longitude: job.longitude,
      },
    });
  }

  /**
   * Get details for a specific job by ID
   */
  async getJobDetails(jobId: string): Promise<JobListing | null> {
    if (!this.isAvailable) {
      return null;
    }

    try {
      // Search for the specific job ID
      const url = `${this.config.baseUrl}/${this.country}/search/1?app_id=${this.config.apiSecret}&app_key=${this.config.apiKey}&what_or=${jobId}&results_per_page=1`;
      const response = await this.fetchWithRetry(url);

      if (!response.ok) {
        return null;
      }

      const data = (await response.json()) as AdzunaResponse;

      if (data.results.length === 0) {
        return null;
      }

      return this.mapJob(data.results[0]);
    } catch {
      return null;
    }
  }

  /**
   * Fetch a single job by its URL
   * For Adzuna, we extract the job ID from the URL and use getJobDetails
   */
  async fetchSingleJob(url: string, externalId?: string): Promise<JobListing | null> {
    if (!this.isAvailable) {
      console.warn(`[${this.name}] Scraper not available for fetchSingleJob`);
      return null;
    }

    // Try to extract job ID from URL or use provided externalId
    let jobId = externalId;

    if (!jobId && url) {
      // Adzuna URLs typically contain the job ID in the path
      // Example: https://www.adzuna.de/details/12345678
      const idMatch = url.match(/\/details\/(\d+)/i) || url.match(/\/(\d{6,})/);
      if (idMatch) {
        jobId = idMatch[1];
      }
    }

    if (jobId) {
      console.log(`[${this.name}] Fetching single job by ID: ${jobId}`);
      return this.getJobDetails(jobId);
    }

    console.warn(`[${this.name}] Could not extract job ID from URL: ${url}`);
    return null;
  }
}

/**
 * Create an Adzuna scraper with environment config
 */
export function createAdzunaScraper(
  apiKey?: string,
  apiSecret?: string,
  country = 'de'
): AdzunaScraper {
  return new AdzunaScraper(
    {
      apiKey,
      apiSecret,
    },
    country
  );
}
