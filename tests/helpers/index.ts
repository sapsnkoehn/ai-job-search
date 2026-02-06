/**
 * Test Helpers Index
 * Re-exports all test helper utilities
 */

// Database helpers
export {
  createTestDatabase,
  createTempFileDatabase,
  seedTestUser,
  seedTestUsers,
  seedTestListing,
  seedTestListings,
  seedTestSession,
  clearDatabase,
  clearTables,
  deleteUser,
  countRows,
  getAllRows,
  type TestDb,
  type TestDatabaseContext,
} from './db';

// Auth helpers
export {
  createTestUser as createAuthUser,
  createTestAdmin,
  createTestUsers as createAuthUsers,
  createSessionForUser,
  generateExpiredToken,
  generateInvalidToken,
  createAuthHeaders,
  createUnauthHeaders,
  createInvalidAuthHeaders,
  createMockAuthContext,
  parseSessionCookie,
  verifyTokenValid,
  getUserFromToken,
  createMockLucia,
  TEST_PASSWORD,
  TEST_PASSWORD_HASH,
  generateTestCredentials,
  type TestUserContext,
  type TestUserCredentials,
} from './auth';
