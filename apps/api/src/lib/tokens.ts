import crypto from 'node:crypto';
import type { CookieOptions, Response } from 'express';
import { env } from '../config/env.js';

export const SESSION_COOKIE_NAME = 'creatiq_session';
export const CSRF_COOKIE_NAME = 'creatiq_csrf';

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function buildBaseCookieOptions(httpOnly: boolean, maxAgeMs: number): CookieOptions {
  return {
    httpOnly,
    sameSite: 'lax',
    secure: env.COOKIE_SECURE || env.NODE_ENV === 'production',
    path: '/',
    maxAge: maxAgeMs,
  };
}

export function setAuthCookies(
  res: Response,
  sessionToken: string,
  csrfToken: string,
  ttlDays: number,
): void {
  const maxAgeMs = ttlDays * 24 * 60 * 60 * 1000;
  res.cookie(SESSION_COOKIE_NAME, sessionToken, buildBaseCookieOptions(true, maxAgeMs));
  res.cookie(CSRF_COOKIE_NAME, csrfToken, buildBaseCookieOptions(false, maxAgeMs));
}

export function clearAuthCookies(res: Response): void {
  const secure = env.COOKIE_SECURE || env.NODE_ENV === 'production';
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    path: '/',
  });
  res.clearCookie(CSRF_COOKIE_NAME, {
    httpOnly: false,
    sameSite: 'lax',
    secure,
    path: '/',
  });
}
