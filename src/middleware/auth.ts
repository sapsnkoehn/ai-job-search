/**
 * Authentication Middleware
 * Validates sessions and protects routes
 */

import type { MiddlewareHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { Session, User } from 'lucia';
// Import lucia to ensure type augmentation is applied
import { lucia } from '../auth/lucia';

/**
 * User with role attribute (from our lucia configuration)
 */
interface AuthenticatedUser extends User {
  role: 'user' | 'admin';
}

/**
 * Extended context variables for authenticated routes
 */
export interface AuthVariables {
  user: AuthenticatedUser;
  session: Session;
  userId: string;
}

/**
 * Extract session ID from request
 * Checks Authorization header first, then falls back to cookie
 */
function getSessionId(c: { req: { header: (name: string) => string | undefined } }): string | null {
  // Check Authorization header (Bearer token)
  const authHeader = c.req.header('Authorization');
  if (authHeader?.startsWith('Bearer ')) {
    return authHeader.slice(7);
  }

  // Fall back to cookie
  const cookieHeader = c.req.header('Cookie');
  if (cookieHeader) {
    const sessionCookie = lucia.readSessionCookie(cookieHeader);
    if (sessionCookie) {
      return sessionCookie;
    }
  }

  return null;
}

/**
 * Authentication middleware
 * Validates the session and sets user/session on context
 * Returns 401 for invalid or missing sessions
 */
export const authMiddleware: MiddlewareHandler<{ Variables: AuthVariables }> = async (c, next) => {
  const sessionId = getSessionId(c);

  if (!sessionId) {
    throw new HTTPException(401, { message: 'Authentication required' });
  }

  const { session, user } = await lucia.validateSession(sessionId);

  if (!session || !user) {
    // Clear invalid session cookie
    const blankCookie = lucia.createBlankSessionCookie();
    c.header('Set-Cookie', blankCookie.serialize());

    throw new HTTPException(401, { message: 'Invalid or expired session' });
  }

  // Refresh session if needed
  if (session.fresh) {
    const sessionCookie = lucia.createSessionCookie(session.id);
    c.header('Set-Cookie', sessionCookie.serialize());
  }

  // Set variables on context
  c.set('user', user);
  c.set('session', session);
  c.set('userId', user.id);

  await next();
};

/**
 * Optional authentication middleware
 * Sets user/session on context if valid session exists, but doesn't require it
 */
export const optionalAuthMiddleware: MiddlewareHandler<{
  Variables: Partial<AuthVariables>;
}> = async (c, next) => {
  const sessionId = getSessionId(c);

  if (sessionId) {
    const { session, user } = await lucia.validateSession(sessionId);

    if (session && user) {
      // Refresh session if needed
      if (session.fresh) {
        const sessionCookie = lucia.createSessionCookie(session.id);
        c.header('Set-Cookie', sessionCookie.serialize());
      }

      c.set('user', user);
      c.set('session', session);
      c.set('userId', user.id);
    }
  }

  await next();
};

/**
 * Admin-only middleware
 * Must be used after authMiddleware
 * Returns 403 if user is not an admin
 */
export const adminMiddleware: MiddlewareHandler<{ Variables: AuthVariables }> = async (c, next) => {
  const user = c.get('user');

  if (!user) {
    throw new HTTPException(401, { message: 'Authentication required' });
  }

  if (user.role !== 'admin') {
    throw new HTTPException(403, { message: 'Admin access required' });
  }

  await next();
};
