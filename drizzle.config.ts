/**
 * Drizzle Kit Configuration
 * Configuration for database migrations and schema management
 */

import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  // Schema files location
  schema: './src/db/schema/index.ts',

  // Output directory for generated migrations
  out: './drizzle',

  // Database driver
  dialect: 'sqlite',

  // Database connection
  dbCredentials: {
    url: process.env.DATABASE_URL || 'file:./local.db',
  },

  // Generate verbose output
  verbose: true,

  // Enable strict mode for safer migrations
  strict: true,
});
