/**
 * Base Scraper Class
 * Abstract base class that all scrapers extend
 */

import type { JobSource } from '../db/schema/listings';
import type {
  IScraper,
  JobListing,
  SalaryInfo,
  SalaryPeriod,
  ScraperConfig,
  ScraperError,
  ScraperResult,
  SearchParams,
} from './types';

/**
 * Abstract base class for all job scrapers
 * Provides common functionality like rate limiting, retries, and utilities
 */
export abstract class BaseScraper implements IScraper {
  protected config: ScraperConfig;
  protected lastRequestTime = 0;
  protected requestCount = 0;

  abstract readonly name: string;
  abstract readonly source: JobSource;

  constructor(config: ScraperConfig) {
    this.config = config;
  }

  /**
   * Check if the scraper has all required configuration
   */
  get isAvailable(): boolean {
    return !!this.config.baseUrl;
  }

  /**
   * Abstract method to search for jobs - must be implemented by subclasses
   */
  abstract search(params: SearchParams): Promise<ScraperResult>;

  // ============================================================================
  // Rate Limiting
  // ============================================================================

  /**
   * Respect rate limits by waiting between requests
   * Uses the configured rateLimit (requests per second)
   */
  protected async respectRateLimit(): Promise<void> {
    const minInterval = 1000 / this.config.rateLimit; // milliseconds between requests
    const now = Date.now();
    const timeSinceLastRequest = now - this.lastRequestTime;

    if (timeSinceLastRequest < minInterval) {
      const waitTime = minInterval - timeSinceLastRequest;
      await this.sleep(waitTime);
    }

    this.lastRequestTime = Date.now();
    this.requestCount++;
  }

  /**
   * Sleep for a specified duration
   */
  protected sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * Delay between page requests for rate limiting
   * Default delay is 1500ms (1.5 seconds)
   */
  protected async delayBetweenPages(delayMs = 1500): Promise<void> {
    console.log(`[${this.name}] Waiting ${delayMs}ms before next page...`);
    await this.sleep(delayMs);
  }

  /**
   * Get the effective max pages for a search
   * Uses search params maxPages if provided, otherwise falls back to config
   * Enforces minimum of 1 and maximum of 5 pages
   */
  protected getEffectiveMaxPages(paramsMaxPages?: number): number {
    const maxPages = paramsMaxPages ?? this.config.maxPages ?? 2;
    return Math.min(Math.max(maxPages, 1), 5);
  }

  // ============================================================================
  // Fetch with Retry
  // ============================================================================

  /**
   * Fetch with exponential backoff retry logic
   * @param url URL to fetch
   * @param options Fetch options
   * @returns Response object
   * @throws Error if all retries fail
   */
  protected async fetchWithRetry(url: string, options: RequestInit = {}): Promise<Response> {
    let lastError: Error | null = null;

    for (let attempt = 0; attempt < this.config.retryAttempts; attempt++) {
      // Add timeout using AbortController
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), this.config.timeout);

      try {
        // Respect rate limiting
        await this.respectRateLimit();

        const response = await fetch(url, {
          ...options,
          signal: controller.signal,
        });

        clearTimeout(timeoutId);

        // Handle rate limiting responses
        if (response.status === 429) {
          const retryAfter = response.headers.get('Retry-After');
          const waitTime = retryAfter
            ? Number.parseInt(retryAfter, 10) * 1000
            : this.getBackoffDelay(attempt);
          console.warn(`[${this.name}] Rate limited, waiting ${waitTime}ms`);
          await this.sleep(waitTime);
          continue;
        }

        // Handle server errors with retry
        if (response.status >= 500) {
          throw new Error(`Server error: ${response.status}`);
        }

        // Handle other client errors (4xx except 429) - don't retry
        if (response.status >= 400 && response.status < 500) {
          throw new Error(`Client error: ${response.status}`);
        }

        return response;
      } catch (error) {
        clearTimeout(timeoutId); // Always clear timeout on error
        lastError = error as Error;

        // Don't retry on client errors (4xx except 429 which is handled above)
        if (error instanceof Error && /^Client error: 4\d{2}$/.test(error.message)) {
          throw error;
        }

        // Log timeout errors specifically
        if (error instanceof Error && error.name === 'AbortError') {
          console.warn(`[${this.name}] Request timed out after ${this.config.timeout}ms`);
        }

        // Exponential backoff before retry
        if (attempt < this.config.retryAttempts - 1) {
          const delay = this.getBackoffDelay(attempt);
          console.warn(
            `[${this.name}] Retry ${attempt + 1}/${this.config.retryAttempts} after ${delay}ms`
          );
          await this.sleep(delay);
        }
      }
    }

    throw lastError || new Error('All retry attempts failed');
  }

  /**
   * Calculate exponential backoff delay
   */
  protected getBackoffDelay(attempt: number): number {
    const baseDelay = 1000; // 1 second
    const maxDelay = 30000; // 30 seconds
    const delay = Math.min(baseDelay * 2 ** attempt, maxDelay);
    // Add jitter
    return delay + Math.random() * 1000;
  }

  // ============================================================================
  // Text Utilities
  // ============================================================================

  /**
   * Clean and normalize text content
   * Removes extra whitespace, HTML entities, etc.
   */
  protected cleanText(text: string | null | undefined): string {
    if (!text) return '';

    return (
      text
        // Remove HTML tags first (before decoding entities that might create tag-like strings)
        .replace(/<[^>]*>/g, ' ')
        // Decode HTML entities
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&#x27;/g, "'")
        .replace(/&#x2F;/g, '/')
        // Normalize whitespace
        .replace(/\s+/g, ' ')
        .trim()
    );
  }

  /**
   * Truncate text to a maximum length, preserving whole words
   */
  protected truncateText(text: string, maxLength: number): string {
    if (text.length <= maxLength) return text;

    const suffix = '...';
    const targetLength = maxLength - suffix.length;

    if (targetLength <= 0) {
      return text.slice(0, maxLength - suffix.length) + suffix;
    }

    const truncated = text.slice(0, targetLength);
    const lastSpace = truncated.lastIndexOf(' ');

    return lastSpace > 0 ? truncated.slice(0, lastSpace) + suffix : truncated + suffix;
  }

  // ============================================================================
  // Salary Parsing
  // ============================================================================

  /**
   * Currency symbols and codes mapping
   */
  protected readonly currencyMap: Record<string, string> = {
    '€': 'EUR',
    $: 'USD',
    '£': 'GBP',
    CHF: 'CHF',
    EUR: 'EUR',
    USD: 'USD',
    GBP: 'GBP',
  };

  /**
   * Parse salary information from text
   * Handles various formats like:
   * - "€50,000 - €70,000"
   * - "$80k - $100k per year"
   * - "45000-55000 EUR"
   */
  protected parseSalary(text: string | null | undefined): SalaryInfo | undefined {
    if (!text) return undefined;

    const cleanedText = text.replace(/,/g, '').toLowerCase();

    // Detect currency
    let currency = 'EUR'; // Default to EUR for German job boards
    for (const [symbol, code] of Object.entries(this.currencyMap)) {
      if (text.includes(symbol)) {
        currency = code;
        break;
      }
    }

    // Detect period - check from longest to shortest to avoid false matches
    // e.g., "month" should not match "h" pattern
    let period: SalaryPeriod = 'yearly';
    if (/month|monat|monthly|monatlich/i.test(cleanedText)) {
      period = 'monthly';
    } else if (/week|woche|weekly|wöchentlich/i.test(cleanedText)) {
      period = 'weekly';
    } else if (/day|tag|daily|täglich/i.test(cleanedText)) {
      period = 'daily';
    } else if (/\bhour\b|\bstunde\b|\bhourly\b|\bh\b/i.test(cleanedText)) {
      period = 'hourly';
    }

    // Extract numbers
    // Handle "k" notation (e.g., "50k" = 50000)
    const withKExpanded = cleanedText.replace(/(\d+)k/g, (_, num) =>
      (Number.parseInt(num) * 1000).toString()
    );

    // Find all numbers
    const numbers = withKExpanded.match(/\d+(?:\.\d+)?/g);

    if (!numbers || numbers.length === 0) return undefined;

    const numericValues = numbers.map((n) => Number.parseFloat(n)).filter((n) => n > 0);

    if (numericValues.length === 0) return undefined;

    // Sort and get min/max
    numericValues.sort((a, b) => a - b);

    const result: SalaryInfo = {
      currency,
      period,
    };

    if (numericValues.length === 1) {
      // Single value - could be min or max, treat as min
      result.min = numericValues[0];
    } else {
      result.min = numericValues[0];
      result.max = numericValues[numericValues.length - 1];
    }

    return result;
  }

  /**
   * Format salary info as a display string
   */
  protected formatSalary(salary: SalaryInfo): string {
    const formatNumber = (n: number): string => {
      if (n >= 1000) {
        return `${Math.round(n / 1000)}k`;
      }
      return n.toString();
    };

    const currencySymbol =
      salary.currency === 'EUR'
        ? '€'
        : salary.currency === 'USD'
          ? '$'
          : salary.currency === 'GBP'
            ? '£'
            : salary.currency;

    let str = '';
    if (salary.min && salary.max) {
      str = `${currencySymbol}${formatNumber(salary.min)} - ${currencySymbol}${formatNumber(salary.max)}`;
    } else if (salary.min) {
      str = `${currencySymbol}${formatNumber(salary.min)}+`;
    } else if (salary.max) {
      str = `Up to ${currencySymbol}${formatNumber(salary.max)}`;
    }

    if (salary.period !== 'yearly') {
      str += ` per ${salary.period.replace('ly', '')}`;
    }

    return str;
  }

  // ============================================================================
  // Job Normalization
  // ============================================================================

  /**
   * Normalize a raw job listing to standard format
   */
  protected normalizeJob(raw: Partial<JobListing>): JobListing {
    return {
      externalId: raw.externalId || '',
      title: this.cleanText(raw.title) || 'Unknown Title',
      company: this.cleanText(raw.company) || 'Unknown Company',
      location: this.cleanText(raw.location) || '',
      datePosted: raw.datePosted || new Date().toISOString(),
      link: raw.link || '',
      snippet: this.truncateText(this.cleanText(raw.snippet), 500),
      fullText: raw.fullText ? this.cleanText(raw.fullText) : undefined,
      salary: raw.salary,
      source: this.source,
      isRemote: raw.isRemote ?? this.detectRemote(raw.title, raw.location),
      metadata: raw.metadata,
    };
  }

  /**
   * Detect if a job is remote based on title and location
   */
  protected detectRemote(title?: string, location?: string): boolean {
    const text = `${title || ''} ${location || ''}`.toLowerCase();
    const remotePatterns = [
      'remote',
      'work from home',
      'wfh',
      'home office',
      'homeoffice',
      'anywhere',
      'télétravail',
      'fernarbeit',
      '100% remote',
      'fully remote',
    ];

    return remotePatterns.some((pattern) => text.includes(pattern));
  }

  // ============================================================================
  // Error Handling
  // ============================================================================

  /**
   * Create a scraper error object
   */
  protected createError(
    code: string,
    message: string,
    page?: number,
    recoverable = true
  ): ScraperError {
    return {
      code,
      message,
      page,
      recoverable,
      timestamp: new Date(),
    };
  }

  /**
   * Create an empty result with error
   */
  protected emptyResult(error?: ScraperError, duration = 0): ScraperResult {
    return {
      jobs: [],
      totalFound: 0,
      pagesScraped: 0,
      errors: error ? [error] : [],
      duration,
      source: this.source,
    };
  }
}
