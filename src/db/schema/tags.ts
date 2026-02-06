/**
 * Tags and Job Listing Tags Table Schemas
 * Enables user-defined tagging of job listings
 */

import { sql } from 'drizzle-orm';
import { index, integer, primaryKey, sqliteTable, text, unique } from 'drizzle-orm/sqlite-core';
import { listings } from './listings';
import { users } from './users';

/**
 * Tags table
 * User-defined tags for organizing job listings
 */
export const tags = sqliteTable(
  'tags',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    color: text('color').default('#6366f1'), // Default indigo color
    description: text('description'),
    usageCount: integer('usage_count').notNull().default(0),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull().default(sql`(unixepoch())`),
  },
  (table) => ({
    userIdIdx: index('tags_user_id_idx').on(table.userId),
    nameIdx: index('tags_name_idx').on(table.name),
    userNameIdx: index('tags_user_name_idx').on(table.userId, table.name),
    // Prevent duplicate tag names per user
    uniqueUserTag: unique('unique_user_tag').on(table.userId, table.name),
  })
);

/**
 * Job Listing Tags junction table
 * Many-to-many relationship between listings and tags
 */
export const jobListingTags = sqliteTable(
  'job_listing_tags',
  {
    listingId: text('listing_id')
      .notNull()
      .references(() => listings.id, { onDelete: 'cascade' }),
    tagId: text('tag_id')
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' }),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.listingId, table.tagId] }),
    listingIdIdx: index('job_listing_tags_listing_id_idx').on(table.listingId),
    tagIdIdx: index('job_listing_tags_tag_id_idx').on(table.tagId),
  })
);
