/**
 * StepStone Job Scraper
 * HTML scraping based scraper for StepStone.de job search
 * Uses cheerio for parsing HTML, tries JSON-LD first then falls back to HTML
 */

import * as cheerio from 'cheerio';
import type { AnyNode } from 'domhandler';
import type { JobSource } from '../db/schema/listings';
import { BaseScraper } from './base';
import type { JobListing, ScraperConfig, ScraperResult, SearchParams } from './types';

/**
 * JSON-LD job posting structure (Schema.org format)
 */
interface JsonLdJobPosting {
  '@type': 'JobPosting';
  title: string;
  description: string;
  datePosted: string;
  validThrough?: string;
  employmentType?: string | string[];
  hiringOrganization: {
    '@type': 'Organization';
    name: string;
    logo?: string;
  };
  jobLocation?: {
    '@type': 'Place';
    address: {
      '@type': 'PostalAddress';
      addressLocality?: string;
      addressRegion?: string;
      addressCountry?: string;
      streetAddress?: string;
      postalCode?: string;
    };
  };
  baseSalary?: {
    '@type': 'MonetaryAmount';
    currency: string;
    value: {
      '@type': 'QuantitativeValue';
      minValue?: number;
      maxValue?: number;
      value?: number;
      unitText?: string;
    };
  };
  identifier?: {
    '@type': 'PropertyValue';
    name: string;
    value: string;
  };
  url?: string;
}

/**
 * Default configuration for StepStone scraper
 */
export const defaultStepStoneConfig: Partial<ScraperConfig> = {
  name: 'stepstone',
  maxPages: 2, // Default to 2 pages for rate limiting
  rateLimit: 0.25, // 1 request per 4 seconds - be very respectful
  retryAttempts: 3,
  timeout: 30000,
  baseUrl: 'https://www.stepstone.de/jobs',
};

/**
 * StepStone Job Scraper
 * Scrapes job listings from StepStone.de search results
 */
export class StepStoneScraper extends BaseScraper {
  readonly name = 'StepStone';
  readonly source: JobSource = 'stepstone';

  constructor(config: Partial<ScraperConfig> = {}) {
    super({
      ...defaultStepStoneConfig,
      ...config,
    } as ScraperConfig);
  }

  /**
   * StepStone is always available (no API key required)
   */
  override get isAvailable(): boolean {
    return true;
  }

  /**
   * Search for jobs by scraping StepStone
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
                `StepStone returned status ${response.status}`,
                page
              )
            );

            // If blocked, stop
            if (response.status === 403 || response.status === 429) {
              console.log(`[${this.name}] Blocked with status ${response.status}, stopping`);
              break;
            }
            continue;
          }

          const html = await response.text();
          const $ = cheerio.load(html);

          // Get total count on first page
          if (page === 1) {
            totalFound = this.extractTotalCount($);
            console.log(`[${this.name}] Total jobs found: ${totalFound}`);
          }

          // Try JSON-LD first (more structured data)
          const jsonLdJobs = this.parseJsonLd($);

          if (jsonLdJobs.length > 0) {
            jobs.push(...jsonLdJobs);
            console.log(`[${this.name}] Page ${page}: found ${jsonLdJobs.length} jobs (JSON-LD)`);
          } else {
            // Fall back to HTML parsing
            const htmlJobs = this.parseJobCards($);
            jobs.push(...htmlJobs);
            console.log(`[${this.name}] Page ${page}: found ${htmlJobs.length} jobs (HTML)`);
          }

          pagesScraped++;

          // Check if we should continue
          const foundJobs = jsonLdJobs.length > 0 ? jsonLdJobs.length : 0;
          if (foundJobs === 0 && this.parseJobCards($).length === 0) {
            console.log(`[${this.name}] Reached end of results`);
            break;
          }

          // Delay before next page (except last)
          if (page < maxPages) {
            await this.delayBetweenPages(2500); // 2.5 seconds for HTML scraping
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
   * Build the search URL
   */
  private buildSearchUrl(params: SearchParams, page: number): string {
    // StepStone URL format: /jobs/{keywords}/in-{location}?page=X
    const parts: string[] = [this.config.baseUrl];

    // Add keywords to path
    if (params.keywords) {
      const keyword = encodeURIComponent(params.keywords.replace(/\s+/g, '-').toLowerCase());
      parts.push(keyword);
    }

    // Add location to path
    if (params.location) {
      const location = encodeURIComponent(params.location.replace(/\s+/g, '-').toLowerCase());
      parts.push(`in-${location}`);
    }

    let url = parts.join('/');

    // Add query parameters
    const urlParams = new URLSearchParams();

    if (page > 1) {
      urlParams.set('page', page.toString());
    }

    if (params.radius) {
      urlParams.set('radius', params.radius.toString());
    }

    // Sort by date
    urlParams.set('sort', '2'); // Date sorting

    const queryString = urlParams.toString();
    if (queryString) {
      url += `?${queryString}`;
    }

    return url;
  }

  /**
   * Get request headers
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
      'Cache-Control': 'max-age=0',
    };
  }

  /**
   * Extract total job count from page
   */
  private extractTotalCount($: cheerio.CheerioAPI): number {
    try {
      // Look for count in header
      const countText =
        $('[data-testid="search-results-count"], .search-result-count, h1').first().text() ||
        $('[class*="ResultCount"]').text();

      // Extract number
      const match = countText.replace(/[.,\s]/g, '').match(/(\d+)/);
      return match ? Number.parseInt(match[1], 10) : 0;
    } catch {
      return 0;
    }
  }

  /**
   * Parse JSON-LD structured data from the page
   */
  private parseJsonLd($: cheerio.CheerioAPI): JobListing[] {
    const jobs: JobListing[] = [];

    // Find all JSON-LD script tags
    $('script[type="application/ld+json"]').each((_, element) => {
      try {
        const content = $(element).html();
        if (!content) return;

        const data = JSON.parse(content);

        // Handle array of job postings
        if (Array.isArray(data)) {
          for (const item of data) {
            if (item['@type'] === 'JobPosting') {
              const job = this.mapJsonLdJob(item as JsonLdJobPosting);
              if (job) jobs.push(job);
            }
          }
        }
        // Handle single job posting
        else if (data['@type'] === 'JobPosting') {
          const job = this.mapJsonLdJob(data as JsonLdJobPosting);
          if (job) jobs.push(job);
        }
        // Handle graph format
        else if (data['@graph']) {
          for (const item of data['@graph']) {
            if (item['@type'] === 'JobPosting') {
              const job = this.mapJsonLdJob(item as JsonLdJobPosting);
              if (job) jobs.push(job);
            }
          }
        }
      } catch {
        // Invalid JSON, skip
      }
    });

    return jobs;
  }

  /**
   * Map JSON-LD job posting to our format
   */
  private mapJsonLdJob(data: JsonLdJobPosting): JobListing | null {
    if (!data.title || !data.hiringOrganization) return null;

    // Build location string
    const address = data.jobLocation?.address;
    const locationParts: string[] = [];
    if (address?.addressLocality) locationParts.push(address.addressLocality);
    if (address?.addressRegion) locationParts.push(address.addressRegion);
    const location = locationParts.join(', ');

    // Extract salary
    let salary = undefined;
    if (data.baseSalary?.value) {
      const salaryValue = data.baseSalary.value;
      salary = {
        min: salaryValue.minValue,
        max: salaryValue.maxValue || salaryValue.value,
        currency: data.baseSalary.currency || 'EUR',
        period: this.mapUnitText(salaryValue.unitText),
      };
    }

    // Extract ID
    const externalId =
      data.identifier?.value ||
      this.extractIdFromUrl(data.url || '') ||
      this.generateId(data.title);

    return this.normalizeJob({
      externalId,
      title: data.title,
      company: data.hiringOrganization.name,
      location,
      datePosted: data.datePosted || new Date().toISOString(),
      link: data.url || '',
      snippet: this.truncateText(this.cleanText(data.description), 500),
      fullText: data.description,
      salary,
      isRemote: this.detectRemote(data.title, location),
      metadata: {
        employmentType: data.employmentType,
        validThrough: data.validThrough,
        logo: data.hiringOrganization.logo,
      },
    });
  }

  /**
   * Map unit text to salary period
   */
  private mapUnitText(unitText?: string): 'hourly' | 'daily' | 'weekly' | 'monthly' | 'yearly' {
    if (!unitText) return 'yearly';

    const lower = unitText.toLowerCase();
    if (lower.includes('hour') || lower.includes('stunde')) return 'hourly';
    if (lower.includes('day') || lower.includes('tag')) return 'daily';
    if (lower.includes('week') || lower.includes('woche')) return 'weekly';
    if (lower.includes('month') || lower.includes('monat')) return 'monthly';
    return 'yearly';
  }

  /**
   * Parse job cards from HTML (fallback method)
   */
  private parseJobCards($: cheerio.CheerioAPI): JobListing[] {
    const jobs: JobListing[] = [];

    // StepStone job card selectors
    const jobSelectors = [
      '[data-testid="job-item"]',
      'article[data-job-id]',
      '.job-element',
      '.res-1p8vi5b',
      '[class*="JobCard"]',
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
        if (job) jobs.push(job);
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
   * Parse a single job card
   */
  private parseJobCard($: cheerio.CheerioAPI, $job: cheerio.Cheerio<AnyNode>): JobListing | null {
    // Remove any style tags to prevent CSS from being captured in text
    $job.find('style, script').remove();
    
    // Title and link - be specific to avoid picking up CSS/style content
    const $titleLink = $job.find('a[data-testid="job-item-title"]').first();
    const $fallbackLink = $titleLink.length === 0 
      ? $job.find('a[href*="/stellenangebote/"]').first() 
      : $titleLink;
    
    // Clone and remove nested style/script before getting text
    const $cleanLink = $fallbackLink.clone();
    $cleanLink.find('style, script').remove();
    let title = $cleanLink.text().trim();
    const link = $fallbackLink.attr('href') || '';
    
    // If title looks like CSS (starts with . or contains {), try another approach
    if (!title || title.startsWith('.') || title.includes('{')) {
      const $altTitle = $job.find('h2 a, h3 a').first().clone();
      $altTitle.find('style, script').remove();
      title = $altTitle.text().trim();
    }

    if (!title) return null;

    // External ID
    const externalId =
      $job.attr('data-job-id') ||
      $job.attr('data-id') ||
      this.extractIdFromUrl(link) ||
      this.generateId(title);

    // Company - use specific selectors, avoid wildcard class matches
    const company =
      $job.find('[data-testid="job-item-company"]').first().text().trim() ||
      $job.find('.company, .employer').first().text().trim() ||
      'Unknown Company';

    // Location - use specific selectors
    const location =
      $job.find('[data-testid="job-item-location"]').first().text().trim() ||
      $job.find('.location').first().text().trim() ||
      '';

    // Date
    const dateText = $job.find('time, .date').first().text().trim();
    const datePosted = this.parseRelativeDate(dateText);

    // Description - be more specific
    const snippet = $job.find('[data-testid*="description"], .snippet').first().text().trim() ||
      $job.find('p').not('script').first().text().trim();

    // Salary
    const salaryText = $job.find('[data-testid*="salary"], .salary').first().text().trim();
    const salary = this.parseSalary(salaryText);

    // Full URL
    const fullLink = link.startsWith('http') ? link : `https://www.stepstone.de${link}`;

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

    // StepStone URLs often have format: /stellenangebote--{id}
    const patterns = [/stellenangebote--(\d+)/, /job\/(\d+)/, /[?&]id=(\d+)/, /--(\d{6,})/];

    for (const pattern of patterns) {
      const match = url.match(pattern);
      if (match) return match[1];
    }

    return undefined;
  }

  /**
   * Generate unique ID from title
   */
  private generateId(title: string): string {
    let hash = 0;
    for (let i = 0; i < title.length; i++) {
      const char = title.charCodeAt(i);
      hash = (hash << 5) - hash + char;
      hash = hash & hash;
    }
    return `ss_${Math.abs(hash).toString(36)}`;
  }

  /**
   * Parse relative date strings
   */
  private parseRelativeDate(dateText: string): string {
    if (!dateText) return new Date().toISOString();

    const now = new Date();
    const lower = dateText.toLowerCase();

    // German date patterns
    if (lower.includes('heute') || lower.includes('today') || lower.includes('gerade')) {
      return now.toISOString();
    }

    if (lower.includes('gestern') || lower.includes('yesterday')) {
      now.setDate(now.getDate() - 1);
      return now.toISOString();
    }

    // "vor X Tagen" / "X days ago"
    const daysMatch = lower.match(/vor\s*(\d+)\s*tag|(\d+)\s*days?\s*ago/);
    if (daysMatch) {
      const days = Number.parseInt(daysMatch[1] || daysMatch[2], 10);
      now.setDate(now.getDate() - days);
      return now.toISOString();
    }

    // "vor X Wochen" / "X weeks ago"
    const weeksMatch = lower.match(/vor\s*(\d+)\s*woche|(\d+)\s*weeks?\s*ago/);
    if (weeksMatch) {
      const weeks = Number.parseInt(weeksMatch[1] || weeksMatch[2], 10);
      now.setDate(now.getDate() - weeks * 7);
      return now.toISOString();
    }

    // Try parsing as date
    try {
      const parsed = new Date(dateText);
      if (!Number.isNaN(parsed.getTime())) {
        return parsed.toISOString();
      }
    } catch {
      // Ignore
    }

    return now.toISOString();
  }
}

/**
 * Create a StepStone scraper
 */
export function createStepStoneScraper(): StepStoneScraper {
  return new StepStoneScraper();
}
