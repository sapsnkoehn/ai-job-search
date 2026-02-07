/**
 * Arbeitsagentur Job Scraper
 * Uses the Bundesagentur für Arbeit (German Employment Agency) REST API
 * API Documentation: https://jobsuche.api.bund.dev/
 */

import type { JobSource } from '../db/schema/listings';
import { BaseScraper } from './base';
import type { JobListing, ScraperConfig, ScraperResult, SearchParams } from './types';

/**
 * Arbeitsagentur API response types (German field names)
 * API returns these fields in the search results (stellenangebote array)
 */
interface ArbeitsagenturJob {
  titel: string;
  arbeitgeber: string;
  arbeitsort: {
    ort: string;
    plz?: string;
    region: string;
    land: string;
  };
  aktuelleVeroeffentlichungsdatum: string;
  eintrittsdatum?: string;
  beruf: string;
  refnr: string; // Reference number - the primary job ID used in URLs
  externeUrl?: string;
  stellenbeschreibung?: string; // Note: Not returned in search, only in detail API
  arbeitszeitmodelle?: string[];
  befristung?: string;
  verguetung?: string;
  branche?: string;
  modifikationsTimestamp?: string;
}

interface ArbeitsagenturResponse {
  stellenangebote: ArbeitsagenturJob[];
  maxErgebnisse: number;
  page: number;
  size: number;
}

/**
 * Default configuration for Arbeitsagentur scraper
 */
export const defaultArbeitsagenturConfig: Partial<ScraperConfig> = {
  name: 'arbeitsagentur',
  maxPages: 2, // Default to 2 pages for rate limiting
  rateLimit: 0.5, // Be conservative with government API
  retryAttempts: 3,
  timeout: 30000,
  baseUrl: 'https://rest.arbeitsagentur.de/jobboerse/jobsuche-service/pc/v4/jobs',
};

/**
 * Arbeitsagentur Job Scraper
 * Searches for jobs using the German Employment Agency API
 */
export class ArbeitsagenturScraper extends BaseScraper {
  readonly name = 'Arbeitsagentur';
  readonly source: JobSource = 'arbeitsagentur';

  constructor(config: Partial<ScraperConfig> = {}) {
    super({
      ...defaultArbeitsagenturConfig,
      ...config,
    } as ScraperConfig);
  }

  /**
   * Check if API key is available
   * Note: Arbeitsagentur API may be accessible without a key for limited use
   */
  override get isAvailable(): boolean {
    return !!this.config.baseUrl;
  }

  /**
   * Search for jobs using Arbeitsagentur API
   */
  async search(params: SearchParams): Promise<ScraperResult> {
    const startTime = Date.now();

    const jobs: JobListing[] = [];
    const errors: ScraperResult['errors'] = [];
    let totalFound = 0;
    let pagesScraped = 0;

    const resultsPerPage = params.resultsPerPage || 50;
    const maxPages = this.getEffectiveMaxPages(params.maxPages);

    console.log(`[${this.name}] Starting search with maxPages=${maxPages}`);

    try {
      // Arbeitsagentur API requires page to start at 1 (not 0)
      for (let page = 1; page <= maxPages; page++) {
        console.log(`[${this.name}] Fetching page ${page} of ${maxPages}`);
        try {
          const url = this.buildSearchUrl(params, page, resultsPerPage);
          const headers: Record<string, string> = {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            // The Arbeitsagentur API requires this specific client ID
            // See: https://jobsuche.api.bund.dev/
            'X-API-Key': this.config.apiKey || 'jobboerse-jobsuche',
          };

          const response = await this.fetchWithRetry(url, { headers });

          if (!response.ok) {
            const errorText = await response.text();
            errors.push(
              this.createError(
                `HTTP_${response.status}`,
                `Arbeitsagentur API error: ${response.status} - ${errorText}`,
                page
              )
            );

            // If we get auth error and no jobs yet, stop
            if (response.status === 401 || response.status === 403) {
              break;
            }
            continue;
          }

          const data = (await response.json()) as ArbeitsagenturResponse;

          if (page === 1) {
            totalFound = data.maxErgebnisse;
            console.log(`[${this.name}] Total jobs found: ${totalFound}`);
          }

          // Map jobs to our format
          if (data.stellenangebote) {
            const pageJobs = data.stellenangebote.map((job) => this.mapJob(job));
            jobs.push(...pageJobs);
            console.log(`[${this.name}] Page ${page}: found ${pageJobs.length} jobs`);
          }
          pagesScraped++;

          // Check if we've gotten all results
          if (!data.stellenangebote || data.stellenangebote.length < resultsPerPage) {
            console.log(`[${this.name}] Reached end of results`);
            break;
          }

          // Delay before next page (except last)
          if (page < maxPages) {
            await this.delayBetweenPages(2000); // 2 seconds for government API
          }
        } catch (error) {
          errors.push(
            this.createError(
              'FETCH_ERROR',
              error instanceof Error ? error.message : 'Unknown fetch error',
              page
            )
          );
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
    const urlParams = new URLSearchParams();

    // Search term (was)
    if (params.keywords) {
      urlParams.set('was', params.keywords);
    }

    // Location (wo)
    if (params.location) {
      urlParams.set('wo', params.location);
    }

    // Search radius in km (umkreis)
    if (params.radius) {
      urlParams.set('umkreis', params.radius.toString());
    }

    // Pagination
    urlParams.set('page', page.toString());
    urlParams.set('size', resultsPerPage.toString());

    // Sort by date (aktualitaet)
    urlParams.set('pav', 'false'); // Exclude private employment agencies
    urlParams.set('angebotsart', '1'); // Job offers only

    return `${this.config.baseUrl}?${urlParams.toString()}`;
  }

  /**
   * Map Arbeitsagentur job to our JobListing format
   */
  private mapJob(job: ArbeitsagenturJob): JobListing {
    // Build location string from German fields
    const locationParts: string[] = [];
    if (job.arbeitsort?.ort) locationParts.push(job.arbeitsort.ort);
    if (job.arbeitsort?.region && job.arbeitsort.region !== job.arbeitsort?.ort) {
      locationParts.push(job.arbeitsort.region);
    }
    const location = locationParts.join(', ');

    // Parse salary from verguetung field if available
    const salary = this.parseSalary(job.verguetung);

    // Build snippet from available fields
    // Note: stellenbeschreibung is typically not returned in search results, only in detail API
    // So we construct a meaningful snippet from what we have
    let snippet = job.stellenbeschreibung;
    if (!snippet) {
      // Create a descriptive snippet from available fields
      const snippetParts: string[] = [];
      if (job.beruf) snippetParts.push(`Position: ${job.beruf}`);
      if (job.arbeitgeber) snippetParts.push(`bei ${job.arbeitgeber}`);
      if (location) snippetParts.push(`in ${location}`);
      if (job.befristung) {
        const befristungMap: Record<string, string> = {
          '1': 'Unbefristet',
          '2': 'Befristet',
          '3': 'Keine Angabe',
        };
        const befristungText = befristungMap[job.befristung] || job.befristung;
        snippetParts.push(`(${befristungText})`);
      }
      if (job.eintrittsdatum) snippetParts.push(`Eintrittsdatum: ${job.eintrittsdatum}`);
      snippet = snippetParts.join(' ') || job.titel;
    }

    // Build the direct link using refnr (reference number) - this is the correct ID field
    // The Arbeitsagentur URL format uses the refnr parameter: ?id=<refnr>
    const link = job.externeUrl || `https://www.arbeitsagentur.de/jobsuche/suche?id=${job.refnr}`;

    return this.normalizeJob({
      externalId: job.refnr,
      title: job.titel,
      company: job.arbeitgeber || 'Nicht angegeben',
      location,
      datePosted: job.aktuelleVeroeffentlichungsdatum || new Date().toISOString(),
      link,
      snippet: this.truncateText(snippet, 500),
      fullText: job.stellenbeschreibung,
      salary,
      isRemote: this.detectRemoteFromWorkModels(job.arbeitszeitmodelle),
      metadata: {
        refnr: job.refnr,
        beruf: job.beruf,
        befristung: job.befristung,
        branche: job.branche,
        arbeitszeitmodelle: job.arbeitszeitmodelle,
        eintrittsdatum: job.eintrittsdatum,
        plz: job.arbeitsort?.plz,
      },
    });
  }

  /**
   * Detect remote work from German work model strings
   */
  private detectRemoteFromWorkModels(models?: string[]): boolean {
    if (!models || models.length === 0) return false;

    const remoteTerms = ['homeoffice', 'remote', 'telearbeit', 'mobiles arbeiten', 'fernarbeit'];
    return models.some((model) => remoteTerms.some((term) => model.toLowerCase().includes(term)));
  }

  /**
   * Get details for a specific job by ID
   */
  async getJobDetails(jobId: string): Promise<JobListing | null> {
    try {
      const url = `${this.config.baseUrl}/${jobId}`;
      const headers: Record<string, string> = {
        Accept: 'application/json',
        'X-API-Key': this.config.apiKey || 'jobboerse-jobsuche',
      };

      const response = await this.fetchWithRetry(url, { headers });

      if (!response.ok) {
        return null;
      }

      const job = (await response.json()) as ArbeitsagenturJob;
      return this.mapJob(job);
    } catch {
      return null;
    }
  }
}

/**
 * Create an Arbeitsagentur scraper with optional API key
 */
export function createArbeitsagenturScraper(apiKey?: string): ArbeitsagenturScraper {
  return new ArbeitsagenturScraper({
    apiKey,
  });
}
