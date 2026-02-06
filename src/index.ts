/**
 * AI Job Search Application
 * Entry point for the Bun server
 */

import { config } from './config';
import { checkDatabaseHealth, closeDatabase } from './db';
import { initializeJobSystem, shutdownJobSystem } from './jobs';
import { stopRateLimitCleanup } from './middleware';
import { app } from './server';

/**
 * Start the server
 */
function startServer(): void {
  // Check database health before starting
  const dbHealthy = checkDatabaseHealth();
  if (!dbHealthy) {
    console.error('Database health check failed. Please check your database configuration.');
    process.exit(1);
  }

  console.log('Database connection established');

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
