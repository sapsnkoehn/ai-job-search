/**
 * Scraper Type Definitions
 * Types used across all job scrapers
 */

import type { JobSource } from '../db/schema/listings';

// ============================================================================
// Configuration Types
// ============================================================================

/**
 * Configuration for a job scraper
 */
export interface ScraperConfig {
  /** Unique name identifier for the scraper */
  name: string;
  /** Maximum number of pages to scrape per search */
  maxPages: number;
  /** Rate limit in requests per second */
  rateLimit: number;
  /** Number of retry attempts on failure */
  retryAttempts: number;
  /** Request timeout in milliseconds */
  timeout: number;
  /** API key (if required) */
  apiKey?: string;
  /** API secret/app ID (if required) */
  apiSecret?: string;
  /** Base URL for the API or website */
  baseUrl: string;
}

// ============================================================================
// Job Listing Types
// ============================================================================

/**
 * Salary period options
 */
export type SalaryPeriod = 'hourly' | 'daily' | 'weekly' | 'monthly' | 'yearly';

/**
 * Salary information extracted from a job listing
 */
export interface SalaryInfo {
  /** Minimum salary amount */
  min?: number;
  /** Maximum salary amount */
  max?: number;
  /** Currency code (e.g., EUR, USD) */
  currency: string;
  /** Pay period */
  period: SalaryPeriod;
}

/**
 * A job listing as returned by a scraper
 * This is the raw format before normalization to database schema
 */
export interface JobListing {
  /** External ID from the source */
  externalId: string;
  /** Job title */
  title: string;
  /** Company name */
  company: string;
  /** Job location */
  location: string;
  /** Date when the job was posted (ISO string) */
  datePosted: string;
  /** URL link to the full job posting */
  link: string;
  /** Short description or snippet */
  snippet: string;
  /** Full job description text (if available) */
  fullText?: string;
  /** Salary information */
  salary?: SalaryInfo;
  /** Source of the listing */
  source: JobSource;
  /** Whether the job is remote */
  isRemote?: boolean;
  /** Additional metadata from the source */
  metadata?: Record<string, unknown>;
}

// ============================================================================
// Search Types
// ============================================================================

/**
 * Parameters for a job search
 */
export interface SearchParams {
  /** Search keywords */
  keywords: string;
  /** Location to search in */
  location?: string;
  /** Search radius in kilometers */
  radius?: number;
  /** Filter for remote jobs */
  remote?: boolean;
  /** Maximum age of listings in days */
  maxAge?: number;
  /** Page number for pagination */
  page?: number;
  /** Results per page */
  resultsPerPage?: number;
  /** Maximum pages to fetch per source (default: 2, max: 5) */
  maxPages?: number;
}

// ============================================================================
// Result Types
// ============================================================================

/**
 * Error that occurred during scraping
 */
export interface ScraperError {
  /** Error code or type */
  code: string;
  /** Human-readable error message */
  message: string;
  /** Which page the error occurred on (if applicable) */
  page?: number;
  /** Whether the error is recoverable */
  recoverable: boolean;
  /** Timestamp when error occurred */
  timestamp: Date;
}

/**
 * Result from a scraper run
 */
export interface ScraperResult {
  /** List of job listings found */
  jobs: JobListing[];
  /** Total number of jobs found (may exceed jobs.length due to pagination limits) */
  totalFound: number;
  /** Number of pages that were scraped */
  pagesScraped: number;
  /** Errors that occurred during scraping */
  errors: ScraperError[];
  /** Total duration of scraping in milliseconds */
  duration: number;
  /** Source of the results */
  source: JobSource;
}

/**
 * Combined results from multiple scrapers
 */
export interface AggregatedResult {
  /** All jobs from all sources (deduplicated) */
  jobs: JobListing[];
  /** Total jobs found across all sources */
  totalFound: number;
  /** Results broken down by source */
  bySource: Record<JobSource, ScraperResult>;
  /** Total duration in milliseconds */
  duration: number;
  /** Number of duplicates removed */
  duplicatesRemoved: number;
}

// ============================================================================
// Scraper Interface
// ============================================================================

/**
 * Interface that all scrapers must implement
 */
export interface IScraper {
  /** Name of the scraper */
  readonly name: string;
  /** Source identifier */
  readonly source: JobSource;
  /** Whether the scraper is available (has required config) */
  readonly isAvailable: boolean;

  /**
   * Search for jobs
   * @param params Search parameters
   * @returns Scraper result with jobs found
   */
  search(params: SearchParams): Promise<ScraperResult>;

  /**
   * Get details for a specific job by external ID
   * @param jobId External job ID
   * @returns Job listing or null if not found
   */
  getJobDetails?(jobId: string): Promise<JobListing | null>;

  /**
   * Fetch a single job by its URL (for refreshing/debugging)
   * @param url The job listing URL
   * @param externalId Optional external ID to help identify the job
   * @returns Job listing or null if not found
   */
  fetchSingleJob?(url: string, externalId?: string): Promise<JobListing | null>;
}

/**
 * Type of scraper
 */
export type ScraperType = 'adzuna' | 'arbeitsagentur' | 'careerjet' | 'stepstone';
