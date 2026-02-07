/**
 * Careerjet Job Scraper
 * HTML scraping based scraper for Careerjet job search
 * Uses cheerio for parsing HTML
 */

import * as cheerio from 'cheerio';
import type { AnyNode } from 'domhandler';
import type { JobSource } from '../db/schema/listings';
import { BaseScraper } from './base';
import type { JobListing, ScraperConfig, ScraperResult, SearchParams } from './types';

/**
 * Default configuration for Careerjet scraper
 */
export const defaultCareerjetConfig: Partial<ScraperConfig> = {
  name: 'careerjet',
  maxPages: 2, // Default to 2 pages for rate limiting
  rateLimit: 0.33, // 1 request per 3 seconds - be respectful
  retryAttempts: 3,
  timeout: 30000,
  baseUrl: 'https://www.careerjet.de/stellenangebote', // German Careerjet (updated URL path)
};

/**
 * Careerjet Job Scraper
 * Scrapes job listings from Careerjet search results
 */
export class CareerjetScraper extends BaseScraper {
  readonly name = 'Careerjet';
  readonly source: JobSource = 'careerjet';

  constructor(config: Partial<ScraperConfig> = {}) {
    super({
      ...defaultCareerjetConfig,
      ...config,
    } as ScraperConfig);
  }

  /**
   * Careerjet is always available (no API key required)
   */
  override get isAvailable(): boolean {
    return true;
  }

  /**
   * Search for jobs by scraping Careerjet
   */
  async search(params: SearchParams): Promise<ScraperResult> {
    const startTime = Date.now();

    const jobs: JobListing[] = [];
    const errors: ScraperResult['errors'] = [];
    let totalFound = 0;
    let pagesScraped = 0;

    const maxPages = this.getEffectiveMaxPages(params.maxPages);

    console.log(`[${this.name}] Starting search with maxPages=${maxPages}`);

    try {
      for (let page = 1; page <= maxPages; page++) {
        console.log(`[${this.name}] Fetching page ${page} of ${maxPages}`);
        try {
          const url = this.buildSearchUrl(params, page);
          const response = await this.fetchWithRetry(url, {
            headers: this.getHeaders(),
          });

          if (!response.ok) {
            errors.push(
              this.createError(
                `HTTP_${response.status}`,
                `Careerjet returned status ${response.status}`,
                page
              )
            );
            continue;
          }

          const html = await response.text();
          const $ = cheerio.load(html);

          // Get total count on first page
          if (page === 1) {
            totalFound = this.extractTotalCount($);
            console.log(`[${this.name}] Total jobs found: ${totalFound}`);
          }

          // Parse job listings from the page
          const pageJobs = this.parseJobCards($);
          jobs.push(...pageJobs);
          pagesScraped++;
          console.log(`[${this.name}] Page ${page}: found ${pageJobs.length} jobs`);

          // If we found no jobs, stop pagination
          if (pageJobs.length === 0) {
            console.log(`[${this.name}] Reached end of results`);
            break;
          }

          // Delay before next page (except last)
          if (page < maxPages) {
            await this.delayBetweenPages(2000); // 2 seconds for HTML scraping
          }
        } catch (error) {
          errors.push(
            this.createError(
              'PARSE_ERROR',
              error instanceof Error ? error.message : 'Failed to parse page',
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

    // Fetch full descriptions for each job from their detail pages
    if (jobs.length > 0) {
      console.log(`[${this.name}] Fetching details for ${jobs.length} jobs...`);
      for (let i = 0; i < jobs.length; i++) {
        const job = jobs[i];
        if (job.link) {
          console.log(`[${this.name}] Fetching details ${i + 1}/${jobs.length}: ${job.title}`);
          try {
            const fullText = await this.fetchJobDetails(job.link);
            if (fullText && fullText.length > (job.snippet?.length || 0)) {
              job.fullText = fullText;
              console.log(`[${this.name}] Got full description (${fullText.length} chars)`);
            }
          } catch (error) {
            console.warn(
              `[${this.name}] Failed to fetch details for job ${i + 1}:`,
              error instanceof Error ? error.message : error
            );
            // Continue with next job - don't fail the whole scrape
          }
        }
      }
      const withFullText = jobs.filter((j) => j.fullText && j.fullText.length > 100);
      console.log(`[${this.name}] Fetched full descriptions for ${withFullText.length}/${jobs.length} jobs`);
    }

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
   * Fetch full job description from a job detail page (public method)
   * @param url The URL to the job detail page
   * @returns The full job description text, or null if not available
   */
  async fetchJobDetailsFromPage(url: string): Promise<string | null> {
    try {
      // Rate limit: 2-3 seconds delay before each detail request
      await this.sleep(2000 + Math.random() * 1000);

      const response = await fetch(url, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'de-DE,de;q=0.9,en;q=0.8',
          'Accept-Encoding': 'gzip, deflate, br',
          Connection: 'keep-alive',
        },
        signal: AbortSignal.timeout(15000), // 15 second timeout
      });

      if (!response.ok) {
        console.warn(`[${this.name}] Detail page returned status ${response.status}`);
        return null;
      }

      const html = await response.text();
      const $ = cheerio.load(html);

      // Try to find the full job description using various selectors
      // Careerjet detail pages typically have description in these elements
      const descriptionSelectors = [
        '.job-description',
        '.job_description',
        '.description',
        '#job-description',
        '#description',
        'article .content',
        '.job-content',
        '.job_content',
        '.job-details',
        '.posting-description',
        '[class*="description"]',
        '[class*="Description"]',
        'main article',
        '.job-body',
        '.jobad-content',
      ];

      let fullDescription = '';

      // Try each selector until we find content
      for (const selector of descriptionSelectors) {
        const element = $(selector).first();
        if (element.length > 0) {
          // Clone and remove unwanted elements
          const $clone = element.clone();
          $clone.find('script, style, nav, header, footer, .apply-button, .share-buttons').remove();

          const text = $clone.text().trim();
          if (text.length > fullDescription.length) {
            fullDescription = text;
          }
        }
      }

      // If no specific selector worked, try to get main content area
      if (fullDescription.length < 200) {
        // Try JSON-LD structured data if available
        const jsonLd = this.extractJsonLdDescription($);
        if (jsonLd && jsonLd.length > fullDescription.length) {
          fullDescription = jsonLd;
        }
      }

      // Clean up the description
      if (fullDescription) {
        fullDescription = this.cleanText(fullDescription);
        // Only return if it's substantial enough
        if (fullDescription.length >= 100) {
          return fullDescription;
        }
      }

      return null;
    } catch (error) {
      // Timeout or network error - log and return null
      if (error instanceof Error && error.name === 'TimeoutError') {
        console.warn(`[${this.name}] Detail page request timed out`);
      }
      return null;
    }
  }

  /**
   * Fetch full job description from a job detail page (private, for internal use)
   * @param url The URL to the job detail page
   * @returns The full job description text, or null if not available
   */
  private async fetchJobDetails(url: string): Promise<string | null> {
    return this.fetchJobDetailsFromPage(url);
  }

  /**
   * Fetch a single job by its URL
   * For HTML scrapers like Careerjet, we fetch the detail page and parse it
   */
  async fetchSingleJob(url: string, externalId?: string): Promise<JobListing | null> {
    if (!url) {
      console.warn(`[${this.name}] No URL provided for fetchSingleJob`);
      return null;
    }

    console.log(`[${this.name}] Fetching single job from URL: ${url}`);

    try {
      // Rate limit
      await this.sleep(2000 + Math.random() * 1000);

      const response = await fetch(url, {
        headers: this.getHeaders(),
        signal: AbortSignal.timeout(15000),
      });

      if (!response.ok) {
        console.warn(`[${this.name}] Detail page returned status ${response.status}`);
        return null;
      }

      const html = await response.text();
      const $ = cheerio.load(html);

      // Try to extract job information from the detail page
      // First, try JSON-LD structured data (most reliable)
      const jsonLdJob = this.extractJsonLdJobData($);
      if (jsonLdJob) {
        return this.normalizeJob({
          ...jsonLdJob,
          externalId: externalId || jsonLdJob.externalId || this.extractIdFromUrl(url) || this.generateId(url),
          link: url,
        });
      }

      // Fallback: Parse from HTML elements
      const title = $('h1').first().text().trim() || 
                   $('[class*="title"]').first().text().trim() ||
                   $('title').text().trim().replace(/ - Careerjet.*$/i, '');

      if (!title) {
        console.warn(`[${this.name}] Could not extract title from page`);
        return null;
      }

      const company = $('.company, .employer, [class*="company"]').first().text().trim() || 'Unknown Company';
      const location = $('.location, [class*="location"]').first().text().trim() || '';
      const fullText = await this.fetchJobDetailsFromPage(url);

      return this.normalizeJob({
        externalId: externalId || this.extractIdFromUrl(url) || this.generateId(url),
        title,
        company,
        location,
        datePosted: new Date().toISOString(),
        link: url,
        snippet: fullText ? this.truncateText(fullText, 500) : '',
        fullText: fullText || undefined,
        isRemote: this.detectRemote(title, location),
      });
    } catch (error) {
      console.error(`[${this.name}] Error fetching single job:`, error);
      return null;
    }
  }

  /**
   * Extract job data from JSON-LD structured data
   */
  private extractJsonLdJobData($: cheerio.CheerioAPI): Partial<JobListing> | null {
    try {
      const scripts = $('script[type="application/ld+json"]');
      for (let i = 0; i < scripts.length; i++) {
        const content = $(scripts[i]).html();
        if (!content) continue;

        const data = JSON.parse(content);

        // Handle direct JobPosting
        if (data['@type'] === 'JobPosting') {
          return this.mapJsonLdToJob(data);
        }

        // Handle array of items
        if (Array.isArray(data)) {
          for (const item of data) {
            if (item['@type'] === 'JobPosting') {
              return this.mapJsonLdToJob(item);
            }
          }
        }

        // Handle @graph format
        if (data['@graph'] && Array.isArray(data['@graph'])) {
          for (const item of data['@graph']) {
            if (item['@type'] === 'JobPosting') {
              return this.mapJsonLdToJob(item);
            }
          }
        }
      }
    } catch {
      // JSON parsing failed, ignore
    }
    return null;
  }

  /**
   * Map JSON-LD JobPosting schema to our JobListing format
   */
  private mapJsonLdToJob(data: Record<string, unknown>): Partial<JobListing> {
    const hiringOrg = data.hiringOrganization as Record<string, unknown> | undefined;
    const jobLocation = data.jobLocation as Record<string, unknown> | Record<string, unknown>[] | undefined;
    
    let location = '';
    if (jobLocation) {
      const loc = Array.isArray(jobLocation) ? jobLocation[0] : jobLocation;
      const address = loc?.address as Record<string, unknown> | undefined;
      if (address) {
        const parts = [address.addressLocality, address.addressRegion, address.addressCountry].filter(Boolean);
        location = parts.join(', ') as string;
      }
    }

    return {
      externalId: data.identifier as string || '',
      title: data.title as string || '',
      company: (hiringOrg?.name as string) || 'Unknown Company',
      location,
      datePosted: data.datePosted as string || new Date().toISOString(),
      snippet: this.cleanText(data.description as string || '').slice(0, 500),
      fullText: this.cleanText(data.description as string || ''),
      isRemote: (data.jobLocationType as string)?.toLowerCase() === 'remote',
    };
  }

  /**
   * Extract job description from JSON-LD structured data on detail page
   */
  private extractJsonLdDescription($: cheerio.CheerioAPI): string | null {
    try {
      const scripts = $('script[type="application/ld+json"]');
      for (let i = 0; i < scripts.length; i++) {
        const content = $(scripts[i]).html();
        if (!content) continue;

        const data = JSON.parse(content);

        // Handle direct JobPosting
        if (data['@type'] === 'JobPosting' && data.description) {
          return this.cleanText(data.description);
        }

        // Handle array of items
        if (Array.isArray(data)) {
          for (const item of data) {
            if (item['@type'] === 'JobPosting' && item.description) {
              return this.cleanText(item.description);
            }
          }
        }

        // Handle @graph format
        if (data['@graph'] && Array.isArray(data['@graph'])) {
          for (const item of data['@graph']) {
            if (item['@type'] === 'JobPosting' && item.description) {
              return this.cleanText(item.description);
            }
          }
        }
      }
    } catch {
      // JSON parsing failed, ignore
    }
    return null;
  }

  /**
   * Build the search URL
   */
  private buildSearchUrl(params: SearchParams, page: number): string {
    const urlParams = new URLSearchParams();

    // Search keywords
    if (params.keywords) {
      urlParams.set('s', params.keywords);
    }

    // Location
    if (params.location) {
      urlParams.set('l', params.location);
    }

    // Radius in km
    if (params.radius) {
      urlParams.set('radius', params.radius.toString());
    }

    // Page number
    if (page > 1) {
      urlParams.set('p', page.toString());
    }

    // Sort by date
    urlParams.set('sort', 'date');

    return `${this.config.baseUrl}?${urlParams.toString()}`;
  }

  /**
   * Get request headers to appear as a browser
   */
  private getHeaders(): Record<string, string> {
    return {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      Accept:
        'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
      'Accept-Language': 'de-DE,de;q=0.9,en;q=0.8',
      'Accept-Encoding': 'gzip, deflate, br',
      Connection: 'keep-alive',
      'Upgrade-Insecure-Requests': '1',
    };
  }

  /**
   * Extract total job count from page
   */
  private extractTotalCount($: cheerio.CheerioAPI): number {
    try {
      // Look for count in different possible selectors
      const countText =
        $('h1.results_title, .results-count, #results-count, .job-count').first().text() ||
        $('.header_title').text();

      // Extract number from text like "1.234 Jobs gefunden" or "Found 1,234 jobs"
      const match = countText.replace(/[.,]/g, '').match(/(\d+)/);
      return match ? Number.parseInt(match[1], 10) : 0;
    } catch {
      return 0;
    }
  }

  /**
   * Parse job cards from the page HTML
   */
  private parseJobCards($: cheerio.CheerioAPI): JobListing[] {
    const jobs: JobListing[] = [];

    // Careerjet job cards are typically in article elements or specific div classes
    const jobSelectors = [
      'article.job',
      '.job-card',
      '.job-item',
      'li[data-job-id]',
      '.job',
      '.cj-job-result',
    ];

    let jobElements: cheerio.Cheerio<AnyNode> | null = null;
    let usedSelector: string | null = null;

    for (const selector of jobSelectors) {
      const selected = $(selector);
      if (selected.length > 0) {
        jobElements = selected;
        usedSelector = selector;
        break;
      }
    }

    if (!jobElements) {
      console.warn(
        `[${this.name}] No job elements found with any known selector. Page structure may have changed.`
      );
      return jobs;
    }

    console.log(
      `[${this.name}] Found ${jobElements.length} job elements using selector: ${usedSelector}`
    );

    jobElements.each((_, element) => {
      try {
        const $job = $(element);
        const job = this.parseJobCard($, $job);
        if (job) {
          jobs.push(job);
        }
      } catch (error) {
        // Log parsing errors for debugging
        console.warn(
          `[${this.name}] Failed to parse job card:`,
          error instanceof Error ? error.message : error
        );
      }
    });

    return jobs;
  }

  /**
   * Parse a single job card element
   */
  private parseJobCard($: cheerio.CheerioAPI, $job: cheerio.Cheerio<AnyNode>): JobListing | null {
    // Title and link
    const $titleLink = $job.find('a.job-link, h2 a, .job-title a, a[href*="/job/"]').first();
    const title = $titleLink.text().trim() || $job.find('.job-title, h2, h3').first().text().trim();
    const link = $titleLink.attr('href') || '';

    if (!title) return null;

    // Extract ID from link or data attribute
    const externalId =
      $job.attr('data-job-id') ||
      $job.attr('data-id') ||
      this.extractIdFromUrl(link) ||
      this.generateId(title);

    // Company
    const company =
      $job.find('.company, .job-company, .employer, [class*="company"]').first().text().trim() ||
      'Unknown Company';

    // Location
    const location =
      $job.find('.location, .job-location, [class*="location"]').first().text().trim() || '';

    // Date - Careerjet uses .badge inside footer/tags for date like "15 Tage her"
    const dateText = $job
      .find('footer .badge, .tags .badge, .date, .job-date, time, [class*="date"]')
      .first()
      .text()
      .trim();
    const datePosted = this.parseRelativeDate(dateText);

    // Description/snippet
    // NOTE: Order matters! 'p' was matching company (<p class="company">) before div.desc
    // Use more specific 'div.desc' selector and remove generic 'p' to avoid matching company
    const snippet =
      $job
        .find('div.desc, .job-desc, .job-description, .description, .snippet')
        .first()
        .text()
        .trim() || '';

    // Salary
    const salaryText = $job.find('.salary, .job-salary, [class*="salary"]').first().text().trim();
    const salary = this.parseSalary(salaryText);

    // Build full URL if relative
    const fullLink = link.startsWith('http') ? link : `https://www.careerjet.de${link}`;

    return this.normalizeJob({
      externalId,
      title,
      company,
      location,
      datePosted,
      link: fullLink,
      snippet,
      salary,
      isRemote: this.detectRemote(title, location),
    });
  }

  /**
   * Extract job ID from URL
   */
  private extractIdFromUrl(url: string): string | undefined {
    if (!url) return undefined;

    // Try common patterns
    const patterns = [/\/job\/([a-zA-Z0-9]+)/, /[?&]id=([a-zA-Z0-9]+)/, /\/([a-zA-Z0-9]{10,})$/];

    for (const pattern of patterns) {
      const match = url.match(pattern);
      if (match) return match[1];
    }

    return undefined;
  }

  /**
   * Generate a unique ID from title
   */
  private generateId(title: string): string {
    // Simple hash function
    let hash = 0;
    for (let i = 0; i < title.length; i++) {
      const char = title.charCodeAt(i);
      hash = (hash << 5) - hash + char;
      hash = hash & hash; // Convert to 32bit integer
    }
    return `cj_${Math.abs(hash).toString(36)}`;
  }

  /**
   * Parse relative date strings to ISO format
   */
  private parseRelativeDate(dateText: string): string {
    if (!dateText) return new Date().toISOString();

    const now = new Date();
    const lower = dateText.toLowerCase();

    // Handle German and English date strings
    if (lower.includes('heute') || lower.includes('today')) {
      return now.toISOString();
    }

    if (lower.includes('gestern') || lower.includes('yesterday')) {
      now.setDate(now.getDate() - 1);
      return now.toISOString();
    }

    // Handle "X days/Tage ago/vor"
    const daysMatch = lower.match(/(\d+)\s*(day|tag|days|tage)/);
    if (daysMatch) {
      now.setDate(now.getDate() - Number.parseInt(daysMatch[1], 10));
      return now.toISOString();
    }

    // Handle "X weeks/Wochen ago/vor"
    const weeksMatch = lower.match(/(\d+)\s*(week|woche|weeks|wochen)/);
    if (weeksMatch) {
      now.setDate(now.getDate() - Number.parseInt(weeksMatch[1], 10) * 7);
      return now.toISOString();
    }

    // Handle "X months/Monate ago/vor"
    const monthsMatch = lower.match(/(\d+)\s*(month|monat|months|monate)/);
    if (monthsMatch) {
      now.setMonth(now.getMonth() - Number.parseInt(monthsMatch[1], 10));
      return now.toISOString();
    }

    // Try to parse as a date string
    try {
      const parsed = new Date(dateText);
      if (!Number.isNaN(parsed.getTime())) {
        return parsed.toISOString();
      }
    } catch {
      // Ignore parsing errors
    }

    return now.toISOString();
  }
}

/**
 * Create a Careerjet scraper
 */
export function createCareerjetScraper(country = 'de'): CareerjetScraper {
  // Map country codes to Careerjet domains (using updated URL paths)
  const domainMap: Record<string, string> = {
    de: 'https://www.careerjet.de/stellenangebote',
    at: 'https://www.careerjet.at/stellenangebote',
    ch: 'https://www.careerjet.ch/stellenangebote',
    us: 'https://www.careerjet.com/jobs',
    uk: 'https://www.careerjet.co.uk/jobs',
    gb: 'https://www.careerjet.co.uk/jobs',
  };

  return new CareerjetScraper({
    baseUrl: domainMap[country] || domainMap.de,
  });
}
