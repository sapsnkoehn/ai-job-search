import type { GetJobResponse, ListJobsQuery, ListJobsResponse } from '@/types';
import { apiClient } from './client';

/**
 * Fetch recent jobs with optional filters
 */
export async function fetchJobs(query?: ListJobsQuery): Promise<ListJobsResponse> {
  const params = new URLSearchParams();

  if (query?.status) {
    params.set('status', query.status);
  }
  if (query?.limit) {
    params.set('limit', query.limit.toString());
  }
  if (query?.since) {
    params.set('since', query.since);
  }

  const queryString = params.toString();
  const endpoint = queryString ? `/jobs?${queryString}` : '/jobs';

  return apiClient.get<ListJobsResponse>(endpoint);
}

/**
 * Fetch a single job by ID
 */
export async function fetchJob(id: string): Promise<GetJobResponse> {
  return apiClient.get<GetJobResponse>(`/jobs/${id}`);
}
