/**
 * Database Connection
 * Initializes SQLite with bun:sqlite and Drizzle ORM
 */

import { Database } from 'bun:sqlite';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { config } from '../config';
import * as schema from './schema';

/**
 * Extract file path from DATABASE_URL
 * Supports formats like "file:./local.db" or just "./local.db"
 */
function getDatabasePath(): string {
  const url = config.DATABASE_URL;
  if (url.startsWith('file:')) {
    return url.slice(5);
  }
  return url;
}

/**
 * SQLite database instance
 * Using bun:sqlite for best performance with Bun runtime
 */
const sqlite = new Database(getDatabasePath());

/**
 * Enable SQLite optimizations
 */
function configureDatabase(): void {
  // Enable Write-Ahead Logging for better concurrent performance
  sqlite.exec('PRAGMA journal_mode = WAL;');

  // Enable foreign key constraints
  sqlite.exec('PRAGMA foreign_keys = ON;');

  // Set synchronous mode to NORMAL for better performance while maintaining safety
  sqlite.exec('PRAGMA synchronous = NORMAL;');

  // Enable memory-mapped I/O for better read performance
  sqlite.exec('PRAGMA mmap_size = 268435456;'); // 256MB

  // Set busy timeout for concurrent access
  sqlite.exec('PRAGMA busy_timeout = 5000;');

  // Use memory for temporary tables
  sqlite.exec('PRAGMA temp_store = MEMORY;');
}

// Apply optimizations
configureDatabase();

/**
 * Drizzle ORM database instance
 * Provides type-safe query building and schema inference
 */
export const db = drizzle(sqlite, { schema });

/**
 * Raw SQLite database access
 * Use sparingly, prefer Drizzle ORM for type safety
 */
export { sqlite };

/**
 * Check database health
 * Returns true if database is accessible and responsive
 */
export function checkDatabaseHealth(): boolean {
  try {
    const result = sqlite.query('SELECT 1 as health').get() as { health: number } | null;
    return result?.health === 1;
  } catch (error) {
    console.error('Database health check failed:', error);
    return false;
  }
}

/**
 * Get database statistics
 * Useful for monitoring and debugging
 */
export function getDatabaseStats(): {
  pageCount: number;
  pageSize: number;
  totalSize: number;
  journalMode: string;
  foreignKeys: boolean;
} {
  const pageCount = (sqlite.query('PRAGMA page_count').get() as { page_count: number }).page_count;
  const pageSize = (sqlite.query('PRAGMA page_size').get() as { page_size: number }).page_size;
  const journalMode = (sqlite.query('PRAGMA journal_mode').get() as { journal_mode: string })
    .journal_mode;
  const foreignKeys = (sqlite.query('PRAGMA foreign_keys').get() as { foreign_keys: number })
    .foreign_keys;

  return {
    pageCount,
    pageSize,
    totalSize: pageCount * pageSize,
    journalMode,
    foreignKeys: foreignKeys === 1,
  };
}

/**
 * Close database connection
 * Call this when shutting down the application
 */
export function closeDatabase(): void {
  try {
    // Optimize the database before closing
    sqlite.exec('PRAGMA optimize;');
    sqlite.close();
    console.log('Database connection closed');
  } catch (error) {
    console.error('Error closing database:', error);
  }
}

/**
 * Re-export schema for convenience
 */
export { schema };
