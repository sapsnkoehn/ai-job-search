/**
 * AI Job Search Application
 * Entry point for the Bun server
 */

import { eq } from 'drizzle-orm';
import { hashPassword } from './auth/password';
import { config } from './config';
import { checkDatabaseHealth, closeDatabase, db } from './db';
import { users } from './db/schema';
import { initializeJobSystem, shutdownJobSystem } from './jobs';
import { stopRateLimitCleanup } from './middleware';
import { app } from './server';
import { generateId } from './utils';

/**
 * Initialize admin user from environment variables
 * Creates the initial admin user if none exists and credentials are provided
 */
async function initializeAdmin(): Promise<void> {
  const adminEmail = config.initialAdmin.email;
  const adminPassword = config.initialAdmin.password;

  if (!adminEmail || !adminPassword) {
    return; // No initial admin configured
  }

  try {
    // Check if any admin exists
    const existingAdmin = await db.select().from(users).where(eq(users.role, 'admin')).limit(1);

    if (existingAdmin.length > 0) {
      console.log('[Init] Admin user already exists, skipping creation');
      return;
    }

    // Check if user with this email exists
    const existingUser = await db.select().from(users).where(eq(users.email, adminEmail)).limit(1);

    if (existingUser.length > 0) {
      // Promote existing user to admin
      await db.update(users).set({ role: 'admin' }).where(eq(users.email, adminEmail));
      console.log(`[Init] Promoted existing user ${adminEmail} to admin`);
      return;
    }

    // Create new admin user
    const passwordHash = await hashPassword(adminPassword);
    await db.insert(users).values({
      id: generateId(),
      email: adminEmail,
      passwordHash,
      displayName: 'Admin',
      role: 'admin',
    });

    console.log(`[Init] Created initial admin user: ${adminEmail}`);
  } catch (error) {
    console.error('[Init] Failed to initialize admin user:', error);
  }
}

/**
 * Start the server
 */
async function startServer(): Promise<void> {
  // Check database health before starting
  const dbHealthy = checkDatabaseHealth();
  if (!dbHealthy) {
    console.error('Database health check failed. Please check your database configuration.');
    process.exit(1);
  }

  console.log('Database connection established');

  // Initialize admin user if configured
  await initializeAdmin();

  // Initialize the job queue system
  initializeJobSystem({
    enableProcessor: true,
    enableScheduler: true,
    processorConcurrency: 2,
    processorPollInterval: 5000, // 5 seconds
    schedulerPollInterval: 5 * 60 * 1000, // 5 minutes
  });

  console.log('Job system initialized');

  // Start the Hono server with Bun
  const server = Bun.serve({
    port: config.PORT,
    hostname: config.HOST,
    fetch: app.fetch,
  });

  console.log(`
╔════════════════════════════════════════════════════════════╗
║                    AI Job Search Server                    ║
╠════════════════════════════════════════════════════════════╣
║  🚀 Server running at http://${config.HOST}:${config.PORT}               ║
║  📝 Environment: ${config.NODE_ENV.padEnd(40)}║
║  🔧 Bun version: ${Bun.version.padEnd(40)}║
║  📦 Job Queue: Active                                      ║
║  ⏰ Scheduler: Active                                      ║
╚════════════════════════════════════════════════════════════╝
  `);

  // Graceful shutdown handler
  const shutdown = () => {
    console.log('\nShutting down gracefully...');

    // Stop job system first
    shutdownJobSystem();

    // Stop rate limiter cleanup
    stopRateLimitCleanup();

    // Stop the server
    server.stop();

    // Close database connection
    closeDatabase();

    console.log('Shutdown complete');
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

// Start the server
startServer();
