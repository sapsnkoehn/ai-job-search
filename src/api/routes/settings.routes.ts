/**
 * Settings Routes
 * Handles user settings/preferences management
 */

import { zValidator } from '@hono/zod-validator';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { db } from '../../db';
import {
  notificationFrequencies,
  remotePreferences,
  themePreferences,
  userPreferences,
} from '../../db/schema';
import { type AuthVariables, authMiddleware } from '../../middleware/auth';

/**
 * Settings router
 * All routes are mounted at /api/settings
 */
const settingsRoutes = new Hono<{ Variables: AuthVariables }>();

// Apply auth middleware to all routes
settingsRoutes.use('*', authMiddleware);

/**
 * Settings validation schema
 */
const updateSettingsSchema = z.object({
  settings: z.object({
    // Job preferences
    defaultKeywords: z.array(z.string()).optional(),
    defaultLocations: z.array(z.string()).optional(),
    preferredSalaryMin: z.number().min(0).optional(),
    preferredSalaryMax: z.number().min(0).optional(),
    salaryCurrency: z.string().min(1).max(10).optional(),
    remotePreference: z.enum(remotePreferences).optional(),

    // Notification preferences
    emailNotifications: z.boolean().optional(),
    notificationFrequency: z.enum(notificationFrequencies).optional(),

    // UI preferences
    theme: z.enum(themePreferences).optional(),
    defaultListingsPerPage: z.number().min(5).max(100).optional(),
  }),
});

/**
 * Helper to convert DB record to settings response
 */
function dbToSettings(record: typeof userPreferences.$inferSelect | null | undefined) {
  if (!record) {
    // Return defaults if no record exists
    return {
      defaultKeywords: [],
      defaultLocations: [],
      preferredSalaryMin: undefined,
      preferredSalaryMax: undefined,
      salaryCurrency: 'EUR',
      remotePreference: 'any' as const,
      emailNotifications: true,
      notificationFrequency: 'daily' as const,
      theme: 'system' as const,
      defaultListingsPerPage: 20,
    };
  }

  return {
    defaultKeywords: record.defaultKeywords || [],
    defaultLocations: record.defaultLocations || [],
    preferredSalaryMin: record.salaryExpectationMin ?? undefined,
    preferredSalaryMax: record.salaryExpectationMax ?? undefined,
    salaryCurrency: record.salaryCurrency || 'EUR',
    remotePreference: record.remotePreference || 'any',
    emailNotifications: record.emailNotifications ?? true,
    notificationFrequency: record.notificationFrequency || 'daily',
    theme: record.theme || 'system',
    defaultListingsPerPage: record.defaultListingsPerPage || 20,
  };
}

// ============================================================================
// GET /api/settings - Get current user's settings
// ============================================================================

settingsRoutes.get('/', async (c) => {
  const userId = c.get('userId');

  // Get user preferences from database
  const prefs = await db.query.userPreferences.findFirst({
    where: eq(userPreferences.userId, userId),
  });

  return c.json({ settings: dbToSettings(prefs) });
});

// ============================================================================
// PATCH /api/settings - Update current user's settings
// ============================================================================

settingsRoutes.patch('/', zValidator('json', updateSettingsSchema), async (c) => {
  const userId = c.get('userId');
  const { settings } = c.req.valid('json');

  // Check if preferences record exists
  const existingPrefs = await db.query.userPreferences.findFirst({
    where: eq(userPreferences.userId, userId),
  });

  // Prepare update data
  const updateData: Partial<typeof userPreferences.$inferInsert> = {
    updatedAt: new Date(),
  };

  if (settings.defaultKeywords !== undefined) {
    updateData.defaultKeywords = settings.defaultKeywords;
  }
  if (settings.defaultLocations !== undefined) {
    updateData.defaultLocations = settings.defaultLocations;
  }
  if (settings.preferredSalaryMin !== undefined) {
    updateData.salaryExpectationMin = settings.preferredSalaryMin;
  }
  if (settings.preferredSalaryMax !== undefined) {
    updateData.salaryExpectationMax = settings.preferredSalaryMax;
  }
  if (settings.salaryCurrency !== undefined) {
    updateData.salaryCurrency = settings.salaryCurrency;
  }
  if (settings.remotePreference !== undefined) {
    updateData.remotePreference = settings.remotePreference;
  }
  if (settings.emailNotifications !== undefined) {
    updateData.emailNotifications = settings.emailNotifications;
  }
  if (settings.notificationFrequency !== undefined) {
    updateData.notificationFrequency = settings.notificationFrequency;
  }
  if (settings.theme !== undefined) {
    updateData.theme = settings.theme;
  }
  if (settings.defaultListingsPerPage !== undefined) {
    updateData.defaultListingsPerPage = settings.defaultListingsPerPage;
  }

  let resultPrefs: typeof userPreferences.$inferSelect;

  if (existingPrefs) {
    // Update existing record
    const [updated] = await db
      .update(userPreferences)
      .set(updateData)
      .where(eq(userPreferences.userId, userId))
      .returning();
    resultPrefs = updated;
  } else {
    // Create new record
    const [created] = await db
      .insert(userPreferences)
      .values({
        userId,
        ...updateData,
      })
      .returning();
    resultPrefs = created;
  }

  return c.json({ settings: dbToSettings(resultPrefs) });
});

export { settingsRoutes };
