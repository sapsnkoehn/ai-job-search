/**
 * Application Configuration
 * Loads and validates environment variables
 */

import { z } from 'zod';

/**
 * Environment variable schema
 * Validates that all required environment variables are present and correctly typed
 */
const envSchema = z.object({
  // Database
  DATABASE_URL: z.string().default('file:./local.db'),

  // OpenAI
  OPENAI_API_KEY: z.string().optional(),

  // Adzuna API (https://developer.adzuna.com/)
  ADZUNA_APP_ID: z.string().optional(),
  ADZUNA_APP_KEY: z.string().optional(),

  // CareerJet API
  CAREERJET_AFFID: z.string().optional(),

  // StepStone Credentials
  STEPSTONE_EMAIL: z.string().optional(),
  STEPSTONE_PASSWORD: z.string().optional(),

  // GitHub Token (for CI/CD if needed)
  GITHUB_TOKEN: z.string().optional(),

  // Application
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(3000),
  HOST: z.string().default('localhost'),

  // Session/Auth
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters').optional(),

  // Rate Limiting
  RATE_LIMIT_MAX: z.coerce.number().default(100),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().default(60000),

  // Scraping
  SCRAPE_DELAY_MS: z.coerce.number().default(2000),
  MAX_CONCURRENT_SCRAPES: z.coerce.number().default(3),

  // CORS
  CORS_ORIGINS: z.string().optional(),

  // Initial Admin
  INITIAL_ADMIN_EMAIL: z.string().email().optional(),
  INITIAL_ADMIN_PASSWORD: z.string().min(8).optional(),
});

/**
 * Parse and validate environment variables
 */
function loadConfig() {
  const parsed = envSchema.safeParse(process.env);

  if (!parsed.success) {
    console.error('Invalid environment variables:', parsed.error.flatten().fieldErrors);
    throw new Error('Invalid environment configuration');
  }

  const config = parsed.data;

  // Warn about missing SESSION_SECRET in production
  if (config.NODE_ENV === 'production' && !config.SESSION_SECRET) {
    throw new Error('SESSION_SECRET is required in production mode');
  }

  // Use a default only in development/test
  const sessionSecret =
    config.SESSION_SECRET ||
    (config.NODE_ENV !== 'production' ? 'dev-secret-change-in-production-at-least-32-chars' : '');

  return {
    ...config,
    SESSION_SECRET: sessionSecret,
    initialAdmin: {
      email: config.INITIAL_ADMIN_EMAIL,
      password: config.INITIAL_ADMIN_PASSWORD,
    },
  };
}

/**
 * Application configuration object
 * Access environment variables through this object for type safety
 */
export const config = loadConfig();

/**
 * Type for the configuration object
 */
export type Config = typeof config;

/**
 * Check if we're in development mode
 */
export const isDev = config.NODE_ENV === 'development';

/**
 * Check if we're in production mode
 */
export const isProd = config.NODE_ENV === 'production';

/**
 * Check if we're in test mode
 */
export const isTest = config.NODE_ENV === 'test';
