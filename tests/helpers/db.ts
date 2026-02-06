/**
 * Test Database Helpers
 * Utilities for setting up and managing test databases
 */

import { Database } from 'bun:sqlite';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import * as schema from '../../src/db/schema';

// ============================================================================
// Types
// ============================================================================

export type TestDb = ReturnType<typeof drizzle<typeof schema>>;

export interface TestDatabaseContext {
  db: TestDb;
  sqlite: Database;
  cleanup: () => void;
}

// ============================================================================
// Database Creation
// ============================================================================

/**
 * Create a fresh in-memory test database
 */
export function createTestDatabase(): TestDatabaseContext {
  const sqlite = new Database(':memory:');

  // Enable foreign keys
  sqlite.exec('PRAGMA foreign_keys = ON;');

  // Create all tables
  createTables(sqlite);

  const db = drizzle(sqlite, { schema });

  return {
    db,
    sqlite,
    cleanup: () => sqlite.close(),
  };
}

/**
 * Create a test database using a temp file
 */
export function createTempFileDatabase(filename: string): TestDatabaseContext {
  const sqlite = new Database(filename);

  // Enable foreign keys and WAL mode
  sqlite.exec('PRAGMA foreign_keys = ON;');
  sqlite.exec('PRAGMA journal_mode = WAL;');

  createTables(sqlite);

  const db = drizzle(sqlite, { schema });

  return {
    db,
    sqlite,
    cleanup: () => {
      sqlite.close();
      // Clean up temp files
      try {
        require('node:fs').unlinkSync(filename);
        require('node:fs').unlinkSync(`${filename}-wal`);
        require('node:fs').unlinkSync(`${filename}-shm`);
      } catch {
        // Ignore if files don't exist
      }
    },
  };
}

/**
 * Create all database tables
 */
function createTables(sqlite: Database): void {
  // Users table
  sqlite.exec(`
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
    CREATE INDEX IF NOT EXISTS users_email_idx ON users(email);
  `);

  // Sessions table
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
  `);

  // Listings table
  sqlite.exec(`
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
    CREATE INDEX IF NOT EXISTS listings_user_id_idx ON listings(user_id);
    CREATE INDEX IF NOT EXISTS listings_status_idx ON listings(status);
  `);

  // Job queue table
  sqlite.exec(`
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
    CREATE INDEX IF NOT EXISTS job_queue_status_idx ON job_queue(status);
    CREATE INDEX IF NOT EXISTS job_queue_priority_idx ON job_queue(priority);
  `);
}

// ============================================================================
// Seeding Functions
// ============================================================================

/**
 * Seed a test user into the database
 */
export async function seedTestUser(
  db: TestDb,
  userData: Partial<typeof schema.users.$inferInsert> = {}
): Promise<typeof schema.users.$inferSelect> {
  const user = {
    id: `user_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`,
    email: `test-${Date.now()}@example.com`,
    passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$test-hash',
    role: 'user' as const,
    displayName: 'Test User',
    isActive: true,
    emailVerified: false,
    ...userData,
  };

  const [inserted] = await db.insert(schema.users).values(user).returning();
  return inserted;
}

/**
 * Seed multiple test users
 */
export async function seedTestUsers(
  db: TestDb,
  count: number
): Promise<(typeof schema.users.$inferSelect)[]> {
  const users: (typeof schema.users.$inferSelect)[] = [];

  for (let i = 0; i < count; i++) {
    const user = await seedTestUser(db, {
      email: `test-user-${i}-${Date.now()}@example.com`,
      displayName: `Test User ${i + 1}`,
    });
    users.push(user);
  }

  return users;
}

/**
 * Seed a test listing into the database
 */
export async function seedTestListing(
  db: TestDb,
  userId: string,
  listingData: Partial<typeof schema.listings.$inferInsert> = {}
): Promise<typeof schema.listings.$inferSelect> {
  const listing = {
    id: `listing_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`,
    userId,
    title: 'Software Engineer',
    company: 'Test Company',
    location: 'Berlin, Germany',
    description: 'A great job opportunity',
    url: 'https://example.com/job/123',
    source: 'manual' as const,
    status: 'new' as const,
    isRemote: false,
    relevanceScore: 75,
    ...listingData,
  };

  const [inserted] = await db.insert(schema.listings).values(listing).returning();
  return inserted;
}

/**
 * Seed multiple test listings for a user
 */
export async function seedTestListings(
  db: TestDb,
  userId: string,
  count: number
): Promise<(typeof schema.listings.$inferSelect)[]> {
  const listings: (typeof schema.listings.$inferSelect)[] = [];

  const companies = ['Google', 'Microsoft', 'Amazon', 'Meta', 'Apple', 'Netflix', 'Spotify'];
  const titles = [
    'Software Engineer',
    'Senior Developer',
    'Tech Lead',
    'Backend Developer',
    'Full Stack Engineer',
  ];
  const locations = ['Berlin', 'Munich', 'Hamburg', 'Remote', 'Frankfurt'];
  const statuses = ['new', 'viewed', 'saved', 'applied'] as const;

  for (let i = 0; i < count; i++) {
    const listing = await seedTestListing(db, userId, {
      title: titles[i % titles.length],
      company: companies[i % companies.length],
      location: locations[i % locations.length],
      status: statuses[i % statuses.length],
      relevanceScore: Math.floor(Math.random() * 100),
      externalId: `ext_${i}_${Date.now()}`,
    });
    listings.push(listing);
  }

  return listings;
}

/**
 * Seed a test session for a user
 */
export async function seedTestSession(
  db: TestDb,
  userId: string,
  sessionData: Partial<typeof schema.sessions.$inferInsert> = {}
): Promise<typeof schema.sessions.$inferSelect> {
  const session = {
    id: `session_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`,
    userId,
    expiresAt: Math.floor((Date.now() + 30 * 24 * 60 * 60 * 1000) / 1000), // 30 days in epoch seconds
    ...sessionData,
  };

  const [inserted] = await db.insert(schema.sessions).values(session).returning();
  return inserted;
}

// ============================================================================
// Cleanup Functions
// ============================================================================

/**
 * Clear all data from the database
 */
export async function clearDatabase(sqlite: Database): Promise<void> {
  sqlite.exec('DELETE FROM job_queue;');
  sqlite.exec('DELETE FROM listings;');
  sqlite.exec('DELETE FROM sessions;');
  sqlite.exec('DELETE FROM users;');
}

/**
 * Clear specific tables
 */
export async function clearTables(sqlite: Database, tables: string[]): Promise<void> {
  for (const table of tables) {
    sqlite.exec(`DELETE FROM ${table};`);
  }
}

/**
 * Delete a specific user and all related data
 */
export async function deleteUser(db: TestDb, userId: string): Promise<void> {
  await db.delete(schema.users).where(eq(schema.users.id, userId));
}

// ============================================================================
// Query Helpers
// ============================================================================

/**
 * Count rows in a table
 */
export function countRows(sqlite: Database, table: string): number {
  const result = sqlite.query(`SELECT COUNT(*) as count FROM ${table}`).get() as { count: number };
  return result.count;
}

/**
 * Get all rows from a table
 */
export function getAllRows<T>(sqlite: Database, table: string): T[] {
  return sqlite.query(`SELECT * FROM ${table}`).all() as T[];
}
