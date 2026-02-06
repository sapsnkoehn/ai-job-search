/**
 * Unit Tests for BaseScraper
 * Tests for src/scrapers/base.ts
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JobSource } from '../../../src/db/schema/listings';
import { BaseScraper } from '../../../src/scrapers/base';
import type {
  JobListing,
  SalaryInfo,
  ScraperConfig,
  ScraperResult,
  SearchParams,
} from '../../../src/scrapers/types';

// ============================================================================
// Test Implementation of BaseScraper
// ============================================================================

class TestScraper extends BaseScraper {
  readonly name = 'test-scraper';
  readonly source: JobSource = 'manual';

  // Expose protected methods for testing
  public testCleanText(text: string | null | undefined): string {
    return this.cleanText(text);
  }

  public testTruncateText(text: string, maxLength: number): string {
    return this.truncateText(text, maxLength);
  }

  public testParseSalary(text: string | null | undefined): SalaryInfo | undefined {
    return this.parseSalary(text);
  }

  public testFormatSalary(salary: SalaryInfo): string {
    return this.formatSalary(salary);
  }

  public testDetectRemote(title?: string, location?: string): boolean {
    return this.detectRemote(title, location);
  }

  public testNormalizeJob(raw: Partial<JobListing>): JobListing {
    return this.normalizeJob(raw);
  }

  public testCreateError(code: string, message: string, page?: number, recoverable = true) {
    return this.createError(code, message, page, recoverable);
  }

  public testEmptyResult(error?: ReturnType<typeof this.createError>, duration = 0) {
    return this.emptyResult(error, duration);
  }

  public testGetBackoffDelay(attempt: number): number {
    return this.getBackoffDelay(attempt);
  }

  public async testRespectRateLimit(): Promise<void> {
    return this.respectRateLimit();
  }

  public getLastRequestTime(): number {
    return this.lastRequestTime;
  }

  public getRequestCount(): number {
    return this.requestCount;
  }

  // Required abstract method
  async search(_params: SearchParams): Promise<ScraperResult> {
    return this.emptyResult();
  }
}

// ============================================================================
// Test Suite
// ============================================================================

describe('BaseScraper', () => {
  let scraper: TestScraper;
  const defaultConfig: ScraperConfig = {
    name: 'test-scraper',
    maxPages: 5,
    rateLimit: 2, // 2 requests per second
    retryAttempts: 3,
    timeout: 10000,
    baseUrl: 'https://api.test.com',
  };

  beforeEach(() => {
    scraper = new TestScraper(defaultConfig);
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // ============================================================================
  // isAvailable
  // ============================================================================
  describe('isAvailable', () => {
    it('should return true when baseUrl is configured', () => {
      expect(scraper.isAvailable).toBe(true);
    });

    it('should return false when baseUrl is empty', () => {
      const noBaseUrlScraper = new TestScraper({
        ...defaultConfig,
        baseUrl: '',
      });
      expect(noBaseUrlScraper.isAvailable).toBe(false);
    });
  });

  // ============================================================================
  // cleanText
  // ============================================================================
  describe('cleanText', () => {
    it('should handle null input', () => {
      expect(scraper.testCleanText(null)).toBe('');
    });

    it('should handle undefined input', () => {
      expect(scraper.testCleanText(undefined)).toBe('');
    });

    it('should handle empty string', () => {
      expect(scraper.testCleanText('')).toBe('');
    });

    it('should decode HTML entities', () => {
      expect(scraper.testCleanText('Hello&nbsp;World')).toBe('Hello World');
      expect(scraper.testCleanText('A&amp;B')).toBe('A&B');
      expect(scraper.testCleanText('&lt;tag&gt;')).toBe('<tag>');
      expect(scraper.testCleanText('&quot;quoted&quot;')).toBe('"quoted"');
      expect(scraper.testCleanText('It&#39;s')).toBe("It's");
    });

    it('should remove HTML tags', () => {
      expect(scraper.testCleanText('<p>Hello</p>')).toBe('Hello');
      expect(scraper.testCleanText('<div><span>Nested</span></div>')).toBe('Nested');
    });

    it('should normalize whitespace', () => {
      expect(scraper.testCleanText('Hello    World')).toBe('Hello World');
      expect(scraper.testCleanText('  trimmed  ')).toBe('trimmed');
      expect(scraper.testCleanText('line1\n\nline2')).toBe('line1 line2');
    });

    it('should handle complex HTML content', () => {
      const html = `
        <div class="job">
          <h1>Software&nbsp;Engineer</h1>
          <p>Join our team &amp; grow!</p>
        </div>
      `;
      expect(scraper.testCleanText(html)).toBe('Software Engineer Join our team & grow!');
    });
  });

  // ============================================================================
  // truncateText
  // ============================================================================
  describe('truncateText', () => {
    it('should not truncate short text', () => {
      expect(scraper.testTruncateText('Hello', 10)).toBe('Hello');
    });

    it('should truncate at word boundary', () => {
      const result = scraper.testTruncateText('Hello World Test', 12);
      expect(result).toBe('Hello...');
    });

    it('should handle text with no spaces', () => {
      const result = scraper.testTruncateText('HelloWorldTest', 10);
      // Truncates to 10 chars total including '...' suffix (7 chars + 3 for ellipsis)
      expect(result).toBe('HelloWo...');
    });

    it('should handle exact length', () => {
      expect(scraper.testTruncateText('Hello', 5)).toBe('Hello');
    });

    it('should handle very short max length', () => {
      const result = scraper.testTruncateText('Hello World', 5);
      // When truncated, it tries to find last space
      expect(result).toBe('He...');
    });
  });

  // ============================================================================
  // parseSalary
  // ============================================================================
  describe('parseSalary', () => {
    it('should return undefined for null input', () => {
      expect(scraper.testParseSalary(null)).toBeUndefined();
    });

    it('should return undefined for undefined input', () => {
      expect(scraper.testParseSalary(undefined)).toBeUndefined();
    });

    it('should return undefined for empty string', () => {
      expect(scraper.testParseSalary('')).toBeUndefined();
    });

    it('should parse EUR salary range', () => {
      const result = scraper.testParseSalary('€50,000 - €70,000');
      expect(result).toEqual({
        min: 50000,
        max: 70000,
        currency: 'EUR',
        period: 'yearly',
      });
    });

    it('should parse USD salary range', () => {
      const result = scraper.testParseSalary('$80,000 - $100,000');
      expect(result).toEqual({
        min: 80000,
        max: 100000,
        currency: 'USD',
        period: 'yearly',
      });
    });

    it('should parse GBP salary', () => {
      const result = scraper.testParseSalary('£60,000');
      expect(result).toEqual({
        min: 60000,
        currency: 'GBP',
        period: 'yearly',
      });
    });

    it('should handle "k" notation', () => {
      const result = scraper.testParseSalary('€50k - €70k');
      expect(result).toEqual({
        min: 50000,
        max: 70000,
        currency: 'EUR',
        period: 'yearly',
      });
    });

    it('should detect hourly rate', () => {
      const result = scraper.testParseSalary('€30 per hour');
      expect(result?.period).toBe('hourly');
      expect(result?.min).toBe(30);
    });

    it('should detect monthly salary', () => {
      const result = scraper.testParseSalary('€5000 per month');
      expect(result?.period).toBe('monthly');
      expect(result?.min).toBe(5000);
    });

    it('should detect weekly salary', () => {
      const result = scraper.testParseSalary('€1000 weekly');
      expect(result?.period).toBe('weekly');
      expect(result?.min).toBe(1000);
    });

    it('should detect daily rate', () => {
      const result = scraper.testParseSalary('€500 per day');
      expect(result?.period).toBe('daily');
      expect(result?.min).toBe(500);
    });

    it('should handle German keywords', () => {
      const hourly = scraper.testParseSalary('€30 pro Stunde');
      expect(hourly?.period).toBe('hourly');

      const monthly = scraper.testParseSalary('€5000 monatlich');
      expect(monthly?.period).toBe('monthly');
    });

    it('should return undefined for text with no numbers', () => {
      expect(scraper.testParseSalary('Competitive salary')).toBeUndefined();
    });
  });

  // ============================================================================
  // formatSalary
  // ============================================================================
  describe('formatSalary', () => {
    it('should format salary range', () => {
      const salary: SalaryInfo = {
        min: 50000,
        max: 70000,
        currency: 'EUR',
        period: 'yearly',
      };
      expect(scraper.testFormatSalary(salary)).toBe('€50k - €70k');
    });

    it('should format minimum only', () => {
      const salary: SalaryInfo = {
        min: 60000,
        currency: 'EUR',
        period: 'yearly',
      };
      expect(scraper.testFormatSalary(salary)).toBe('€60k+');
    });

    it('should format maximum only', () => {
      const salary: SalaryInfo = {
        max: 80000,
        currency: 'EUR',
        period: 'yearly',
      };
      expect(scraper.testFormatSalary(salary)).toBe('Up to €80k');
    });

    it('should add period suffix for non-yearly', () => {
      const hourly: SalaryInfo = {
        min: 30,
        max: 50,
        currency: 'EUR',
        period: 'hourly',
      };
      expect(scraper.testFormatSalary(hourly)).toBe('€30 - €50 per hour');
    });

    it('should format USD correctly', () => {
      const salary: SalaryInfo = {
        min: 100000,
        max: 150000,
        currency: 'USD',
        period: 'yearly',
      };
      expect(scraper.testFormatSalary(salary)).toBe('$100k - $150k');
    });

    it('should format GBP correctly', () => {
      const salary: SalaryInfo = {
        min: 75000,
        currency: 'GBP',
        period: 'yearly',
      };
      expect(scraper.testFormatSalary(salary)).toBe('£75k+');
    });

    it('should handle unknown currency', () => {
      const salary: SalaryInfo = {
        min: 50000,
        currency: 'CHF',
        period: 'yearly',
      };
      expect(scraper.testFormatSalary(salary)).toBe('CHF50k+');
    });
  });

  // ============================================================================
  // detectRemote
  // ============================================================================
  describe('detectRemote', () => {
    it('should detect "remote" in title', () => {
      expect(scraper.testDetectRemote('Remote Software Engineer')).toBe(true);
    });

    it('should detect "remote" in location', () => {
      expect(scraper.testDetectRemote('Software Engineer', 'Remote')).toBe(true);
    });

    it('should detect "work from home"', () => {
      expect(scraper.testDetectRemote('Engineer - Work From Home')).toBe(true);
    });

    it('should detect "home office"', () => {
      expect(scraper.testDetectRemote(undefined, 'Home Office / Berlin')).toBe(true);
    });

    it('should detect "homeoffice" (German)', () => {
      expect(scraper.testDetectRemote('Developer', 'Homeoffice')).toBe(true);
    });

    it('should detect "100% remote"', () => {
      expect(scraper.testDetectRemote('100% Remote Developer')).toBe(true);
    });

    it('should detect "fully remote"', () => {
      expect(scraper.testDetectRemote('Fully Remote Position')).toBe(true);
    });

    it('should detect "anywhere"', () => {
      expect(scraper.testDetectRemote('Developer', 'Anywhere')).toBe(true);
    });

    it('should return false for non-remote jobs', () => {
      expect(scraper.testDetectRemote('Software Engineer', 'Berlin, Germany')).toBe(false);
    });

    it('should handle undefined inputs', () => {
      expect(scraper.testDetectRemote()).toBe(false);
    });

    it('should be case insensitive', () => {
      expect(scraper.testDetectRemote('REMOTE Engineer')).toBe(true);
      expect(scraper.testDetectRemote('engineer', 'WORK FROM HOME')).toBe(true);
    });
  });

  // ============================================================================
  // normalizeJob
  // ============================================================================
  describe('normalizeJob', () => {
    it('should normalize a complete job listing', () => {
      const raw: Partial<JobListing> = {
        externalId: 'ext-123',
        title: '  <b>Software Engineer</b>  ',
        company: 'Test&nbsp;Company',
        location: 'Berlin',
        datePosted: '2024-01-15',
        link: 'https://example.com/job',
        snippet: 'Great opportunity',
      };

      const normalized = scraper.testNormalizeJob(raw);

      expect(normalized.externalId).toBe('ext-123');
      expect(normalized.title).toBe('Software Engineer');
      expect(normalized.company).toBe('Test Company');
      expect(normalized.source).toBe('manual');
    });

    it('should provide defaults for missing fields', () => {
      const normalized = scraper.testNormalizeJob({});

      expect(normalized.externalId).toBe('');
      expect(normalized.title).toBe('Unknown Title');
      expect(normalized.company).toBe('Unknown Company');
      expect(normalized.location).toBe('');
      expect(normalized.link).toBe('');
    });

    it('should truncate long snippets', () => {
      const longText = 'A'.repeat(600);
      const normalized = scraper.testNormalizeJob({ snippet: longText });

      expect(normalized.snippet.length).toBeLessThanOrEqual(503); // 500 + '...'
    });

    it('should detect remote status', () => {
      const remoteJob = scraper.testNormalizeJob({
        title: 'Remote Developer',
        location: 'Anywhere',
      });

      expect(remoteJob.isRemote).toBe(true);
    });

    it('should preserve explicit remote status', () => {
      const job = scraper.testNormalizeJob({
        title: 'Developer',
        location: 'Berlin',
        isRemote: true,
      });

      expect(job.isRemote).toBe(true);
    });
  });

  // ============================================================================
  // createError
  // ============================================================================
  describe('createError', () => {
    it('should create error object with all fields', () => {
      vi.useRealTimers();
      const error = scraper.testCreateError('TIMEOUT', 'Request timed out', 2, false);

      expect(error.code).toBe('TIMEOUT');
      expect(error.message).toBe('Request timed out');
      expect(error.page).toBe(2);
      expect(error.recoverable).toBe(false);
      expect(error.timestamp).toBeInstanceOf(Date);
    });

    it('should default to recoverable true', () => {
      const error = scraper.testCreateError('RATE_LIMIT', 'Too many requests');

      expect(error.recoverable).toBe(true);
    });
  });

  // ============================================================================
  // emptyResult
  // ============================================================================
  describe('emptyResult', () => {
    it('should create empty result without error', () => {
      const result = scraper.testEmptyResult();

      expect(result.jobs).toEqual([]);
      expect(result.totalFound).toBe(0);
      expect(result.pagesScraped).toBe(0);
      expect(result.errors).toEqual([]);
      expect(result.source).toBe('manual');
    });

    it('should create empty result with error', () => {
      const error = scraper.testCreateError('ERROR', 'Something failed');
      const result = scraper.testEmptyResult(error, 1500);

      expect(result.errors).toHaveLength(1);
      expect(result.errors[0].code).toBe('ERROR');
      expect(result.duration).toBe(1500);
    });
  });

  // ============================================================================
  // getBackoffDelay
  // ============================================================================
  describe('getBackoffDelay', () => {
    it('should return exponential delays', () => {
      vi.useRealTimers();

      // Base delay is 1000ms
      const delay0 = scraper.testGetBackoffDelay(0);
      const delay1 = scraper.testGetBackoffDelay(1);
      const delay2 = scraper.testGetBackoffDelay(2);

      // Attempt 0: 1000 + jitter
      expect(delay0).toBeGreaterThanOrEqual(1000);
      expect(delay0).toBeLessThan(2000);

      // Attempt 1: 2000 + jitter
      expect(delay1).toBeGreaterThanOrEqual(2000);
      expect(delay1).toBeLessThan(3000);

      // Attempt 2: 4000 + jitter
      expect(delay2).toBeGreaterThanOrEqual(4000);
      expect(delay2).toBeLessThan(5000);
    });

    it('should cap at max delay', () => {
      vi.useRealTimers();

      // Very high attempt number
      const delay = scraper.testGetBackoffDelay(20);

      // Should be capped at 30000 + jitter
      expect(delay).toBeGreaterThanOrEqual(30000);
      expect(delay).toBeLessThan(31000);
    });
  });

  // ============================================================================
  // Rate Limiting
  // ============================================================================
  describe('respectRateLimit', () => {
    it('should track request count', async () => {
      vi.useRealTimers();

      expect(scraper.getRequestCount()).toBe(0);

      await scraper.testRespectRateLimit();
      expect(scraper.getRequestCount()).toBe(1);

      await scraper.testRespectRateLimit();
      expect(scraper.getRequestCount()).toBe(2);
    });

    it('should update last request time', async () => {
      vi.useRealTimers();

      const beforeTime = Date.now();
      await scraper.testRespectRateLimit();
      const afterTime = scraper.getLastRequestTime();

      expect(afterTime).toBeGreaterThanOrEqual(beforeTime);
    });
  });
});
