/**
 * Saved Searches Validators
 * Zod schemas for validating saved search-related requests
 */

import { z } from 'zod';
import { jobSources } from '../../db/schema/listings';
import { scheduleOptions } from '../../db/schema/saved-searches';

/**
 * Search parameters schema
 * Defines the structure of search criteria
 */
export const searchParamsSchema = z.object({
  keywords: z.string().min(1).max(500),
  location: z.string().max(255).optional(),
  radius: z.number().min(0).max(500).optional(), // in km
  remote: z.boolean().optional(),
  salaryMin: z.number().min(0).optional(),
  salaryMax: z.number().min(0).optional(),
  employmentType: z
    .enum(['full-time', 'part-time', 'contract', 'freelance', 'internship', 'temporary'])
    .optional(),
  experienceLevel: z.enum(['entry', 'junior', 'mid', 'senior', 'lead', 'executive']).optional(),
});

export type SearchParams = z.infer<typeof searchParamsSchema>;

/**
 * Create saved search schema
 */
export const createSearchSchema = z.object({
  name: z.string().min(1, 'Name is required').max(100, 'Name must be less than 100 characters'),
  description: z.string().max(500).optional(),
  searchParams: searchParamsSchema,
  sources: z
    .array(z.enum(jobSources))
    .min(1, 'At least one source is required')
    .max(jobSources.length),
  schedule: z.enum(scheduleOptions).default('daily'),
  isActive: z.boolean().default(true),
  notifyOnResults: z.boolean().default(true),
  minRelevanceScore: z.number().min(0).max(100).default(0),
});

export type CreateSearchInput = z.infer<typeof createSearchSchema>;

/**
 * Update saved search schema
 * All fields are optional for partial updates
 */
export const updateSearchSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  description: z.string().max(500).nullable().optional(),
  searchParams: searchParamsSchema.optional(),
  sources: z.array(z.enum(jobSources)).min(1).max(jobSources.length).optional(),
  schedule: z.enum(scheduleOptions).optional(),
  isActive: z.boolean().optional(),
  notifyOnResults: z.boolean().optional(),
  minRelevanceScore: z.number().min(0).max(100).optional(),
});

export type UpdateSearchInput = z.infer<typeof updateSearchSchema>;
