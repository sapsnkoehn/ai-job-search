import type {
  BulkDeleteListingsRequest,
  BulkDeleteListingsResponse,
  BulkUpdateListingsRequest,
  BulkUpdateListingsResponse,
  DeleteListingResponse,
  GetListingResponse,
  ListListingsQuery,
  ListListingsResponse,
  ListingStatsResponse,
  UpdateListingRequest,
  UpdateListingResponse,
  Listing,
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
