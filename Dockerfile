# =============================================================================
# AI Job Search Backend - Multi-stage Dockerfile
# =============================================================================

# -----------------------------------------------------------------------------
# Stage 1: Install dependencies
# -----------------------------------------------------------------------------
FROM oven/bun:1 AS deps

WORKDIR /app

# Copy package files for dependency installation
COPY package.json bun.lock ./

# Install all dependencies (including dev deps for build)
RUN bun install --frozen-lockfile

# -----------------------------------------------------------------------------
# Stage 2: Build the application
# -----------------------------------------------------------------------------
FROM oven/bun:1 AS builder

WORKDIR /app

# Copy dependencies from deps stage
COPY --from=deps /app/node_modules ./node_modules

# Copy source code
COPY package.json bun.lock tsconfig.json ./
COPY src ./src
COPY scripts ./scripts
COPY drizzle ./drizzle
COPY drizzle.config.ts ./

# Build the application
RUN bun build src/index.ts --outdir dist --target bun

# -----------------------------------------------------------------------------
# Stage 3: Production runtime
# -----------------------------------------------------------------------------
FROM oven/bun:1-slim AS runtime

WORKDIR /app

# Install runtime dependencies only
# We need to reinstall because native modules (argon2, better-sqlite3) 
# are platform-specific
COPY package.json bun.lock ./

# Install production dependencies only
RUN bun install --frozen-lockfile --production

# Copy built application
COPY --from=builder /app/dist ./dist

# Copy drizzle migrations for runtime migration
COPY --from=builder /app/drizzle ./drizzle
COPY --from=builder /app/drizzle.config.ts ./

# Copy source for running with bun (alternatively use dist)
COPY --from=builder /app/src ./src
COPY --from=builder /app/scripts ./scripts
COPY --from=builder /app/tsconfig.json ./

# Copy entrypoint script
COPY docker-entrypoint.sh /app/docker-entrypoint.sh

# Create data directory for SQLite database and make entrypoint executable
RUN mkdir -p /app/data && chown -R bun:bun /app/data && chmod +x /app/docker-entrypoint.sh

# Set environment variables
ENV NODE_ENV=production
ENV DATABASE_URL=file:/app/data/app.db
ENV PORT=3000
ENV HOST=0.0.0.0

# Expose the application port
EXPOSE 3000

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=5s --retries=3 \
  CMD bun --eval "fetch('http://localhost:3000/health').then(r => r.ok ? process.exit(0) : process.exit(1)).catch(() => process.exit(1))"

# Run as non-root user
USER bun

# Start the application with entrypoint script
ENTRYPOINT ["/bin/bash", "/app/docker-entrypoint.sh"]
