/**
 * Vitest Configuration
 * Configures Vitest for testing with Bun runtime
 */

import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Use Bun's native test environment
    environment: 'node',

    // Test file patterns
    include: ['tests/**/*.test.ts'],
    exclude: ['node_modules', 'dist'],

    // Global setup file
    setupFiles: ['./tests/setup.ts'],

    // Enable globals (describe, it, expect, etc.)
    globals: true,

    // Timeout for each test (10 seconds)
    testTimeout: 10000,

    // Timeout for hooks (30 seconds for setup/teardown)
    hookTimeout: 30000,

    // Coverage configuration
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.d.ts', 'src/**/types.ts', 'src/index.ts', 'node_modules', 'dist'],
      // Thresholds for coverage
      thresholds: {
        lines: 50,
        functions: 50,
        branches: 50,
        statements: 50,
      },
    },

    // Reporter options
    reporters: ['verbose'],

    // Pool settings for parallel execution
    pool: 'forks',
    poolOptions: {
      forks: {
        singleFork: true, // Use single fork for SQLite compatibility
      },
    },

    // Retry failed tests
    retry: 0,

    // Sequence settings
    sequence: {
      shuffle: false, // Don't shuffle tests for predictable execution
    },
  },

  resolve: {
    alias: {
      '@': resolve(__dirname, './src'),
    },
  },

  // Enable esbuild for faster transpilation
  esbuild: {
    target: 'es2022',
  },
});
