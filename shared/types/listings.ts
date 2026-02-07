/**
 * Shared Listing Types
 * Job listing-related types used by both frontend and backend
 */

import type { PaginationMeta } from './api';

// ============================================================================
// Enums
// ============================================================================

/**
 * Job source enum values (where the listing came from)
 * Note: Only include implemented scrapers here
 * - adzuna: REST API (requires API key)
 * - arbeitsagentur: German Employment Agency API (no key required)
 * - careerjet: HTML scraping (no key required)
 * - stepstone: HTML scraping (no key required)
 * - manual: User-added listings
 */
export const JOB_SOURCES = [
  'adzuna',
  'arbeitsagentur',
  'careerjet',
  'stepstone',
  'manual',
] as const;
export type JobSource = (typeof JOB_SOURCES)[number];

/**
 * Scraper sources - JOB_SOURCES without 'manual'
 * Used for saved searches where only scraper sources are valid
 */
export const SCRAPER_SOURCES = [
  'adzuna',
  'arbeitsagentur',
  'careerjet',
  'stepstone',
] as const;
export type ScraperSource = (typeof SCRAPER_SOURCES)[number];

/**
 * Listing status enum values (user's tracking status)
 */
export const LISTING_STATUSES = [
  'new',
  'viewed',
  'saved',
  'applied',
  'rejected',
  'archived',
] as const;
export type ListingStatus = (typeof LISTING_STATUSES)[number];

/**
 * Employment type enum values
 */
export const EMPLOYMENT_TYPES = [
  'full-time',
  'part-time',
  'contract',
  'freelance',
  'internship',
  'temporary',
] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];

/**
 * Experience level enum values
 */
export const EXPERIENCE_LEVELS = ['entry', 'junior', 'mid', 'senior', 'lead', 'executive'] as const;
export type ExperienceLevel = (typeof EXPERIENCE_LEVELS)[number];

// ============================================================================
// Listing Entity
// ============================================================================

/**
 * Job listing entity
 */
export interface Listing {
  id: string;
  userId: string;
  title: string;
  company: string;
  location: string | null;
  salary: string | null;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  description: string | null; // Short snippet/summary
  fullText: string | null; // Full job description (when available)
  url: string | null;
  source: JobSource;
  externalId: string | null;
  status: ListingStatus;
  isRemote: boolean | null;
  employmentType: EmploymentType | null;
  experienceLevel: ExperienceLevel | null;
  relevanceScore: number | null;
  aiSummary: string | null;
  matchReasons: string[] | null;
  concerns: string[] | null;
  notes: string | null;
  postedAt: string | null; // ISO date string
  expiresAt: string | null; // ISO date string
  scrapedAt: string | null; // ISO date string
  createdAt: string; // ISO date string
  updatedAt: string; // ISO date string
}

// ============================================================================
// Request/Response Types
// ============================================================================

/**
 * Listing filters for list query
 */
export interface ListListingsQuery {
  page?: number;
  limit?: number;
  status?: ListingStatus;
  source?: JobSource;
  search?: string;
  sortBy?: 'createdAt' | 'postedAt' | 'relevanceScore' | 'company' | 'title' | 'salaryMax';
  sortOrder?: 'asc' | 'desc';
  minScore?: number;
  dateFrom?: string;
  dateTo?: string;
}

/**
 * Status counts for quick stats
 */
export interface ListingStatusStats {
  new: number;
  saved: number;
  applied: number;
}

/**
 * List listings response
 */
export interface ListListingsResponse {
  listings: Listing[];
  pagination: PaginationMeta;
  stats: ListingStatusStats;
}

/**
 * Get single listing response
 */
export interface GetListingResponse {
  listing: Listing;
}

/**
 * Update listing request
 */
export interface UpdateListingRequest {
  status?: ListingStatus;
  notes?: string | null;
  relevanceScore?: number;
}

/**
 * Update listing response
 */
export interface UpdateListingResponse {
  listing: Listing;
}

/**
 * Delete listing response
 */
export interface DeleteListingResponse {
  message: string;
}

/**
 * Bulk update request
 */
export interface BulkUpdateListingsRequest {
  ids: string[];
  updates: {
    status?: ListingStatus;
  };
}

/**
 * Bulk update response
 */
export interface BulkUpdateListingsResponse {
  updated: number;
}

/**
 * Bulk delete request
 */
export interface BulkDeleteListingsRequest {
  ids: string[];
}

/**
 * Bulk delete response
 */
export interface BulkDeleteListingsResponse {
  deleted: number;
}

/**
 * Listing stats response
 */
export interface ListingStatsResponse {
  total: number;
  byStatus: Record<string, number>;
  bySource: Record<string, number>;
  avgScore: number | null;
}
