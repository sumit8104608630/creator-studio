import type { NextFunction, Request, Response } from 'express';
import { query } from '../db/pool.js';
import { SESSION_COOKIE_NAME, sha256Hex } from '../lib/tokens.js';
import { AppError } from './errorHandler.js';

export interface AuthenticatedUser {
  id: string;
  email: string;
  isVerified: boolean;
  verifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuthenticatedSession {
  id: string;
  userId: string;
  csrfTokenHash: string;
  expiresAt: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      authUser?: AuthenticatedUser;
      authSession?: AuthenticatedSession;
    }
  }
}

interface SessionLookupRow {
  session_id: string;
  session_csrf_token_hash: string;
  session_expires_at: Date | string;
  user_id: string;
  email: string;
  is_verified: boolean;
  verified_at: Date | string | null;
  user_created_at: Date | string;
  user_updated_at: Date | string;
}

function toIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export async function requireAuth(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const rawCookie = req.cookies?.[SESSION_COOKIE_NAME] as unknown;
    if (typeof rawCookie !== 'string' || rawCookie.trim().length < 16) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
    }

    const tokenHash = sha256Hex(rawCookie);
    const result = await query<SessionLookupRow>(
      `
      SELECT
        s.id AS session_id,
        s.csrf_token_hash AS session_csrf_token_hash,
        s.expires_at AS session_expires_at,
        u.id AS user_id,
        u.email,
        u.is_verified,
        u.verified_at,
        u.created_at AS user_created_at,
        u.updated_at AS user_updated_at
      FROM user_sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1
        AND s.revoked_at IS NULL
        AND s.expires_at > NOW()
      LIMIT 1
      `,
      [tokenHash],
    );

    const row = result.rows[0];
    if (!row || !row.is_verified) {
      throw new AppError(401, 'UNAUTHORIZED', 'Session is invalid or expired');
    }

    req.authSession = {
      id: row.session_id,
      userId: row.user_id,
      csrfTokenHash: row.session_csrf_token_hash,
      expiresAt: toIsoString(row.session_expires_at),
    };
    req.authUser = {
      id: row.user_id,
      email: row.email,
      isVerified: row.is_verified,
      verifiedAt: row.verified_at ? toIsoString(row.verified_at) : null,
      createdAt: toIsoString(row.user_created_at),
      updatedAt: toIsoString(row.user_updated_at),
    };

    next();
  } catch (err) {
    next(err);
  }
}
