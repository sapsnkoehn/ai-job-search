/**
 * StepStone Job Scraper
 * HTML scraping based scraper for StepStone.de job search
 * 
 * Primary method: Parse __PRELOADED_STATE__ JSON embedded in page
 * Fallback method: HTML parsing with correct data-at selectors
 * Enhancement: Fetch full descriptions from individual job detail pages
 */

import * as cheerio from 'cheerio';
import type { AnyNode } from 'domhandler';
import type { JobSource } from '../db/schema/listings';
import { BaseScraper } from './base';
import type { JobListing, ScraperConfig, ScraperResult, SearchParams } from './types';

/**
 * Structure of a job item in StepStone's __PRELOADED_STATE__
 */
interface PreloadedJobItem {
  id: number | string;
  title: string;
  companyName: string;
  location: string;
  datePosted?: string;
  url: string;
  textSnippet?: string;
  workFromHome?: string; // "0", "1", "2" etc.
  salary?: string;
  employmentType?: string;
  logo?: string;
}

/**
 * Structure of the preloaded state from StepStone
 */
interface PreloadedState {
  'app-unifiedResultlist'?: {
    searchResults?: {
      items?: PreloadedJobItem[];
      totalCount?: number;
    };
  };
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
          console.log(`[${this.name}] URL: ${url}`);
          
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

          // Try __PRELOADED_STATE__ first (most reliable)
          const preloadedState = this.extractPreloadedState(html);
          let pageJobs: JobListing[] = [];
          
          if (preloadedState?.['app-unifiedResultlist']?.searchResults?.items) {
            const items = preloadedState['app-unifiedResultlist'].searchResults.items;
            console.log(`[${this.name}] Found ${items.length} jobs in __PRELOADED_STATE__`);
            
            // Get total count on first page
            if (page === 1) {
              totalFound = preloadedState['app-unifiedResultlist'].searchResults.totalCount || 0;
              console.log(`[${this.name}] Total jobs found: ${totalFound}`);
            }
            
            for (const item of items) {
              const job = this.mapPreloadedItem(item);
              if (job) pageJobs.push(job);
            }
            console.log(`[${this.name}] Page ${page}: parsed ${pageJobs.length} jobs from __PRELOADED_STATE__`);
          } else {
            console.log(`[${this.name}] __PRELOADED_STATE__ not found or empty, falling back to HTML parsing`);
            
            // Get total count on first page
            if (page === 1) {
              totalFound = this.extractTotalCount($);
              console.log(`[${this.name}] Total jobs found: ${totalFound}`);
            }
            
            // Fallback to HTML parsing with correct selectors
            pageJobs = this.parseJobCards($);
            console.log(`[${this.name}] Page ${page}: parsed ${pageJobs.length} jobs from HTML`);
          }

          jobs.push(...pageJobs);
          pagesScraped++;

          // Check if we should continue (no jobs found means end of results)
          if (pageJobs.length === 0) {
            console.log(`[${this.name}] No jobs found on page ${page}, reached end of results`);
            break;
          }

          // Delay before next page (except last)
          if (page < maxPages) {
            const delay = 2000 + Math.random() * 1000; // 2-3 seconds
            await this.delayBetweenPages(delay);
          }
        } catch (error) {
          console.error(`[${this.name}] Error on page ${page}:`, error);
          errors.push(
            this.createError(
              'PARSE_ERROR',
              error instanceof Error ? error.message : 'Failed to parse page',
              page
            )
          );
        }
      }
      
      // Fetch full descriptions from detail pages
      if (jobs.length > 0) {
        console.log(`[${this.name}] Fetching details for ${jobs.length} jobs...`);
        await this.fetchAllJobDetails(jobs);
      }
      
    } catch (error) {
      console.error(`[${this.name}] Search error:`, error);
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
   * Extract __PRELOADED_STATE__ JSON from HTML
   */
  private extractPreloadedState(html: string): PreloadedState | null {
    try {
      // Match the __PRELOADED_STATE__ assignment
      const patterns = [
        /window\.__PRELOADED_STATE__\s*=\s*({[\s\S]*?});?\s*<\/script>/,
        /window\.__PRELOADED_STATE__\s*=\s*({[\s\S]*?});\s*window\./,
        /__PRELOADED_STATE__\s*=\s*({[\s\S]*?});/,
      ];
      
      for (const pattern of patterns) {
        const match = html.match(pattern);
        if (match?.[1]) {
          try {
            return JSON.parse(match[1]) as PreloadedState;
          } catch {
            // Try to fix common JSON issues
            const fixed = match[1]
              .replace(/undefined/g, 'null')
              .replace(/'/g, '"');
            try {
              return JSON.parse(fixed) as PreloadedState;
            } catch {
              // Continue to next pattern
            }
          }
        }
      }
      
      return null;
    } catch (error) {
      console.warn(`[${this.name}] Failed to extract __PRELOADED_STATE__:`, error);
      return null;
    }
  }

  /**
   * Map a preloaded job item to our JobListing format
   */
  private mapPreloadedItem(item: PreloadedJobItem): JobListing | null {
    if (!item.title || !item.companyName) {
      return null;
    }

    const externalId = String(item.id);
    
    // Build full URL
    let link = item.url || '';
    if (link && !link.startsWith('http')) {
      link = `https://www.stepstone.de${link}`;
    }

    // Determine remote status from workFromHome field
    // "0" = no remote, "1" = partially remote, "2" = fully remote
    const isRemote = item.workFromHome === '2' || 
                     item.workFromHome === '1' ||
                     this.detectRemote(item.title, item.location);

    // Parse salary if present
    const salary = item.salary ? this.parseSalary(item.salary) : undefined;

    return this.normalizeJob({
      externalId,
      title: item.title,
      company: item.companyName,
      location: item.location || '',
      datePosted: item.datePosted || new Date().toISOString(),
      link,
      snippet: item.textSnippet || '',
      salary,
      isRemote,
      metadata: {
        employmentType: item.employmentType,
        logo: item.logo,
        workFromHome: item.workFromHome,
      },
    });
  }

  /**
   * Fetch full job descriptions for all jobs
   */
  private async fetchAllJobDetails(jobs: JobListing[]): Promise<void> {
    for (let i = 0; i < jobs.length; i++) {
      const job = jobs[i];
      
      if (!job.link) continue;
      
      console.log(`[${this.name}] Fetching details ${i + 1}/${jobs.length}: ${job.title.substring(0, 50)}...`);
      
      try {
        const fullText = await this.fetchJobDetails(job.link);
        if (fullText) {
          job.fullText = fullText;
          console.log(`[${this.name}] Got description: ${fullText.length} chars`);
        }
      } catch (error) {
        console.warn(`[${this.name}] Failed to fetch details for job ${job.externalId}:`, error);
      }
      
      // Rate limit: 2-3 seconds between detail page requests
      if (i < jobs.length - 1) {
        const delay = 2000 + Math.random() * 1000;
        await this.sleep(delay);
      }
    }
  }

  /**
   * Fetch full job description from a detail page
   */
  private async fetchJobDetails(url: string): Promise<string | null> {
    try {
      const response = await this.fetchWithRetry(url, {
        headers: this.getHeaders(),
      });

      if (!response.ok) {
        console.warn(`[${this.name}] Detail page returned status ${response.status}`);
        return null;
      }

      const html = await response.text();
      const $ = cheerio.load(html);

      // Try multiple selectors for description
      const selectors = [
        '.at-section-text-description',
        '[data-at="job-ad-description"]',
        '[data-at="section-description"]',
        '.job-ad-display-description',
        '.job-description',
        'article .description',
        '[class*="Description"]',
      ];

      for (const selector of selectors) {
        const element = $(selector);
        if (element.length > 0) {
          // Clone and clean the content
          const $clone = element.clone();
          $clone.find('style, script').remove();
          const text = $clone.text().trim();
          
          if (text && text.length > 50) {
            return this.cleanText(text);
          }
        }
      }

      // Try to get description from __PRELOADED_STATE__ on detail page
      const preloadedState = this.extractPreloadedState(html);
      if (preloadedState) {
        // Look for description in various places in the preloaded state
        const stateStr = JSON.stringify(preloadedState);
        const descMatch = stateStr.match(/"description"\s*:\s*"([^"]{100,})"/);
        if (descMatch) {
          return this.cleanText(descMatch[1]);
        }
      }

      // Fallback: get any substantial text from article
      const articleText = $('article').text().trim();
      if (articleText && articleText.length > 200) {
        return this.cleanText(articleText.substring(0, 5000));
      }

      return null;
    } catch (error) {
      console.warn(`[${this.name}] Error fetching job details:`, error);
      return null;
    }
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
      // Look for count in various places
      const selectors = [
        '[data-at="search-result-count"]',
        '[data-testid="search-results-count"]',
        '.search-result-count',
        '[class*="ResultCount"]',
        'h1',
      ];

      for (const selector of selectors) {
        const text = $(selector).first().text();
        if (text) {
          // Extract number - look for patterns like "1.234 Jobs" or "1234 Stellenangebote"
          const match = text.replace(/[.,\s]/g, '').match(/(\d+)/);
          if (match) {
            const count = Number.parseInt(match[1], 10);
            if (count > 0) return count;
          }
        }
      }
      
      return 0;
    } catch {
      return 0;
    }
  }

  /**
   * Parse job cards from HTML (fallback method)
   * Uses the correct data-at selectors discovered through research
   */
  private parseJobCards($: cheerio.CheerioAPI): JobListing[] {
    const jobs: JobListing[] = [];

    // StepStone job card selectors - prioritize data-at selectors
    const jobSelectors = [
      'article[data-at="job-item"]',
      '[data-at="job-item"]',
      '[data-testid="job-item"]',
      'article[data-job-id]',
      '.job-element',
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
   * Parse a single job card using correct data-at selectors
   */
  private parseJobCard($: cheerio.CheerioAPI, $job: cheerio.Cheerio<AnyNode>): JobListing | null {
    // Remove any style tags to prevent CSS from being captured in text
    $job.find('style, script').remove();

    // Title and link - use data-at selectors first
    const $titleLink = 
      $job.find('a[data-at="job-item-title"]').first() ||
      $job.find('a[data-testid="job-item-title"]').first();
    
    const $fallbackLink =
      $titleLink.length === 0 ? $job.find('a[href*="/stellenangebote"]').first() : $titleLink;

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
      $job.attr('data-at-job-id') ||
      this.extractIdFromUrl(link) ||
      this.generateId(title);

    // Company - use data-at selectors first
    const company =
      $job.find('[data-at="job-item-company-name"]').first().text().trim() ||
      $job.find('[data-testid="job-item-company"]').first().text().trim() ||
      $job.find('.company, .employer').first().text().trim() ||
      'Unknown Company';

    // Location - use data-at selectors first
    const location =
      $job.find('[data-at="job-item-location"]').first().text().trim() ||
      $job.find('[data-testid="job-item-location"]').first().text().trim() ||
      $job.find('.location').first().text().trim() ||
      '';

    // Date
    const dateText = 
      $job.find('[data-at="job-item-date"]').first().text().trim() ||
      $job.find('time, .date').first().text().trim();
    const datePosted = this.parseRelativeDate(dateText);

    // Description/snippet
    const snippet =
      $job.find('[data-at="job-item-snippet"]').first().text().trim() ||
      $job.find('[data-testid*="description"]').first().text().trim() ||
      $job.find('.snippet').first().text().trim() ||
      $job.find('p').not('script').first().text().trim();

    // Salary
    const salaryText = 
      $job.find('[data-at="job-item-salary"]').first().text().trim() ||
      $job.find('[data-testid*="salary"]').first().text().trim() ||
      $job.find('.salary').first().text().trim();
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
    const patterns = [
      /stellenangebote--[^/]*--(\d+)/,
      /stellenangebote--(\d+)/,
      /job\/(\d+)/,
      /[?&]id=(\d+)/,
      /--(\d{6,})/,
    ];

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

    // Try parsing as ISO date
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

  /**
   * Fetch a single job by its URL
   * For HTML scrapers like StepStone, we fetch the detail page and parse it
   */
  async fetchSingleJob(url: string, externalId?: string): Promise<JobListing | null> {
    if (!url) {
      console.warn(`[${this.name}] No URL provided for fetchSingleJob`);
      return null;
    }

    console.log(`[${this.name}] Fetching single job from URL: ${url}`);

    try {
      const response = await this.fetchWithRetry(url, {
        headers: this.getHeaders(),
      });

      if (!response.ok) {
        console.warn(`[${this.name}] Detail page returned status ${response.status}`);
        return null;
      }

      const html = await response.text();
      const $ = cheerio.load(html);

      // Try __PRELOADED_STATE__ first (most reliable for StepStone)
      const preloadedState = this.extractPreloadedState(html);
      if (preloadedState) {
        // Look for job data in various places in the preloaded state
        const stateStr = JSON.stringify(preloadedState);
        
        // Try to find job details in preloaded state
        const jobData = this.extractJobFromPreloadedState(preloadedState);
        if (jobData) {
          return this.normalizeJob({
            ...jobData,
            externalId: externalId || jobData.externalId || this.extractIdFromUrl(url) || this.generateId(url),
            link: url,
          });
        }
      }

      // Fallback: Parse from HTML elements using data-at selectors
      const title = $('h1[data-at="header-job-title"]').text().trim() ||
                   $('h1').first().text().trim() ||
                   $('[data-at="job-item-title"]').first().text().trim();

      if (!title) {
        console.warn(`[${this.name}] Could not extract title from page`);
        return null;
      }

      const company = $('[data-at="header-company-name"]').text().trim() ||
                     $('[data-at="job-item-company-name"]').first().text().trim() ||
                     $('.company').first().text().trim() ||
                     'Unknown Company';

      const location = $('[data-at="header-job-location"]').text().trim() ||
                      $('[data-at="job-item-location"]').first().text().trim() ||
                      $('.location').first().text().trim() ||
                      '';

      // Get full description
      const fullText = await this.fetchJobDetails(url);

      return this.normalizeJob({
        externalId: externalId || this.extractIdFromUrl(url) || this.generateId(url),
        title,
        company,
        location,
        datePosted: new Date().toISOString(),
        link: url,
        snippet: fullText ? this.truncateText(this.cleanText(fullText), 500) : '',
        fullText: fullText ? this.cleanText(fullText) : undefined,
        isRemote: this.detectRemote(title, location),
      });
    } catch (error) {
      console.error(`[${this.name}] Error fetching single job:`, error);
      return null;
    }
  }

  /**
   * Extract job data from preloaded state on detail page
   */
  private extractJobFromPreloadedState(state: PreloadedState): Partial<JobListing> | null {
    try {
      // The structure may differ on detail pages vs search pages
      // Look for common patterns
      const stateStr = JSON.stringify(state);
      
      // Try to find title
      let title = '';
      let company = '';
      let location = '';
      let description = '';
      let id = '';

      // Look for job title patterns
      const titleMatch = stateStr.match(/"(?:stellenangebotsTitel|title|jobTitle)"\s*:\s*"([^"]+)"/);
      if (titleMatch) title = titleMatch[1];

      // Look for company patterns
      const companyMatch = stateStr.match(/"(?:companyName|firma|employer)"\s*:\s*"([^"]+)"/);
      if (companyMatch) company = companyMatch[1];

      // Look for location patterns
      const locationMatch = stateStr.match(/"(?:location|arbeitsort|city)"\s*:\s*"([^"]+)"/);
      if (locationMatch) location = locationMatch[1];

      // Look for description
      const descMatch = stateStr.match(/"(?:description|stellenbeschreibung|textSnippet)"\s*:\s*"([^"]{50,})"/);
      if (descMatch) description = descMatch[1].replace(/\\n/g, '\n').replace(/\\"/g, '"');

      // Look for ID
      const idMatch = stateStr.match(/"(?:id|jobId|referenceNumber)"\s*:\s*"?(\d+)"?/);
      if (idMatch) id = idMatch[1];

      if (title) {
        return {
          externalId: id,
          title,
          company: company || 'Unknown Company',
          location,
          snippet: description ? this.truncateText(description, 500) : '',
          fullText: description || undefined,
        };
      }
    } catch {
      // Parsing failed
    }
    return null;
  }
}

/**
 * Create a StepStone scraper
 */
export function createStepStoneScraper(): StepStoneScraper {
  return new StepStoneScraper();
}
