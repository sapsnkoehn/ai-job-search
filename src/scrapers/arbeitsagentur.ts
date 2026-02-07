/**
 * Arbeitsagentur Job Scraper
 * Uses the Bundesagentur für Arbeit (German Employment Agency) REST API
 * API Documentation: https://jobsuche.api.bund.dev/
 *
 * Important: The job details endpoint requires base64-encoded reference numbers.
 * See: https://github.com/wunderfrucht/jobsuche for implementation details.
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
 * Job details API response (different field names than search API!)
 * Endpoint: /pc/v4/jobdetails/{base64EncodedRefnr}
 */
interface ArbeitsagenturJobDetails {
  referenznummer: string;
  stellenangebotsTitel: string;
  stellenangebotsBeschreibung: string;
  stellenangebotsart?: string;
  firma: string;
  arbeitgeberKundennummerHash?: string;
  hauptberuf?: string;
  arbeitszeitVollzeit?: boolean;
  verguetungsangabe?: string;
  vertragsdauer?: string;
  eintrittszeitraum?: { von?: string; bis?: string };
  veroeffentlichungszeitraum?: { von?: string; bis?: string };
  datumErsteVeroeffentlichung?: string;
  aenderungsdatum?: string;
  istBetreut?: boolean;
  istBehinderungGefordert?: boolean;
  istGeringfuegigeBeschaeftigung?: boolean;
  istArbeitnehmerUeberlassung?: boolean;
  istPrivateArbeitsvermittlung?: boolean;
  quereinstiegGeeignet?: boolean;
  allianzpartnerName?: string;
  allianzpartnerUrl?: string;
  stellenlokationen?: Array<{
    adresse?: {
      ort?: string;
      region?: string;
      land?: string;
      plz?: string;
    };
    breite?: number;
    laenge?: number;
  }>;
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
 * Base URL for job details endpoint (different from search endpoint)
 */
const JOB_DETAILS_BASE_URL =
  'https://rest.arbeitsagentur.de/jobboerse/jobsuche-service/pc/v4/jobdetails';

/**
 * User-Agent required by some Arbeitsagentur endpoints
 */
const IOS_USER_AGENT =
  'Jobsuche/2.9.2 (de.arbeitsagentur.jobboerse; build:1077; iOS 15.1.0) Alamofire/5.4.4';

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
            'User-Agent': IOS_USER_AGENT,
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

          // Map jobs to our format and fetch full descriptions
          if (data.stellenangebote) {
            console.log(
              `[${this.name}] Page ${page}: found ${data.stellenangebote.length} jobs, fetching details...`
            );

            for (const job of data.stellenangebote) {
              // Fetch full job details including description
              const details = await this.fetchJobDetailsFromApi(job.refnr);

              // Merge details into job object
              if (details) {
                job.stellenbeschreibung = details.stellenangebotsBeschreibung;
                // Update additional fields from details if available
                if (details.vertragsdauer) {
                  job.befristung = details.vertragsdauer;
                }
                if (details.verguetungsangabe && details.verguetungsangabe !== 'KEINE_ANGABEN') {
                  job.verguetung = details.verguetungsangabe;
                }
              }

              const mappedJob = this.mapJob(job);
              jobs.push(mappedJob);

              // Rate limit between detail requests (1.5 seconds)
              await this.delayBetweenPages(1500);
            }

            console.log(
              `[${this.name}] Page ${page}: processed ${data.stellenangebote.length} jobs`
            );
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
   * Fetch full job details from the details API
   * The API requires the reference number to be base64 encoded
   */
  private async fetchJobDetailsFromApi(refnr: string): Promise<ArbeitsagenturJobDetails | null> {
    try {
      // Base64 encode the reference number (required by the API)
      const encodedRefnr = Buffer.from(refnr).toString('base64');
      const url = `${JOB_DETAILS_BASE_URL}/${encodedRefnr}`;

      const headers: Record<string, string> = {
        Accept: 'application/json',
        'X-API-Key': this.config.apiKey || 'jobboerse-jobsuche',
        'User-Agent': IOS_USER_AGENT,
      };

      const response = await this.fetchWithRetry(url, { headers });

      if (!response.ok) {
        // Don't log 404s as errors - job may have been removed
        if (response.status !== 404) {
          console.warn(`[${this.name}] Failed to fetch details for ${refnr}: ${response.status}`);
        }
        return null;
      }

      return (await response.json()) as ArbeitsagenturJobDetails;
    } catch (error) {
      console.warn(
        `[${this.name}] Error fetching details for ${refnr}:`,
        error instanceof Error ? error.message : 'Unknown error'
      );
      return null;
    }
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
   * Get details for a specific job by ID (refnr)
   * Public method for fetching a single job's full details
   */
  async getJobDetails(jobId: string): Promise<JobListing | null> {
    try {
      const details = await this.fetchJobDetailsFromApi(jobId);

      if (!details) {
        return null;
      }

      // Build location from details
      const locationParts: string[] = [];
      const firstLocation = details.stellenlokationen?.[0]?.adresse;
      if (firstLocation?.ort) locationParts.push(firstLocation.ort);
      if (firstLocation?.region && firstLocation.region !== firstLocation.ort) {
        locationParts.push(firstLocation.region);
      }
      const location = locationParts.join(', ');

      // Map details to JobListing format
      return this.normalizeJob({
        externalId: details.referenznummer,
        title: details.stellenangebotsTitel,
        company: details.firma || 'Nicht angegeben',
        location,
        datePosted: details.datumErsteVeroeffentlichung || new Date().toISOString(),
        link: `https://www.arbeitsagentur.de/jobsuche/suche?id=${details.referenznummer}`,
        snippet: this.truncateText(details.stellenangebotsBeschreibung || '', 500),
        fullText: details.stellenangebotsBeschreibung,
        salary: this.parseSalary(
          details.verguetungsangabe !== 'KEINE_ANGABEN' ? details.verguetungsangabe : undefined
        ),
        isRemote: false, // Not available in details response
        metadata: {
          refnr: details.referenznummer,
          beruf: details.hauptberuf,
          befristung: details.vertragsdauer,
          arbeitszeitVollzeit: details.arbeitszeitVollzeit,
          istBetreut: details.istBetreut,
          allianzpartner: details.allianzpartnerName,
        },
      });
    } catch {
      return null;
    }
  }

  /**
   * Fetch a single job by its URL
   * For Arbeitsagentur, we extract the refnr (reference number) from the URL
   */
  async fetchSingleJob(url: string, externalId?: string): Promise<JobListing | null> {
    // Try to extract refnr from URL or use provided externalId
    let refnr = externalId;

    if (!refnr && url) {
      // Arbeitsagentur URLs use ?id=<refnr> format
      // Example: https://www.arbeitsagentur.de/jobsuche/suche?id=10000-1234567890-S
      const idMatch = url.match(/[?&]id=([^&]+)/i);
      if (idMatch) {
        refnr = decodeURIComponent(idMatch[1]);
      }
    }

    if (refnr) {
      console.log(`[${this.name}] Fetching single job by refnr: ${refnr}`);
      return this.getJobDetails(refnr);
    }

    console.warn(`[${this.name}] Could not extract refnr from URL: ${url}`);
    return null;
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
