import type {
  CreateSearchRequest,
  CreateSearchResponse,
  DeleteSearchResponse,
  GetSearchResponse,
  ListSearchesResponse,
  RunSearchResponse,
  UpdateSearchRequest,
  UpdateSearchResponse,
} from '@/types';
import { apiClient } from './client';

// Re-export types for consumers
export type { UpdateSearchRequest as UpdateSearchData };
export type { RunSearchResponse as RunSearchResult };

// Get all saved searches
export async function getSearches(): Promise<ListSearchesResponse> {
  return apiClient.get<ListSearchesResponse>('/searches');
}

// Create a new saved search
export async function createSearch(data: CreateSearchRequest): Promise<CreateSearchResponse> {
  return apiClient.post<CreateSearchResponse>('/searches', data);
}

// Get a single saved search
export async function getSearch(id: string): Promise<GetSearchResponse> {
  return apiClient.get<GetSearchResponse>(`/searches/${id}`);
}

// Update a saved search (uses PUT as per backend)
export async function updateSearch(
  id: string,
  data: UpdateSearchRequest
): Promise<UpdateSearchResponse> {
  return apiClient.put<UpdateSearchResponse>(`/searches/${id}`, data);
}

// Delete a saved search
export async function deleteSearch(id: string): Promise<DeleteSearchResponse> {
  return apiClient.delete<DeleteSearchResponse>(`/searches/${id}`);
}

// Run a saved search (execute the search and import new listings)
export async function runSearch(id: string): Promise<RunSearchResponse> {
  return apiClient.post<RunSearchResponse>(`/searches/${id}/run`, {});
}
