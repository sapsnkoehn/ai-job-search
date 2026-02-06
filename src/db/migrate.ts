/**
 * Database Migration Script
 * Runs all SQL migrations from the drizzle folder on container startup
 * This works without drizzle-kit by directly executing SQL files
 */

import { Database } from 'bun:sqlite';
import { existsSync, readFileSync, readdirSync } from 'fs';
import { join, resolve } from 'path';

// Determine paths based on environment
const isProduction = process.env.NODE_ENV === 'production';
const appRoot = isProduction ? '/app' : process.cwd();
const migrationsDir = join(appRoot, 'drizzle');
const journalPath = join(migrationsDir, 'meta', '_journal.json');

// Database path from environment or default
const dbUrl = process.env.DATABASE_URL || 'file:./local.db';
const dbPath = dbUrl.startsWith('file:') ? dbUrl.slice(5) : dbUrl;

console.log('='.repeat(60));
console.log('Database Migration Script');
console.log('='.repeat(60));
console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);
console.log(`Database: ${dbPath}`);
console.log(`Migrations: ${migrationsDir}`);
console.log('');

interface JournalEntry {
  idx: number;
  version: string;
  when: number;
  tag: string;
  breakpoints: boolean;
}

interface Journal {
  version: string;
  dialect: string;
  entries: JournalEntry[];
}

interface MigrationRecord {
  id: number;
  hash: string;
  created_at: number;
}

/**
 * Get list of applied migrations from the database
 */
function getAppliedMigrations(db: Database): Set<string> {
  try {
    // Check if migrations table exists
    const tableExists = db
      .query("SELECT name FROM sqlite_master WHERE type='table' AND name='__drizzle_migrations'")
      .get();

    if (!tableExists) {
      return new Set();
    }

    const rows = db.query('SELECT hash FROM __drizzle_migrations').all() as MigrationRecord[];
    return new Set(rows.map((r) => r.hash));
  } catch {
    return new Set();
  }
}

/**
 * Create migrations tracking table if it doesn't exist
 */
function ensureMigrationsTable(db: Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS __drizzle_migrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hash TEXT NOT NULL,
      created_at INTEGER NOT NULL DEFAULT (unixepoch())
    );
  `);
}

/**
 * Record a migration as applied
 */
function recordMigration(db: Database, hash: string): void {
  db.query('INSERT INTO __drizzle_migrations (hash) VALUES (?)').run(hash);
}

/**
 * Parse and execute a migration SQL file
 */
function executeMigrationFile(db: Database, filePath: string, tag: string): boolean {
  const sql = readFileSync(filePath, 'utf-8');

  // Split by statement breakpoint marker
  const statements = sql
    .split('--> statement-breakpoint')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  console.log(`  Executing ${statements.length} statements...`);

  let success = 0;
  let skipped = 0;
  let failed = 0;

  for (const stmt of statements) {
    try {
      db.exec(stmt);
      success++;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);

      // Ignore "already exists" errors (idempotent migrations)
      if (
        message.includes('already exists') ||
        message.includes('duplicate column name') ||
        message.includes('UNIQUE constraint failed')
      ) {
        skipped++;
      } else {
        console.error(`  ⚠ Statement failed: ${message}`);
        console.error(`    SQL: ${stmt.substring(0, 100)}...`);
        failed++;
      }
    }
  }

  console.log(`  ✓ ${success} executed, ${skipped} skipped (already exist), ${failed} failed`);

  // Only fail if there were actual errors (not "already exists")
  return failed === 0;
}

/**
 * Main migration function
 */
function runMigrations(): void {
  // Check if migrations directory exists
  if (!existsSync(migrationsDir)) {
    console.log('No migrations directory found. Skipping migrations.');
    return;
  }

  // Check if journal exists
  if (!existsSync(journalPath)) {
    console.log('No migration journal found. Skipping migrations.');
    return;
  }

  // Read the journal
  const journal: Journal = JSON.parse(readFileSync(journalPath, 'utf-8'));

  if (journal.entries.length === 0) {
    console.log('No migrations in journal. Nothing to do.');
    return;
  }

  console.log(`Found ${journal.entries.length} migration(s) in journal`);

  // Open database
  const db = new Database(dbPath);

  try {
    // Enable foreign keys
    db.exec('PRAGMA foreign_keys = ON;');

    // Ensure migrations table exists
    ensureMigrationsTable(db);

    // Get already applied migrations
    const applied = getAppliedMigrations(db);
    console.log(`${applied.size} migration(s) already applied`);

    // Sort entries by index
    const sortedEntries = [...journal.entries].sort((a, b) => a.idx - b.idx);

    let newMigrations = 0;
    let failedMigrations = 0;

    for (const entry of sortedEntries) {
      const migrationHash = entry.tag;

      if (applied.has(migrationHash)) {
        console.log(`\n⏭ Skipping: ${entry.tag} (already applied)`);
        continue;
      }

      const sqlFile = join(migrationsDir, `${entry.tag}.sql`);

      if (!existsSync(sqlFile)) {
        console.error(`\n✗ Migration file not found: ${sqlFile}`);
        failedMigrations++;
        continue;
      }

      console.log(`\n→ Applying: ${entry.tag}`);

      // Execute within a transaction for safety
      db.exec('BEGIN TRANSACTION;');

      try {
        const success = executeMigrationFile(db, sqlFile, entry.tag);

        if (success) {
          recordMigration(db, migrationHash);
          db.exec('COMMIT;');
          console.log(`  ✓ Migration ${entry.tag} applied successfully`);
          newMigrations++;
        } else {
          db.exec('ROLLBACK;');
          console.error(`  ✗ Migration ${entry.tag} had errors`);
          failedMigrations++;
        }
      } catch (err) {
        db.exec('ROLLBACK;');
        console.error(`  ✗ Migration ${entry.tag} failed:`, err);
        failedMigrations++;
      }
    }

    console.log('\n' + '='.repeat(60));
    console.log('Migration Summary');
    console.log('='.repeat(60));
    console.log(`New migrations applied: ${newMigrations}`);
    console.log(`Failed migrations: ${failedMigrations}`);
    console.log(`Total migrations: ${applied.size + newMigrations}`);

    if (failedMigrations > 0) {
      throw new Error(`${failedMigrations} migration(s) failed`);
    }
  } finally {
    db.close();
  }
}

// Run migrations
try {
  runMigrations();
  console.log('\n✓ Migrations completed successfully!\n');
  process.exit(0);
} catch (err) {
  console.error('\n✗ Migration failed:', err);
  process.exit(1);
}
