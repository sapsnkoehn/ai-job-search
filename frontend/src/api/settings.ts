/**
 * Settings API Client
 * Handles user settings and profile API calls
 */

import type {
  GetSettingsResponse,
  UpdateProfileRequest,
  UpdateProfileResponse,
  UpdateSettingsRequest,
  UpdateSettingsResponse,
} from '@/types';
import { apiClient } from './client';

/**
 * Get current user's settings
 */
export async function getSettings(): Promise<GetSettingsResponse> {
  return apiClient.get<GetSettingsResponse>('/settings');
}

/**
 * Update current user's settings
 */
export async function updateSettings(
  request: UpdateSettingsRequest
): Promise<UpdateSettingsResponse> {
  return apiClient.patch<UpdateSettingsResponse>('/settings', request);
}

/**
 * Update current user's profile
 */
export async function updateProfile(request: UpdateProfileRequest): Promise<UpdateProfileResponse> {
  return apiClient.patch<UpdateProfileResponse>('/auth/profile', request);
}
