/**
 * Notification Configurations Table Schema
 * Stores user notification preferences and webhook configurations
 */

import { sql } from 'drizzle-orm';
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { users } from './users';

/**
 * Digest frequency enum values
 */
export const digestFrequencies = ['realtime', 'hourly', 'daily', 'weekly', 'never'] as const;
export type DigestFrequency = (typeof digestFrequencies)[number];

/**
 * Notification configurations table
 * One-to-one relationship with users table
 * Stores notification channel settings and preferences
 */
export const notificationConfigs = sqliteTable('notification_configs', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  // Discord integration
  discordWebhookUrl: text('discord_webhook_url'),
  discordEnabled: integer('discord_enabled', { mode: 'boolean' }).notNull().default(false),
  // Email notifications
  emailEnabled: integer('email_enabled', { mode: 'boolean' }).notNull().default(true),
  // Digest settings
  digestFrequency: text('digest_frequency', { enum: digestFrequencies }).notNull().default('daily'),
  lastNotificationAt: integer('last_notification_at', { mode: 'timestamp' }),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull().default(sql`(unixepoch())`),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull().default(sql`(unixepoch())`),
});
