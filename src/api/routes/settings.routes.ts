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
  educationLevels,
  companySizes,
  employmentTypePreferences,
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
    // === Role Preferences ===
    desiredRole: z.string().max(200).optional(),
    desiredTitles: z.array(z.string().max(100)).optional(),

    // === Skills and Experience ===
    skills: z.array(z.string().max(100)).optional(),
    yearsExperience: z.number().min(0).max(50).optional(),
    educationLevel: z.enum(educationLevels).optional(),

    // === Location Preferences ===
    preferredLocation: z.string().max(200).optional(),
    maxCommuteKm: z.number().min(0).max(500).optional(),
    remotePreference: z.enum(remotePreferences).optional(),
    willingToRelocate: z.boolean().optional(),

    // === Salary Preferences ===
    preferredSalaryMin: z.number().min(0).optional(),
    preferredSalaryMax: z.number().min(0).optional(),
    salaryCurrency: z.string().min(1).max(10).optional(),

    // === Company Preferences ===
    preferredCompanySizes: z.array(z.enum(companySizes)).optional(),
    preferredIndustries: z.array(z.string().max(100)).optional(),
    excludedCompanies: z.array(z.string().max(200)).optional(),

    // === Employment Types ===
    employmentTypes: z.array(z.enum(employmentTypePreferences)).optional(),

    // === AI Context ===
    careerGoals: z.string().max(2000).optional(),
    dealBreakers: z.array(z.string().max(200)).optional(),
    niceToHaves: z.array(z.string().max(200)).optional(),

    // === Classifier Settings ===
    nanoModel: z.string().max(50).optional(),
    fullModel: z.string().max(50).optional(),
    autoClassify: z.boolean().optional(),
    nanoThreshold: z.number().min(0).max(1).optional(),

    // === Search Defaults ===
    defaultKeywords: z.array(z.string()).optional(),
    defaultLocations: z.array(z.string()).optional(),

    // === Notification preferences ===
    emailNotifications: z.boolean().optional(),
    notificationFrequency: z.enum(notificationFrequencies).optional(),

    // === UI preferences ===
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
      // Role
      desiredRole: undefined,
      desiredTitles: [],
      // Skills
      skills: [],
      yearsExperience: undefined,
      educationLevel: undefined,
      // Location
      preferredLocation: undefined,
      maxCommuteKm: undefined,
      remotePreference: 'any' as const,
      willingToRelocate: false,
      // Salary
      preferredSalaryMin: undefined,
      preferredSalaryMax: undefined,
      salaryCurrency: 'EUR',
      // Company
      preferredCompanySizes: [],
      preferredIndustries: [],
      excludedCompanies: [],
      // Employment
      employmentTypes: [],
      // AI Context
      careerGoals: undefined,
      dealBreakers: [],
      niceToHaves: [],
      // Classifier
      nanoModel: 'gpt-4.1-nano',
      fullModel: 'gpt-4.1',
      autoClassify: true,
      nanoThreshold: 0.5,
      // Search defaults
      defaultKeywords: [],
      defaultLocations: [],
      // Notifications
      emailNotifications: true,
      notificationFrequency: 'daily' as const,
      // UI
      theme: 'system' as const,
      defaultListingsPerPage: 20,
    };
  }

  return {
    // Role
    desiredRole: record.desiredRole ?? undefined,
    desiredTitles: record.desiredTitles || [],
    // Skills
    skills: record.skills || [],
    yearsExperience: record.yearsExperience ?? undefined,
    educationLevel: record.educationLevel ?? undefined,
    // Location
    preferredLocation: record.preferredLocation ?? undefined,
    maxCommuteKm: record.maxCommuteKm ?? undefined,
    remotePreference: record.remotePreference || 'any',
    willingToRelocate: record.willingToRelocate ?? false,
    // Salary
    preferredSalaryMin: record.salaryExpectationMin ?? undefined,
    preferredSalaryMax: record.salaryExpectationMax ?? undefined,
    salaryCurrency: record.salaryCurrency || 'EUR',
    // Company
    preferredCompanySizes: record.preferredCompanySizes || [],
    preferredIndustries: record.preferredIndustries || [],
    excludedCompanies: record.excludedCompanies || [],
    // Employment
    employmentTypes: record.employmentTypes || [],
    // AI Context
    careerGoals: record.careerGoals ?? undefined,
    dealBreakers: record.dealBreakers || [],
    niceToHaves: record.niceToHaves || [],
    // Classifier
    nanoModel: record.nanoModel || 'gpt-4.1-nano',
    fullModel: record.fullModel || 'gpt-4.1',
    autoClassify: record.autoClassify ?? true,
    nanoThreshold: record.nanoThreshold ?? 0.5,
    // Search defaults
    defaultKeywords: record.defaultKeywords || [],
    defaultLocations: record.defaultLocations || [],
    // Notifications
    emailNotifications: record.emailNotifications ?? true,
    notificationFrequency: record.notificationFrequency || 'daily',
    // UI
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

  // === Role Preferences ===
  if (settings.desiredRole !== undefined) {
    updateData.desiredRole = settings.desiredRole;
  }
  if (settings.desiredTitles !== undefined) {
    updateData.desiredTitles = settings.desiredTitles;
  }

  // === Skills and Experience ===
  if (settings.skills !== undefined) {
    updateData.skills = settings.skills;
  }
  if (settings.yearsExperience !== undefined) {
    updateData.yearsExperience = settings.yearsExperience;
  }
  if (settings.educationLevel !== undefined) {
    updateData.educationLevel = settings.educationLevel;
  }

  // === Location Preferences ===
  if (settings.preferredLocation !== undefined) {
    updateData.preferredLocation = settings.preferredLocation;
  }
  if (settings.maxCommuteKm !== undefined) {
    updateData.maxCommuteKm = settings.maxCommuteKm;
  }
  if (settings.remotePreference !== undefined) {
    updateData.remotePreference = settings.remotePreference;
  }
  if (settings.willingToRelocate !== undefined) {
    updateData.willingToRelocate = settings.willingToRelocate;
  }

  // === Salary Preferences ===
  if (settings.preferredSalaryMin !== undefined) {
    updateData.salaryExpectationMin = settings.preferredSalaryMin;
  }
  if (settings.preferredSalaryMax !== undefined) {
    updateData.salaryExpectationMax = settings.preferredSalaryMax;
  }
  if (settings.salaryCurrency !== undefined) {
    updateData.salaryCurrency = settings.salaryCurrency;
  }

  // === Company Preferences ===
  if (settings.preferredCompanySizes !== undefined) {
    updateData.preferredCompanySizes = settings.preferredCompanySizes;
  }
  if (settings.preferredIndustries !== undefined) {
    updateData.preferredIndustries = settings.preferredIndustries;
  }
  if (settings.excludedCompanies !== undefined) {
    updateData.excludedCompanies = settings.excludedCompanies;
  }

  // === Employment Types ===
  if (settings.employmentTypes !== undefined) {
    updateData.employmentTypes = settings.employmentTypes;
  }

  // === AI Context ===
  if (settings.careerGoals !== undefined) {
    updateData.careerGoals = settings.careerGoals;
  }
  if (settings.dealBreakers !== undefined) {
    updateData.dealBreakers = settings.dealBreakers;
  }
  if (settings.niceToHaves !== undefined) {
    updateData.niceToHaves = settings.niceToHaves;
  }

  // === Classifier Settings ===
  if (settings.nanoModel !== undefined) {
    updateData.nanoModel = settings.nanoModel;
  }
  if (settings.fullModel !== undefined) {
    updateData.fullModel = settings.fullModel;
  }
  if (settings.autoClassify !== undefined) {
    updateData.autoClassify = settings.autoClassify;
  }
  if (settings.nanoThreshold !== undefined) {
    updateData.nanoThreshold = settings.nanoThreshold;
  }

  // === Search Defaults ===
  if (settings.defaultKeywords !== undefined) {
    updateData.defaultKeywords = settings.defaultKeywords;
  }
  if (settings.defaultLocations !== undefined) {
    updateData.defaultLocations = settings.defaultLocations;
  }

  // === Notification preferences ===
  if (settings.emailNotifications !== undefined) {
    updateData.emailNotifications = settings.emailNotifications;
  }
  if (settings.notificationFrequency !== undefined) {
    updateData.notificationFrequency = settings.notificationFrequency;
  }

  // === UI preferences ===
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
