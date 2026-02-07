/**
 * Listings Validators
 * Zod schemas for validating job listing-related requests
 */

import { z } from 'zod';
import { jobSources, listingStatuses } from '../../db/schema/listings';

/**
 * List listings query schema
 * Supports filtering, pagination, and sorting
 */
export const listListingsQuerySchema = z.object({
  page: z.coerce.number().min(1).default(1),
  limit: z.coerce.number().min(1).max(1000).default(20),
  status: z.enum(listingStatuses).optional(),
  source: z.enum(jobSources).optional(),
  search: z.string().max(255).optional(),
  sortBy: z
    .enum(['createdAt', 'postedAt', 'relevanceScore', 'company', 'title', 'salaryMax'])
    .default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
  minScore: z.coerce.number().min(0).max(100).optional(),
  dateFrom: z.coerce.date().optional(),
  dateTo: z.coerce.date().optional(),
});

export type ListListingsQuery = z.infer<typeof listListingsQuerySchema>;

/**
 * Update listing schema
 * For updating status, notes, or relevance score
 */
export const updateListingSchema = z.object({
  status: z.enum(listingStatuses).optional(),
  notes: z.string().max(5000).nullable().optional(),
  relevanceScore: z.number().min(0).max(100).optional(),
});

export type UpdateListingInput = z.infer<typeof updateListingSchema>;

/**
 * Bulk update schema
 * For updating multiple listings at once
 */
export const bulkUpdateSchema = z.object({
  ids: z.array(z.string().min(1)).min(1).max(100),
  updates: z.object({
    status: z.enum(listingStatuses).optional(),
  }),
});

export type BulkUpdateInput = z.infer<typeof bulkUpdateSchema>;

/**
 * Bulk delete schema
 * For deleting multiple listings at once
 */
export const bulkDeleteSchema = z.object({
  ids: z.array(z.string().min(1)).min(1).max(100),
});

export type BulkDeleteInput = z.infer<typeof bulkDeleteSchema>;
