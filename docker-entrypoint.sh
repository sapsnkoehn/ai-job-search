#!/bin/bash
# =============================================================================
# Docker Entrypoint Script
# Runs database migrations before starting the application
# =============================================================================

set -e

echo "=============================================="
echo "AI Job Search Backend - Starting..."
echo "=============================================="
echo "Environment: ${NODE_ENV:-development}"
echo "Database: ${DATABASE_URL:-file:/app/data/app.db}"
echo ""

# Ensure data directory exists and has correct permissions
if [ ! -d "/app/data" ]; then
  echo "Creating data directory..."
  mkdir -p /app/data
fi

# Run database migrations
echo "Running database migrations..."
if bun run src/db/migrate.ts; then
  echo "✓ Migrations completed successfully"
else
  echo "✗ Migration failed!"
  exit 1
fi

echo ""
echo "=============================================="
echo "Starting application on port ${PORT:-3000}..."
echo "=============================================="

# Start the application
exec bun run src/index.ts
