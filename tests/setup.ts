/**
 * Test Setup
 * Configuration and utilities for Vitest tests
 */

import { Database } from 'bun:sqlite';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest';
import * as schema from '../src/db/schema';

// ============================================================================
// Test Database Setup
// ============================================================================

/**
 * In-memory SQLite database for testing
 * Creates a fresh database for each test file
 */
let testSqlite: Database;
let testDb: ReturnType<typeof drizzle>;

/**
 * Initialize the test database with all tables
 */
function initializeTestDatabase(): void {
  testSqlite = new Database(':memory:');

  // Enable foreign keys
  testSqlite.exec('PRAGMA foreign_keys = ON;');

  // Create users table
  testSqlite.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
      display_name TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      email_verified INTEGER NOT NULL DEFAULT 0,
      last_login_at INTEGER,
      created_at INTEGER NOT NULL DEFAULT (unixepoch()),
      updated_at INTEGER NOT NULL DEFAULT (unixepoch())
    );
  `);

  // Create sessions table
  testSqlite.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
  `);

  // Create listings table
  testSqlite.exec(`
    CREATE TABLE IF NOT EXISTS listings (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      company TEXT NOT NULL,
      location TEXT,
      salary TEXT,
      salary_min REAL,
      salary_max REAL,
      salary_currency TEXT DEFAULT 'EUR',
      description TEXT,
      url TEXT,
      source TEXT NOT NULL CHECK (source IN ('adzuna', 'arbeitsagentur', 'careerjet', 'stepstone', 'linkedin', 'indeed', 'manual')),
      external_id TEXT,
      status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'viewed', 'saved', 'applied', 'rejected', 'archived')),
      is_remote INTEGER DEFAULT 0,
      employment_type TEXT CHECK (employment_type IN ('full-time', 'part-time', 'contract', 'freelance', 'internship', 'temporary')),
      experience_level TEXT CHECK (experience_level IN ('entry', 'junior', 'mid', 'senior', 'lead', 'executive')),
      relevance_score REAL,
      ai_summary TEXT,
      posted_at INTEGER,
      expires_at INTEGER,
      scraped_at INTEGER,
      created_at INTEGER NOT NULL DEFAULT (unixepoch()),
      updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
      UNIQUE(user_id, source, external_id)
    );
  `);

  // Create job_queue table
  testSqlite.exec(`
    CREATE TABLE IF NOT EXISTS job_queue (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL CHECK (type IN ('scrape', 'ai-classify', 'notification', 'cleanup')),
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'completed', 'failed')),
      priority INTEGER NOT NULL DEFAULT 0,
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 3,
      data TEXT,
      result TEXT,
      error TEXT,
      scheduled_for INTEGER,
      locked_at INTEGER,
      locked_by TEXT,
      created_at INTEGER NOT NULL DEFAULT (unixepoch()),
      started_at INTEGER,
      completed_at INTEGER
    );
  `);

  testDb = drizzle(testSqlite, { schema });
}

/**
 * Get the test database instance
 */
export function getTestDb() {
  return testDb;
}

/**
 * Get the raw SQLite instance for direct queries
 */
export function getTestSqlite() {
  return testSqlite;
}

// ============================================================================
// Mock Environment Variables
// ============================================================================

/**
 * Set up test environment variables
 */
function setupTestEnvironment(): void {
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = ':memory:';
  process.env.SESSION_SECRET = 'test-secret-do-not-use-in-production';
  process.env.PORT = '3001';
  process.env.HOST = 'localhost';
  process.env.OPENAI_API_KEY = 'test-openai-key';
  process.env.ADZUNA_APP_ID = 'test-adzuna-app-id';
  process.env.ADZUNA_APP_KEY = 'test-adzuna-app-key';
  process.env.CAREERJET_AFFID = 'test-careerjet-affid';
  process.env.STEPSTONE_EMAIL = 'test@example.com';
  process.env.STEPSTONE_PASSWORD = 'test-password';
  process.env.RATE_LIMIT_MAX = '1000';
  process.env.RATE_LIMIT_WINDOW_MS = '60000';
  process.env.SCRAPE_DELAY_MS = '100';
  process.env.MAX_CONCURRENT_SCRAPES = '1';
}

// ============================================================================
// Global Hooks
// ============================================================================

/**
 * Global test setup
 * Runs once before all tests
 */
beforeAll(async () => {
  setupTestEnvironment();
  initializeTestDatabase();
  console.log('Test suite starting...');
});

/**
 * Global test teardown
 * Runs once after all tests
 */
afterAll(async () => {
  if (testSqlite) {
    testSqlite.close();
  }
  console.log('Test suite complete.');
});

/**
 * Per-test setup
 * Runs before each test
 */
beforeEach(async () => {
  // Clear all tables before each test
  if (testSqlite) {
    testSqlite.exec('DELETE FROM job_queue;');
    testSqlite.exec('DELETE FROM listings;');
    testSqlite.exec('DELETE FROM sessions;');
    testSqlite.exec('DELETE FROM users;');
  }
});

/**
 * Per-test teardown
 * Runs after each test
 */
afterEach(async () => {
  // Reset all mocks
  vi.restoreAllMocks();
});

// ============================================================================
// Test Utilities
// ============================================================================

/**
 * Generate a unique ID for testing
 */
export function generateTestId(prefix = 'test'): string {
  const timestamp = Date.now().toString(36);
  const random = Math.random().toString(36).substring(2, 8);
  return `${prefix}_${timestamp}_${random}`;
}

/**
 * Create a mock job listing for testing
 */
export function createMockListing(overrides: Partial<typeof schema.listings.$inferInsert> = {}) {
  return {
    id: generateTestId('listing'),
    userId: generateTestId('user'),
    title: 'Software Engineer',
    company: 'Test Company',
    location: 'Berlin, Germany',
    description: 'Test job description for a software engineering position.',
    url: 'https://example.com/job/123',
    source: 'manual' as const,
    status: 'new' as const,
    isRemote: false,
    salaryMin: 50000,
    salaryMax: 80000,
    salaryCurrency: 'EUR',
    relevanceScore: 75,
    ...overrides,
  };
}

/**
 * Create a mock user for testing
 */
export function createMockUser(overrides: Partial<typeof schema.users.$inferInsert> = {}) {
  return {
    id: generateTestId('user'),
    email: `test-${Date.now()}@example.com`,
    passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$test-hash-do-not-use',
    role: 'user' as const,
    displayName: 'Test User',
    isActive: true,
    emailVerified: false,
    ...overrides,
  };
}

/**
 * Create a mock session for testing
 */
export function createMockSession(
  userId: string,
  overrides: Partial<typeof schema.sessions.$inferInsert> = {}
) {
  return {
    id: generateTestId('session'),
    userId,
    expiresAt: Math.floor((Date.now() + 30 * 24 * 60 * 60 * 1000) / 1000), // 30 days from now in epoch seconds
    ...overrides,
  };
}

/**
 * Create a mock job queue entry for testing
 */
export function createMockQueueJob(overrides: Partial<typeof schema.jobQueue.$inferInsert> = {}) {
  return {
    id: generateTestId('job'),
    type: 'scrape' as const,
    status: 'pending' as const,
    priority: 0,
    attempts: 0,
    maxAttempts: 3,
    data: {},
    ...overrides,
  };
}

/**
 * Wait for a specified duration
 */
export function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Create a test request with authorization header
 */
export function createAuthHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}
