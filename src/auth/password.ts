/**
 * Password Utilities
 * Secure password hashing and verification using Argon2id
 */

import { Argon2id } from 'oslo/password';

/**
 * Argon2id hasher instance
 * Configured with secure defaults for password hashing
 */
const argon2id = new Argon2id();

/**
 * Hash a password using Argon2id
 * @param password - Plain text password to hash
 * @returns Hashed password string
 */
export async function hashPassword(password: string): Promise<string> {
  return await argon2id.hash(password);
}

/**
 * Verify a password against a hash
 * @param hash - Stored password hash
 * @param password - Plain text password to verify
 * @returns True if password matches, false otherwise
 */
export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  return await argon2id.verify(hash, password);
}
