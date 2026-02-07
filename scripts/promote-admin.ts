#!/usr/bin/env bun
/**
 * Admin Promotion Script
 * Promotes an existing user to admin role
 *
 * Usage: bun run scripts/promote-admin.ts <email>
 */

import { eq } from 'drizzle-orm';
import { db } from '../src/db';
import { users } from '../src/db/schema';

const email = process.argv[2];

if (!email) {
  console.error('Usage: bun run scripts/promote-admin.ts <email>');
  console.error('       bun run admin:promote <email>');
  process.exit(1);
}

async function promoteToAdmin(email: string): Promise<void> {
  try {
    // Find user by email
    const user = await db.select().from(users).where(eq(users.email, email)).limit(1);

    if (user.length === 0) {
      console.error(`Error: User with email "${email}" not found`);
      process.exit(1);
    }

    const currentUser = user[0];

    if (currentUser.role === 'admin') {
      console.log(`User "${email}" is already an admin`);
      process.exit(0);
    }

    // Promote user to admin
    await db.update(users).set({ role: 'admin' }).where(eq(users.email, email));

    console.log(`Successfully promoted "${email}" to admin`);
  } catch (error) {
    console.error('Failed to promote user:', error);
    process.exit(1);
  }
}

promoteToAdmin(email);
