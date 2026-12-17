import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env.js';
import { CSRF_COOKIE_NAME, sha256Hex, timingSafeEqualHex } from '../lib/tokens.js';
import { AppError } from './errorHandler.js';

const allowedOrigin = new URL(env.WEB_URL).origin;

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function extractOriginFromHeader(headerValue: string | undefined): string | null {
  if (!headerValue) return null;
  try {
    return new URL(headerValue).origin;
  } catch {
    return null;
  }
}

/**
 * Validates Origin (or Referer when Origin is absent) on state-changing requests.
 * If requireHeader is true (authenticated browser mutations), rejects requests lacking both valid Origin and Referer unless matching Origin/Referer is present.
 */
export function requireOrigin(options: { requireHeader?: boolean } = {}) {
  const { requireHeader = false } = options;

  return (req: Request, _res: Response, next: NextFunction): void => {
    if (SAFE_METHODS.has(req.method.toUpperCase())) {
      next();
      return;
    }

    const rawOrigin = req.get('origin');
    if (rawOrigin !== undefined) {
      const parsedOrigin = extractOriginFromHeader(rawOrigin);
      if (parsedOrigin !== allowedOrigin) {
        next(new AppError(403, 'INVALID_ORIGIN', 'Request origin is not permitted'));
        return;
      }
      next();
      return;
    }

    const rawReferer = req.get('referer');
    if (rawReferer !== undefined) {
      const parsedReferer = extractOriginFromHeader(rawReferer);
      if (parsedReferer !== allowedOrigin) {
        next(new AppError(403, 'INVALID_ORIGIN', 'Request referer origin is not permitted'));
        return;
      }
      next();
      return;
    }

    if (requireHeader) {
      next(new AppError(403, 'MISSING_ORIGIN', 'Origin or Referer header is required'));
      return;
    }

    next();
  };
}

/**
 * Validates double-submit CSRF token + session-bound csrf_token_hash on authenticated mutations.
 */
export function requireCsrf(req: Request, _res: Response, next: NextFunction): void {
  if (SAFE_METHODS.has(req.method.toUpperCase())) {
    next();
    return;
  }

  const session = req.authSession;
  if (!session) {
    next(new AppError(401, 'UNAUTHORIZED', 'Authenticated session required for CSRF check'));
    return;
  }

  const headerToken = req.get('x-csrf-token');
  const cookieToken = req.cookies?.[CSRF_COOKIE_NAME] as unknown;

  if (
    typeof headerToken !== 'string' ||
    typeof cookieToken !== 'string' ||
    headerToken.length < 16 ||
    !timingSafeEqualHex(headerToken, cookieToken)
  ) {
    next(new AppError(403, 'CSRF_TOKEN_INVALID', 'Missing or invalid CSRF token'));
    return;
  }

  const headerHash = sha256Hex(headerToken);
  if (!timingSafeEqualHex(headerHash, session.csrfTokenHash)) {
    next(new AppError(403, 'CSRF_TOKEN_INVALID', 'CSRF token does not match session'));
    return;
  }

  next();
}
