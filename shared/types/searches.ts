/**
 * Shared Search Types
 * Saved search-related types used by both frontend and backend
 */

import type { EmploymentType, ExperienceLevel, JobSource, Listing } from './listings';

// ============================================================================
// Enums
// ============================================================================

/**
 * Schedule options for saved searches
 */
export const SCHEDULE_OPTIONS = ['hourly', 'daily', 'weekly', 'manual'] as const;
export type ScheduleOption = (typeof SCHEDULE_OPTIONS)[number];

// ============================================================================
// Search Parameters
// ============================================================================

/**
 * Search parameters structure (keywords, location, filters)
 */
export interface SearchParams {
  keywords: string;
  location?: string;
  radius?: number; // in km
  remote?: boolean;
  salaryMin?: number;
  salaryMax?: number;
  employmentType?: EmploymentType;
  experienceLevel?: ExperienceLevel;
  maxPages?: number; // Default 2, max pages to fetch per source
}

// ============================================================================
// Saved Search Entity
// ============================================================================

/**
 * Saved search entity
 */
export interface SavedSearch {
  id: string;
  userId: string;
  name: string;
  description: string | null;
  searchParams: SearchParams | null;
  sources: JobSource[] | null;
  isActive: boolean;
  schedule: ScheduleOption;
  lastRunAt: string | null; // ISO date string
  nextRunAt: string | null; // ISO date string
  lastResultCount: number | null;
  notifyOnResults: boolean;
  minRelevanceScore: number | null;
  runCount: number;
  totalResults: number;
  createdAt: string; // ISO date string
  updatedAt: string; // ISO date string
}

// ============================================================================
// Request/Response Types
// ============================================================================

/**
 * List searches response
 */
export interface ListSearchesResponse {
  searches: SavedSearch[];
}

/**
 * Get single search response
 */
export interface GetSearchResponse {
  search: SavedSearch;
}

/**
 * Create search request
 */
export interface CreateSearchRequest {
  name: string;
  description?: string;
  searchParams: SearchParams;
  sources: JobSource[];
  schedule?: ScheduleOption;
  isActive?: boolean;
  notifyOnResults?: boolean;
  minRelevanceScore?: number;
}

/**
 * Create search response
 */
export interface CreateSearchResponse {
  search: SavedSearch;
}

/**
 * Update search request
 */
export interface UpdateSearchRequest {
  name?: string;
  description?: string | null;
  searchParams?: SearchParams;
  sources?: JobSource[];
  schedule?: ScheduleOption;
  isActive?: boolean;
  notifyOnResults?: boolean;
  minRelevanceScore?: number;
}

/**
 * Update search response
 */
export interface UpdateSearchResponse {
  search: SavedSearch;
}

/**
 * Delete search response
 */
export interface DeleteSearchResponse {
  message: string;
}

/**
 * Run search response
 */
export interface RunSearchResponse {
  message: string;
  jobId: string;
  search: {
    id: string;
    name: string;
    searchParams: SearchParams | null;
    sources: JobSource[] | null;
  };
}

/**
 * Run search result (when job completes, future use)
 */
export interface RunSearchResult {
  search: SavedSearch;
  listings: Listing[];
  newCount: number;
}
