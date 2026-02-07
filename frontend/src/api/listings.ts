import type {
  BulkDeleteListingsRequest,
  BulkDeleteListingsResponse,
  BulkUpdateListingsRequest,
  BulkUpdateListingsResponse,
  DeleteListingResponse,
  GetListingResponse,
  ListListingsQuery,
  ListListingsResponse,
  Listing,
  ListingStatsResponse,
  UpdateListingRequest,
  UpdateListingResponse,
} from '@/types';
import { apiClient } from './client';

// Re-export types that consumers might need
export type { UpdateListingRequest as ListingUpdateData };
export type { BulkUpdateListingsRequest as BulkUpdateData };

// Response type for reclassify endpoint
export interface ReclassifyResponse {
  listing: Listing;
  classification: {
    score: number;
    matchReasons: string[];
    concerns: string[];
    suggestedTags: string[];
    summary: string;
    modelUsed: string;
  };
}

// Get paginated listings with filters
export async function getListings(params: ListListingsQuery = {}): Promise<ListListingsResponse> {
  const queryParams = new URLSearchParams();

  if (params.page) queryParams.set('page', params.page.toString());
  if (params.limit) queryParams.set('limit', params.limit.toString());
  if (params.status) queryParams.set('status', params.status);
  if (params.source) queryParams.set('source', params.source);
  if (params.search) queryParams.set('search', params.search);
  if (params.sortBy) queryParams.set('sortBy', params.sortBy);
  if (params.sortOrder) queryParams.set('sortOrder', params.sortOrder);
  if (params.minScore !== undefined) queryParams.set('minScore', params.minScore.toString());
  if (params.dateFrom) queryParams.set('dateFrom', params.dateFrom);
  if (params.dateTo) queryParams.set('dateTo', params.dateTo);

  const queryString = queryParams.toString();
  const endpoint = queryString ? `/listings?${queryString}` : '/listings';

  return apiClient.get<ListListingsResponse>(endpoint);
}

// Get single listing by ID
export async function getListing(id: string): Promise<GetListingResponse> {
  return apiClient.get<GetListingResponse>(`/listings/${id}`);
}

// Update a listing
export async function updateListing(
  id: string,
  data: UpdateListingRequest
): Promise<UpdateListingResponse> {
  return apiClient.patch<UpdateListingResponse>(`/listings/${id}`, data);
}

// Delete a listing
export async function deleteListing(id: string): Promise<DeleteListingResponse> {
  return apiClient.delete<DeleteListingResponse>(`/listings/${id}`);
}

// Bulk update listings
export async function bulkUpdate(
  data: BulkUpdateListingsRequest
): Promise<BulkUpdateListingsResponse> {
  return apiClient.post<BulkUpdateListingsResponse>('/listings/bulk-update', data);
}

// Bulk delete listings
export async function bulkDelete(ids: string[]): Promise<BulkDeleteListingsResponse> {
  const data: BulkDeleteListingsRequest = { ids };
  return apiClient.delete<BulkDeleteListingsResponse>('/listings/bulk', { body: data });
}

// Get dashboard stats
export async function getStats(): Promise<ListingStatsResponse> {
  return apiClient.get<ListingStatsResponse>('/listings/stats');
}

// Reclassify a single listing
export async function reclassifyListing(id: string): Promise<ReclassifyResponse> {
  return apiClient.post<ReclassifyResponse>(`/listings/${id}/reclassify`, {});
}

// Debug scrape response type
export interface DebugScrapeResponse {
  success: boolean;
  listing: {
    id: string;
    source: string;
    externalId: string | null;
    url: string | null;
  };
  debug: {
    parsed: unknown;
    stored: unknown;
    scraperAvailable: boolean;
    scraperName: string;
    fetchMethod: string;
    updated: boolean;
  };
}

// Debug scrape a listing (fetch raw data, optionally update)
export async function debugScrapeListing(
  id: string,
  options?: { update?: boolean }
): Promise<DebugScrapeResponse> {
  const params = new URLSearchParams();
  if (options?.update) {
    params.set('update', 'true');
  }
  const queryString = params.toString();
  const endpoint = queryString
    ? `/listings/${id}/debug-scrape?${queryString}`
    : `/listings/${id}/debug-scrape`;
  return apiClient.post<DebugScrapeResponse>(endpoint, {});
}

// Classification prompts preview response type
export interface ClassificationPromptsResponse {
  listing: {
    id: string;
    title: string;
    company: string;
  };
  prompts: {
    nano: {
      system: string;
      user: string;
    };
    full: {
      system: string;
      user: string;
    };
    models: {
      nano: string;
      full: string;
    };
    settings: {
      nanoThreshold: number;
      nanoMaxTokens: number;
      fullMaxTokens: number;
      temperature: number;
    };
  };
  hasPreferences: boolean;
  apiKeyConfigured: boolean;
}

// Classification stage debug info
export interface ClassificationStageDebug {
  stage: 'nano' | 'full';
  model: string;
  request: {
    systemPrompt: string;
    userPrompt: string;
    maxTokens: number;
    temperature?: number;
    responseFormat?: string;
  };
  rawResponse: {
    id: string;
    model: string;
    content: string;
    finishReason: string | null;
    usage: {
      prompt_tokens: number;
      completion_tokens: number;
      total_tokens: number;
    } | null;
  } | null;
  parsed: unknown;
  timeMs: number;
  error?: string;
}

// Debug reclassify response type
export interface DebugReclassifyResponse {
  listing: Listing;
  debug: {
    prompts: ClassificationPromptsResponse['prompts'];
    stages: ClassificationStageDebug[];
    parsed: {
      listingId: string;
      relevanceScore: number;
      matchReasons: string[];
      concerns: string[];
      suggestedTags: string[];
      summary: string;
      stage: 'nano' | 'full';
      nanoConfidence?: number;
      modelUsed: string;
    };
    totalTimeMs: number;
    error?: string;
  };
}

// Get classification prompts preview (without calling OpenAI)
export async function getClassificationPrompts(id: string): Promise<ClassificationPromptsResponse> {
  return apiClient.get<ClassificationPromptsResponse>(`/listings/${id}/debug-classification`);
}

// Run classification with full debug output
export async function debugReclassifyListing(id: string): Promise<DebugReclassifyResponse> {
  return apiClient.post<DebugReclassifyResponse>(`/listings/${id}/debug-reclassify`, {});
}
