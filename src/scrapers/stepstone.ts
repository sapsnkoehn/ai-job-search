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
   * Clean text by removing CSS rules and normalizing whitespace
   * This handles cases where inline <style> content gets captured in text extraction
   * Overrides base cleanText to add CSS-specific cleaning for StepStone's HTML
   */
  protected override cleanText(text: string): string {
    // Remove CSS rules like .class-name{...}
    let cleaned = text.replace(/\.[a-zA-Z0-9_-]+\{[^}]*\}/g, '');
    // Remove any remaining CSS-like content (e.g., @media rules, bare selectors)
    cleaned = cleaned.replace(/\{[^}]*\}/g, '');
    // Remove CSS @-rules
    cleaned = cleaned.replace(/@[a-zA-Z-]+\s*[^{]*\{[^}]*\}/g, '');
    // Remove any remaining CSS selectors that might be left over
    cleaned = cleaned.replace(/\.[a-zA-Z0-9_-]+(?=\s|$)/g, '');
    // Clean up excessive whitespace
    cleaned = cleaned.replace(/\s+/g, ' ').trim();
    return cleaned;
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

    // Clean company name and other text fields to remove any CSS artifacts
    const cleanedCompany = this.cleanText(item.companyName);
    const cleanedTitle = this.cleanText(item.title);
    const cleanedLocation = item.location ? this.cleanText(item.location) : '';
    const cleanedSnippet = item.textSnippet ? this.cleanText(item.textSnippet) : '';

    return this.normalizeJob({
      externalId,
      title: cleanedTitle,
      company: cleanedCompany,
      location: cleanedLocation,
      datePosted: item.datePosted || new Date().toISOString(),
      link,
      snippet: cleanedSnippet,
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
   * Gets ALL sections: intro, tasks, requirements, benefits, etc.
   * Prioritizes JSON-LD schema which contains the complete description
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
      
      // First try JSON-LD schema (most reliable and complete)
      const jsonLdData = this.extractFromJsonLd(html);
      if (jsonLdData?.description && jsonLdData.description.length > 200) {
        return jsonLdData.description;
      }

      const $ = cheerio.load(html);
      
      // Remove all style and script tags from the entire document first
      $('style, script').remove();

      // Collect all description sections
      const sections: string[] = [];

      // StepStone section selectors - covers all common job description sections
      const sectionSelectors = [
        '.at-section-text-introduction',      // Einleitung
        '.at-section-text-description',       // Description/Aufgabe
        '.at-section-text-responsibilities',  // Responsibilities
        '.at-section-text-profile',           // Dein Profil
        '.at-section-text-qualifications',    // Qualifications
        '.at-section-text-benefits',          // Deine Benefits
        '.at-section-text-additionalInformation', // Additional info
        '[data-at="job-ad-description"]',
        '[data-at="job-ad-content"]',
        '[data-at="section-description"]',
        '[data-at="section-introduction"]',
        '[data-at="section-profile"]',
        '[data-at="section-benefits"]',
        '[class*="JobAdDescription"]',
        '[class*="job-ad-content"]',
      ];

      for (const selector of sectionSelectors) {
        const $section = $(selector);
        if ($section.length) {
          // Clean each section before extracting text
          $section.find('style, script, nav, header, footer').remove();
          const text = $section.text().trim();
          if (text && text.length > 50) {
            // Avoid duplicates
            const cleanedText = this.cleanText(text);
            if (!sections.some(s => s.includes(cleanedText.substring(0, 100)))) {
              sections.push(cleanedText);
            }
          }
        }
      }

      // If we found sections, join them
      if (sections.length > 0) {
        return sections.join('\n\n');
      }

      // Fallback: Try to get the main content area
      const mainSelectors = [
        'main article',
        '.job-ad-content',
        '[data-at="job-ad"]',
        'article[class*="listing"]',
        '.job-details-content',
      ];

      for (const selector of mainSelectors) {
        const $mainContent = $(selector);
        if ($mainContent.length) {
          $mainContent.find('style, script, nav, header, footer, .apply-button, [class*="Apply"]').remove();
          const mainText = $mainContent.text().trim();
          if (mainText && mainText.length > 200) {
            return this.cleanText(mainText);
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

      // Final fallback: get any substantial text from article
      const $article = $('article');
      if ($article.length) {
        $article.find('style, script, nav, header, footer').remove();
        const articleText = $article.text().trim();
        if (articleText && articleText.length > 200) {
          return this.cleanText(articleText.substring(0, 10000));
        }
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
    let title = this.cleanText($cleanLink.text().trim());
    const link = $fallbackLink.attr('href') || '';

    // If title looks like CSS (starts with . or contains {), try another approach
    if (!title || title.startsWith('.') || title.includes('{')) {
      const $altTitle = $job.find('h2 a, h3 a').first().clone();
      $altTitle.find('style, script').remove();
      title = this.cleanText($altTitle.text().trim());
    }

    if (!title) return null;

    // External ID
    const externalId =
      $job.attr('data-job-id') ||
      $job.attr('data-id') ||
      $job.attr('data-at-job-id') ||
      this.extractIdFromUrl(link) ||
      this.generateId(title);

    // Company - use data-at selectors first, then clean the result
    const $companyEl = $job.find('[data-at="job-item-company-name"]').first();
    $companyEl.find('style, script').remove();
    let company = this.cleanText($companyEl.text().trim());
    
    if (!company) {
      const $altCompanyEl = $job.find('[data-testid="job-item-company"]').first();
      $altCompanyEl.find('style, script').remove();
      company = this.cleanText($altCompanyEl.text().trim());
    }
    
    if (!company) {
      const $fallbackCompanyEl = $job.find('.company, .employer').first();
      $fallbackCompanyEl.find('style, script').remove();
      company = this.cleanText($fallbackCompanyEl.text().trim());
    }
    
    company = company || 'Unknown Company';

    // Location - use data-at selectors first
    const $locationEl = $job.find('[data-at="job-item-location"]').first();
    $locationEl.find('style, script').remove();
    let location = this.cleanText($locationEl.text().trim());
    
    if (!location) {
      const $altLocationEl = $job.find('[data-testid="job-item-location"]').first();
      $altLocationEl.find('style, script').remove();
      location = this.cleanText($altLocationEl.text().trim());
    }
    
    if (!location) {
      const $fallbackLocationEl = $job.find('.location').first();
      $fallbackLocationEl.find('style, script').remove();
      location = this.cleanText($fallbackLocationEl.text().trim());
    }

    // Date
    const $dateEl = $job.find('[data-at="job-item-date"]').first();
    $dateEl.find('style, script').remove();
    let dateText = $dateEl.text().trim();
    
    if (!dateText) {
      const $fallbackDateEl = $job.find('time, .date').first();
      $fallbackDateEl.find('style, script').remove();
      dateText = $fallbackDateEl.text().trim();
    }
    const datePosted = this.parseRelativeDate(dateText);

    // Description/snippet
    const $snippetEl = $job.find('[data-at="job-item-snippet"]').first();
    $snippetEl.find('style, script').remove();
    let snippet = this.cleanText($snippetEl.text().trim());
    
    if (!snippet) {
      const $altSnippetEl = $job.find('[data-testid*="description"]').first();
      $altSnippetEl.find('style, script').remove();
      snippet = this.cleanText($altSnippetEl.text().trim());
    }
    
    if (!snippet) {
      const $fallbackSnippetEl = $job.find('.snippet').first();
      $fallbackSnippetEl.find('style, script').remove();
      snippet = this.cleanText($fallbackSnippetEl.text().trim());
    }
    
    if (!snippet) {
      const $pSnippetEl = $job.find('p').not('script').first();
      $pSnippetEl.find('style, script').remove();
      snippet = this.cleanText($pSnippetEl.text().trim());
    }

    // Salary
    const $salaryEl = $job.find('[data-at="job-item-salary"]').first();
    $salaryEl.find('style, script').remove();
    let salaryText = $salaryEl.text().trim();
    
    if (!salaryText) {
      const $altSalaryEl = $job.find('[data-testid*="salary"]').first();
      $altSalaryEl.find('style, script').remove();
      salaryText = $altSalaryEl.text().trim();
    }
    
    if (!salaryText) {
      const $fallbackSalaryEl = $job.find('.salary').first();
      $fallbackSalaryEl.find('style, script').remove();
      salaryText = $fallbackSalaryEl.text().trim();
    }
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
   * Extract job data from JSON-LD schema (most reliable source)
   */
  private extractFromJsonLd(html: string): { title?: string; company?: string; location?: string; description?: string; datePosted?: string } | null {
    try {
      // Find JSON-LD script tag
      const jsonLdMatch = html.match(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/i);
      if (!jsonLdMatch) return null;
      
      const jsonLd = JSON.parse(jsonLdMatch[1]);
      
      // Check if it's a JobPosting
      if (jsonLd['@type'] !== 'JobPosting') return null;
      
      const result: { title?: string; company?: string; location?: string; description?: string; datePosted?: string } = {};
      
      if (jsonLd.title) result.title = this.cleanText(jsonLd.title);
      if (jsonLd.datePosted) result.datePosted = jsonLd.datePosted;
      
      // Extract company from hiringOrganization
      if (jsonLd.hiringOrganization?.name) {
        result.company = this.cleanText(jsonLd.hiringOrganization.name);
      }
      
      // Extract location
      if (jsonLd.jobLocation?.address?.addressLocality) {
        result.location = this.cleanText(jsonLd.jobLocation.address.addressLocality);
      }
      
      // Extract full description (HTML to text)
      if (jsonLd.description) {
        // The description is HTML - convert to plain text
        const descHtml = jsonLd.description;
        const $desc = cheerio.load(descHtml);
        // Add newlines before headers
        $desc('h1, h2, h3, h4, h5, h6').each((_, el) => {
          $desc(el).before('\n\n');
          $desc(el).after('\n');
        });
        // Add newlines for list items
        $desc('li').each((_, el) => {
          $desc(el).before('• ');
          $desc(el).after('\n');
        });
        result.description = this.cleanText($desc.text());
      }
      
      return result;
    } catch (error) {
      console.warn(`[${this.name}] Failed to extract JSON-LD:`, error);
      return null;
    }
  }

  /**
   * Fetch a single job by its URL
   * For HTML scrapers like StepStone, we fetch the detail page and parse it
   * Supports both short URLs (/job/ID) and long URLs (/stellenangebote--...)
   */
  async fetchSingleJob(url: string, externalId?: string): Promise<JobListing | null> {
    if (!url) {
      console.warn(`[${this.name}] No URL provided for fetchSingleJob`);
      return null;
    }

    console.log(`[${this.name}] Fetching single job from URL: ${url}`);

    try {
      // Fetch follows redirects by default
      const response = await this.fetchWithRetry(url, {
        headers: this.getHeaders(),
      });

      if (!response.ok) {
        console.warn(`[${this.name}] Detail page returned status ${response.status}`);
        return null;
      }

      // Get the final URL after any redirects
      const finalUrl = response.url || url;
      console.log(`[${this.name}] Final URL after redirects: ${finalUrl}`);

      const html = await response.text();
      const $ = cheerio.load(html);

      // First, try to extract from JSON-LD schema (most reliable for full description)
      const jsonLdData = this.extractFromJsonLd(html);
      
      // Then, try __PRELOADED_STATE__
      const preloadedState = this.extractPreloadedState(html);
      const preloadedData = preloadedState ? this.extractJobFromPreloadedState(preloadedState) : null;

      // Remove all style and script tags for HTML parsing
      $('style, script').remove();

      // Get full description from HTML sections as fallback
      const htmlFullText = await this.getFullDescriptionFromPage($);

      // Extract title - prefer JSON-LD, then HTML
      let title = jsonLdData?.title || '';
      if (!title) {
        title = this.cleanText($('[data-at="header-job-title"]').first().text().trim());
      }
      if (!title) {
        title = this.cleanText($('h1').first().text().trim());
      }
      if (!title) {
        title = preloadedData?.title || '';
      }

      if (!title) {
        console.warn(`[${this.name}] Could not extract title from page`);
        return null;
      }

      // Extract company - prefer JSON-LD, then HTML
      let company = jsonLdData?.company || '';
      if (!company) {
        company = this.cleanText($('[data-at="metadata-company-name"]').first().text().trim());
      }
      if (!company) {
        company = this.cleanText($('[data-at="job-item-company-name"]').first().text().trim());
      }
      if (!company) {
        company = preloadedData?.company || '';
      }
      company = company || 'Unknown Company';

      // Extract location - prefer JSON-LD, then HTML
      let location = jsonLdData?.location || '';
      if (!location) {
        location = this.cleanText($('[data-at="metadata-location"]').first().text().trim());
      }
      if (!location) {
        location = this.cleanText($('[data-at="job-item-location"]').first().text().trim());
      }
      if (!location) {
        location = preloadedData?.location || '';
      }

      // Use full description from JSON-LD (best), then HTML sections, then preloaded state
      const fullText = jsonLdData?.description || htmlFullText || preloadedData?.fullText || '';

      // Extract job ID from URL
      const jobId = externalId || this.extractIdFromUrl(finalUrl) || this.extractIdFromUrl(url) || this.generateId(url);

      // Date from JSON-LD or current date
      const datePosted = jsonLdData?.datePosted || new Date().toISOString();

      console.log(`[${this.name}] Extracted: title="${title.substring(0, 50)}...", company="${company}", fullText=${fullText.length} chars`);

      return this.normalizeJob({
        externalId: jobId,
        title,
        company,
        location,
        datePosted,
        link: finalUrl,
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
   * Get full description from a loaded page (all sections)
   */
  private async getFullDescriptionFromPage($: cheerio.CheerioAPI): Promise<string | null> {
    // Remove all style and script tags first
    $('style, script').remove();

    // Collect all description sections
    const sections: string[] = [];

    // StepStone section selectors - covers all common job description sections
    const sectionSelectors = [
      '.at-section-text-introduction',      // Einleitung (Über Uns)
      '.at-section-text-description',       // Description/Aufgabe
      '.at-section-text-responsibilities',  // Responsibilities
      '.at-section-text-profile',           // Dein Profil
      '.at-section-text-qualifications',    // Qualifications
      '.at-section-text-benefits',          // Deine Benefits
      '.at-section-text-additionalInformation', // Additional info
      '[data-at="job-ad-description"]',
      '[data-at="job-ad-content"]',
      '[data-at="section-description"]',
      '[data-at="section-introduction"]',
      '[data-at="section-profile"]',
      '[data-at="section-benefits"]',
      '[class*="JobAdDescription"]',
      '[class*="job-ad-content"]',
    ];

    for (const selector of sectionSelectors) {
      const $section = $(selector);
      if ($section.length) {
        // Clean each section before extracting text
        $section.find('style, script, nav, header, footer').remove();
        const text = $section.text().trim();
        if (text && text.length > 50) {
          // Avoid duplicates
          const cleanedText = this.cleanText(text);
          if (!sections.some(s => s.includes(cleanedText.substring(0, 100)))) {
            sections.push(cleanedText);
          }
        }
      }
    }

    // If we found sections, join them
    if (sections.length > 0) {
      return sections.join('\n\n');
    }

    // Fallback: Try to get the main content area
    const mainSelectors = [
      'main article',
      '.job-ad-content',
      '[data-at="job-ad"]',
      'article[class*="listing"]',
      '.job-details-content',
    ];

    for (const selector of mainSelectors) {
      const $mainContent = $(selector);
      if ($mainContent.length) {
        $mainContent.find('style, script, nav, header, footer, .apply-button, [class*="Apply"]').remove();
        const mainText = $mainContent.text().trim();
        if (mainText && mainText.length > 200) {
          return this.cleanText(mainText);
        }
      }
    }

    // Final fallback: get any substantial text from article
    const $article = $('article');
    if ($article.length) {
      $article.find('style, script, nav, header, footer').remove();
      const articleText = $article.text().trim();
      if (articleText && articleText.length > 200) {
        return this.cleanText(articleText.substring(0, 10000));
      }
    }

    return null;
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
      if (titleMatch) title = this.cleanText(titleMatch[1]);

      // Look for company patterns
      const companyMatch = stateStr.match(/"(?:companyName|firma|employer)"\s*:\s*"([^"]+)"/);
      if (companyMatch) company = this.cleanText(companyMatch[1]);

      // Look for location patterns
      const locationMatch = stateStr.match(/"(?:location|arbeitsort|city)"\s*:\s*"([^"]+)"/);
      if (locationMatch) location = this.cleanText(locationMatch[1]);

      // Look for description
      const descMatch = stateStr.match(/"(?:description|stellenbeschreibung|textSnippet)"\s*:\s*"([^"]{50,})"/);
      if (descMatch) description = this.cleanText(descMatch[1].replace(/\\n/g, '\n').replace(/\\"/g, '"'));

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
