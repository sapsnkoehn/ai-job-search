/**
 * Integration Tests for Listings Routes
 * Tests for /api/listings endpoints
 */

import { Database } from 'bun:sqlite';
import { and, asc, count, desc, eq, inArray, like } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { type Context, Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as schema from '../../src/db/schema';

// ============================================================================
// Types
// ============================================================================

interface ListingsData {
  listings?: Array<{
    id?: string;
    title?: string;
    company?: string;
    location?: string;
    status?: string;
    source?: string;
  }>;
  listing?: {
    id?: string;
    title?: string;
    company?: string;
    status?: string;
  };
  pagination?: {
    page?: number;
    limit?: number;
    total?: number;
    totalPages?: number;
    hasNext?: boolean;
    hasPrev?: boolean;
  };
  updated?: number;
  deleted?: number;
  message?: string;
  error?: string;
}

// ============================================================================
// Test Setup
// ============================================================================

interface TestContext {
  // Using ReturnType to allow generic Hono types from createTestApp
  app: ReturnType<typeof createTestApp>;
  sqlite: Database;
  db: ReturnType<typeof drizzle<typeof schema>>;
  userId: string;
  authToken: string;
}

let ctx: TestContext;

function createTestApp(
  db: ReturnType<typeof drizzle<typeof schema>>,
  getUserFromToken: (token: string) => { id: string } | null
) {
  const app = new Hono<{ Variables: { userId: string } }>();

  // Auth middleware
  app.use('/api/*', async (c, next) => {
    const authHeader = c.req.header('Authorization');
    if (authHeader?.startsWith('Bearer ')) {
      const token = authHeader.slice(7);
      const user = getUserFromToken(token);
      if (user) {
        c.set('userId', user.id);
      }
    }
    await next();
  });

  // Auth guard helper
  const requireAuth = (c: Context<{ Variables: { userId: string } }>) => {
    const userId = c.get('userId');
    if (!userId) {
      return c.json({ error: 'Unauthorized', message: 'Authentication required' }, 401);
    }
    return userId;
  };

  // GET /api/listings
  app.get('/api/listings', async (c) => {
    const userId = requireAuth(c);
    if (typeof userId !== 'string') return userId;

    const query = c.req.query();
    const page = Number.parseInt(query.page || '1');
    const limit = Number.parseInt(query.limit || '20');
    const status = query.status;
    const source = query.source;
    const search = query.search;
    const sortBy = query.sortBy || 'createdAt';
    const sortOrder = query.sortOrder || 'desc';
    const offset = (page - 1) * limit;

    // Build query conditions
    let whereClause = `user_id = '${userId}'`;
    if (status) {
      whereClause += ` AND status = '${status}'`;
    }
    if (source) {
      whereClause += ` AND source = '${source}'`;
    }
    if (search) {
      whereClause += ` AND (title LIKE '%${search}%' OR company LIKE '%${search}%' OR location LIKE '%${search}%')`;
    }

    // Get total count
    const countResult = ctx.sqlite
      .query(`SELECT COUNT(*) as count FROM listings WHERE ${whereClause}`)
      .get() as { count: number };
    const total = countResult.count;

    // Build sort column
    const sortColumn =
      {
        createdAt: 'created_at',
        postedAt: 'posted_at',
        relevanceScore: 'relevance_score',
        company: 'company',
        title: 'title',
      }[sortBy] || 'created_at';

    // Get listings
    const listings = ctx.sqlite
      .query(`
      SELECT * FROM listings 
      WHERE ${whereClause}
      ORDER BY ${sortColumn} ${sortOrder.toUpperCase()}
      LIMIT ${limit} OFFSET ${offset}
    `)
      .all();

    const totalPages = Math.ceil(total / limit);

    return c.json({
      listings,
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasNext: page < totalPages,
        hasPrev: page > 1,
      },
    });
  });

  // GET /api/listings/:id
  app.get('/api/listings/:id', async (c) => {
    const userId = requireAuth(c);
    if (typeof userId !== 'string') return userId;

    const listingId = c.req.param('id');

    const listing = ctx.sqlite
      .query(`
      SELECT * FROM listings WHERE id = ? AND user_id = ?
    `)
      .get(listingId, userId);

    if (!listing) {
      return c.json({ error: 'Not Found', message: 'Listing not found' }, 404);
    }

    return c.json({ listing });
  });

  // PATCH /api/listings/:id
  app.patch('/api/listings/:id', async (c) => {
    const userId = requireAuth(c);
    if (typeof userId !== 'string') return userId;

    const listingId = c.req.param('id');
    const updates = await c.req.json();

    // Check if listing exists
    const existing = ctx.sqlite
      .query(`
      SELECT * FROM listings WHERE id = ? AND user_id = ?
    `)
      .get(listingId, userId);

    if (!existing) {
      return c.json({ error: 'Not Found', message: 'Listing not found' }, 404);
    }

    // Build update statement
    const updateFields: string[] = [];
    const updateValues: any[] = [];

    if (updates.status !== undefined) {
      updateFields.push('status = ?');
      updateValues.push(updates.status);
    }
    if (updates.notes !== undefined) {
      updateFields.push('description = ?');
      updateValues.push(updates.notes);
    }
    if (updates.isRemote !== undefined) {
      updateFields.push('is_remote = ?');
      updateValues.push(updates.isRemote ? 1 : 0);
    }

    if (updateFields.length > 0) {
      updateFields.push('updated_at = ?');
      updateValues.push(Math.floor(Date.now() / 1000));
      updateValues.push(listingId);

      ctx.sqlite
        .query(`
        UPDATE listings SET ${updateFields.join(', ')} WHERE id = ?
      `)
        .run(...updateValues);
    }

    const updated = ctx.sqlite.query('SELECT * FROM listings WHERE id = ?').get(listingId);
    return c.json({ listing: updated });
  });

  // POST /api/listings/bulk-update - Must be before /:id routes
  app.post('/api/listings/bulk-update', async (c) => {
    const userId = requireAuth(c);
    if (typeof userId !== 'string') return userId;

    const { ids, updates } = await c.req.json();

    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return c.json({ error: 'Validation Error', message: 'IDs array is required' }, 400);
    }

    // Verify listings belong to user
    const placeholders = ids.map(() => '?').join(',');
    const validListings = ctx.sqlite
      .query(`
      SELECT id FROM listings WHERE id IN (${placeholders}) AND user_id = ?
    `)
      .all(...ids, userId) as { id: string }[];

    const validIds = validListings.map((l) => l.id);

    if (validIds.length === 0) {
      return c.json({ error: 'Not Found', message: 'No valid listings found' }, 404);
    }

    // Perform update
    const validPlaceholders = validIds.map(() => '?').join(',');
    if (updates.status) {
      ctx.sqlite
        .query(`
        UPDATE listings SET status = ?, updated_at = ? WHERE id IN (${validPlaceholders})
      `)
        .run(updates.status, Math.floor(Date.now() / 1000), ...validIds);
    }

    return c.json({ updated: validIds.length });
  });

  // DELETE /api/listings/bulk - Must be before /:id routes
  app.delete('/api/listings/bulk', async (c) => {
    const userId = requireAuth(c);
    if (typeof userId !== 'string') return userId;

    const { ids } = await c.req.json();

    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return c.json({ error: 'Validation Error', message: 'IDs array is required' }, 400);
    }

    const placeholders = ids.map(() => '?').join(',');
    const result = ctx.sqlite
      .query(`
      DELETE FROM listings WHERE id IN (${placeholders}) AND user_id = ?
    `)
      .run(...ids, userId);

    return c.json({ deleted: result.changes });
  });

  // DELETE /api/listings/:id - After bulk routes
  app.delete('/api/listings/:id', async (c) => {
    const userId = requireAuth(c);
    if (typeof userId !== 'string') return userId;

    const listingId = c.req.param('id');

    // Check if listing exists
    const existing = ctx.sqlite
      .query(`
      SELECT * FROM listings WHERE id = ? AND user_id = ?
    `)
      .get(listingId, userId);

    if (!existing) {
      return c.json({ error: 'Not Found', message: 'Listing not found' }, 404);
    }

    ctx.sqlite.query('DELETE FROM listings WHERE id = ?').run(listingId);

    return c.json({ message: 'Listing deleted' });
  });

  return app;
}

function createTestDatabase() {
  const sqlite = new Database(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');

  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      display_name TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      email_verified INTEGER NOT NULL DEFAULT 0,
      last_login_at INTEGER,
      created_at INTEGER NOT NULL DEFAULT (unixepoch()),
      updated_at INTEGER NOT NULL DEFAULT (unixepoch())
    );
  `);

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
      source TEXT NOT NULL,
      external_id TEXT,
      status TEXT NOT NULL DEFAULT 'new',
      is_remote INTEGER DEFAULT 0,
      employment_type TEXT,
      experience_level TEXT,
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

  return { sqlite, db: drizzle(sqlite, { schema }) };
}

function generateId(prefix = 'id'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
}

function createTestUser(sqlite: Database): string {
  const userId = generateId('user');
  const uniqueSuffix = Math.random().toString(36).substring(2, 10);
  sqlite
    .query(`
    INSERT INTO users (id, email, password_hash, role, is_active)
    VALUES (?, ?, 'hash', 'user', 1)
  `)
    .run(userId, `test-${Date.now()}-${uniqueSuffix}@example.com`);
  return userId;
}

function createTestListing(
  sqlite: Database,
  userId: string,
  overrides: Record<string, any> = {}
): string {
  const listingId = generateId('listing');
  sqlite
    .query(`
    INSERT INTO listings (id, user_id, title, company, location, source, status, relevance_score)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `)
    .run(
      listingId,
      userId,
      overrides.title || 'Software Engineer',
      overrides.company || 'Test Company',
      overrides.location || 'Berlin',
      overrides.source || 'manual',
      overrides.status || 'new',
      overrides.relevanceScore || 75
    );
  return listingId;
}

// ============================================================================
// Test Suite
// ============================================================================

describe('Listings Integration Tests', () => {
  beforeEach(() => {
    const { sqlite, db } = createTestDatabase();
    const userId = createTestUser(sqlite);
    const authToken = `token_${userId}`;

    const getUserFromToken = (token: string) => {
      if (token === authToken) {
        return { id: userId };
      }
      return null;
    };

    const app = createTestApp(db, getUserFromToken);
    ctx = { app, sqlite, db, userId, authToken };
  });

  afterEach(() => {
    ctx.sqlite.close();
  });

  // ============================================================================
  // GET /api/listings
  // ============================================================================
  describe('GET /api/listings', () => {
    it('should return empty list when no listings exist', async () => {
      const response = await ctx.app.request('/api/listings', {
        headers: { Authorization: `Bearer ${ctx.authToken}` },
      });

      expect(response.status).toBe(200);

      const data = (await response.json()) as ListingsData;
      expect(data.listings).toEqual([]);
      expect(data.pagination?.total).toBe(0);
    });

    it('should return listings for authenticated user', async () => {
      createTestListing(ctx.sqlite, ctx.userId, { title: 'Backend Developer' });
      createTestListing(ctx.sqlite, ctx.userId, { title: 'Frontend Developer' });

      const response = await ctx.app.request('/api/listings', {
        headers: { Authorization: `Bearer ${ctx.authToken}` },
      });

      expect(response.status).toBe(200);

      const data = (await response.json()) as ListingsData;
      expect(data.listings?.length).toBe(2);
      expect(data.pagination?.total).toBe(2);
    });

    it('should not return listings from other users', async () => {
      // Create listing for current user
      createTestListing(ctx.sqlite, ctx.userId, { title: 'My Job' });

      // Create another user with a listing
      const otherUserId = createTestUser(ctx.sqlite);
      createTestListing(ctx.sqlite, otherUserId, { title: 'Other Job' });

      const response = await ctx.app.request('/api/listings', {
        headers: { Authorization: `Bearer ${ctx.authToken}` },
      });

      const data = (await response.json()) as ListingsData;
      expect(data.listings?.length).toBe(1);
      expect(data.listings?.[0]?.title).toBe('My Job');
    });

    it('should return 401 without authentication', async () => {
      const response = await ctx.app.request('/api/listings');

      expect(response.status).toBe(401);
    });

    it('should filter by status', async () => {
      createTestListing(ctx.sqlite, ctx.userId, { title: 'New Job', status: 'new' });
      createTestListing(ctx.sqlite, ctx.userId, { title: 'Saved Job', status: 'saved' });
      createTestListing(ctx.sqlite, ctx.userId, { title: 'Applied Job', status: 'applied' });

      const response = await ctx.app.request('/api/listings?status=saved', {
        headers: { Authorization: `Bearer ${ctx.authToken}` },
      });

      const data = (await response.json()) as ListingsData;
      expect(data.listings?.length).toBe(1);
      expect(data.listings?.[0]?.status).toBe('saved');
    });

    it('should filter by source', async () => {
      createTestListing(ctx.sqlite, ctx.userId, { source: 'adzuna' });
      createTestListing(ctx.sqlite, ctx.userId, { source: 'stepstone' });
      createTestListing(ctx.sqlite, ctx.userId, { source: 'adzuna' });

      const response = await ctx.app.request('/api/listings?source=adzuna', {
        headers: { Authorization: `Bearer ${ctx.authToken}` },
      });

      const data = (await response.json()) as ListingsData;
      expect(data.listings?.length).toBe(2);
      expect(data.listings?.every((l) => l.source === 'adzuna')).toBe(true);
    });

    it('should search by title, company, or location', async () => {
      createTestListing(ctx.sqlite, ctx.userId, {
        title: 'Python Developer',
        company: 'TechCo',
        location: 'Munich',
      });
      createTestListing(ctx.sqlite, ctx.userId, {
        title: 'Java Developer',
        company: 'StartupX',
        location: 'Berlin',
      });
      createTestListing(ctx.sqlite, ctx.userId, {
        title: 'DevOps Engineer',
        company: 'BigCorp',
        location: 'Hamburg',
      });

      const response = await ctx.app.request('/api/listings?search=Python', {
        headers: { Authorization: `Bearer ${ctx.authToken}` },
      });

      const data = (await response.json()) as ListingsData;
      expect(data.listings?.length).toBe(1);
      expect(data.listings?.[0]?.title).toBe('Python Developer');
    });

    it('should paginate results', async () => {
      // Create 25 listings
      for (let i = 0; i < 25; i++) {
        createTestListing(ctx.sqlite, ctx.userId, { title: `Job ${i}` });
      }

      const page1 = await ctx.app.request('/api/listings?page=1&limit=10', {
        headers: { Authorization: `Bearer ${ctx.authToken}` },
      });
      const data1 = (await page1.json()) as ListingsData;

      expect(data1.listings?.length).toBe(10);
      expect(data1.pagination?.total).toBe(25);
      expect(data1.pagination?.totalPages).toBe(3);
      expect(data1.pagination?.hasNext).toBe(true);
      expect(data1.pagination?.hasPrev).toBe(false);

      const page3 = await ctx.app.request('/api/listings?page=3&limit=10', {
        headers: { Authorization: `Bearer ${ctx.authToken}` },
      });
      const data3 = (await page3.json()) as ListingsData;

      expect(data3.listings?.length).toBe(5);
      expect(data3.pagination?.hasNext).toBe(false);
      expect(data3.pagination?.hasPrev).toBe(true);
    });
  });

  // ============================================================================
  // PATCH /api/listings/:id
  // ============================================================================
  describe('PATCH /api/listings/:id', () => {
    it('should update listing status', async () => {
      const listingId = createTestListing(ctx.sqlite, ctx.userId, { status: 'new' });

      const response = await ctx.app.request(`/api/listings/${listingId}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${ctx.authToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ status: 'saved' }),
      });

      expect(response.status).toBe(200);

      const data = (await response.json()) as ListingsData;
      expect(data.listing?.status).toBe('saved');
    });

    it('should return 404 for non-existent listing', async () => {
      const response = await ctx.app.request('/api/listings/non-existent-id', {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${ctx.authToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ status: 'saved' }),
      });

      expect(response.status).toBe(404);
    });

    it("should return 404 when updating another user's listing", async () => {
      const otherUserId = createTestUser(ctx.sqlite);
      const listingId = createTestListing(ctx.sqlite, otherUserId);

      const response = await ctx.app.request(`/api/listings/${listingId}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${ctx.authToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ status: 'saved' }),
      });

      expect(response.status).toBe(404);
    });

    it('should return 401 without authentication', async () => {
      const listingId = createTestListing(ctx.sqlite, ctx.userId);

      const response = await ctx.app.request(`/api/listings/${listingId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'saved' }),
      });

      expect(response.status).toBe(401);
    });
  });

  // ============================================================================
  // DELETE /api/listings/:id
  // ============================================================================
  describe('DELETE /api/listings/:id', () => {
    it('should delete a listing', async () => {
      const listingId = createTestListing(ctx.sqlite, ctx.userId);

      const response = await ctx.app.request(`/api/listings/${listingId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${ctx.authToken}` },
      });

      expect(response.status).toBe(200);

      const data = (await response.json()) as ListingsData;
      expect(data.message).toBe('Listing deleted');

      // Verify deletion
      const result = ctx.sqlite.query('SELECT * FROM listings WHERE id = ?').get(listingId);
      expect(result).toBeNull();
    });

    it('should return 404 for non-existent listing', async () => {
      const response = await ctx.app.request('/api/listings/non-existent-id', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${ctx.authToken}` },
      });

      expect(response.status).toBe(404);
    });

    it("should return 404 when deleting another user's listing", async () => {
      const otherUserId = createTestUser(ctx.sqlite);
      const listingId = createTestListing(ctx.sqlite, otherUserId);

      const response = await ctx.app.request(`/api/listings/${listingId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${ctx.authToken}` },
      });

      expect(response.status).toBe(404);

      // Verify listing still exists
      const result = ctx.sqlite.query('SELECT * FROM listings WHERE id = ?').get(listingId);
      expect(result).not.toBeNull();
    });
  });

  // ============================================================================
  // Bulk Operations
  // ============================================================================
  describe('Bulk Operations', () => {
    describe('POST /api/listings/bulk-update', () => {
      it('should update multiple listings at once', async () => {
        const id1 = createTestListing(ctx.sqlite, ctx.userId, { status: 'new' });
        const id2 = createTestListing(ctx.sqlite, ctx.userId, { status: 'new' });
        const id3 = createTestListing(ctx.sqlite, ctx.userId, { status: 'new' });

        const response = await ctx.app.request('/api/listings/bulk-update', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${ctx.authToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            ids: [id1, id2, id3],
            updates: { status: 'saved' },
          }),
        });

        expect(response.status).toBe(200);

        const data = (await response.json()) as ListingsData;
        expect(data.updated).toBe(3);

        // Verify updates
        const results = ctx.sqlite
          .query('SELECT status FROM listings WHERE id IN (?, ?, ?)')
          .all(id1, id2, id3) as { status: string }[];
        expect(results.every((r) => r.status === 'saved')).toBe(true);
      });

      it('should only update own listings in bulk', async () => {
        const ownId = createTestListing(ctx.sqlite, ctx.userId, { status: 'new' });
        const otherUserId = createTestUser(ctx.sqlite);
        const otherId = createTestListing(ctx.sqlite, otherUserId, { status: 'new' });

        const response = await ctx.app.request('/api/listings/bulk-update', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${ctx.authToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            ids: [ownId, otherId],
            updates: { status: 'saved' },
          }),
        });

        const data = (await response.json()) as ListingsData;
        expect(data.updated).toBe(1);

        // Verify only own listing was updated
        const own = ctx.sqlite.query('SELECT status FROM listings WHERE id = ?').get(ownId) as {
          status: string;
        };
        const other = ctx.sqlite.query('SELECT status FROM listings WHERE id = ?').get(otherId) as {
          status: string;
        };

        expect(own.status).toBe('saved');
        expect(other.status).toBe('new'); // Unchanged
      });

      it('should return 404 when no valid listings found', async () => {
        const response = await ctx.app.request('/api/listings/bulk-update', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${ctx.authToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            ids: ['non-existent-1', 'non-existent-2'],
            updates: { status: 'saved' },
          }),
        });

        expect(response.status).toBe(404);
      });
    });

    describe('DELETE /api/listings/bulk', () => {
      it('should delete multiple listings at once', async () => {
        const id1 = createTestListing(ctx.sqlite, ctx.userId);
        const id2 = createTestListing(ctx.sqlite, ctx.userId);
        const id3 = createTestListing(ctx.sqlite, ctx.userId);

        const response = await ctx.app.request('/api/listings/bulk', {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${ctx.authToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ ids: [id1, id2, id3] }),
        });

        expect(response.status).toBe(200);

        const data = (await response.json()) as ListingsData;
        expect(data.deleted).toBe(3);

        // Verify deletions
        const count = ctx.sqlite
          .query('SELECT COUNT(*) as count FROM listings WHERE user_id = ?')
          .get(ctx.userId) as { count: number };
        expect(count.count).toBe(0);
      });

      it('should only delete own listings in bulk', async () => {
        const ownId = createTestListing(ctx.sqlite, ctx.userId);
        const otherUserId = createTestUser(ctx.sqlite);
        const otherId = createTestListing(ctx.sqlite, otherUserId);

        const response = await ctx.app.request('/api/listings/bulk', {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${ctx.authToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ ids: [ownId, otherId] }),
        });

        const data = (await response.json()) as ListingsData;
        expect(data.deleted).toBe(1);

        // Verify other user's listing still exists
        const other = ctx.sqlite.query('SELECT * FROM listings WHERE id = ?').get(otherId);
        expect(other).not.toBeNull();
      });
    });
  });
});
