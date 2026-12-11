/**
 * Stateless session tokens in an HttpOnly cookie.
 *
 * Token = base64url(JSON { uid, iat }) + "." + HMAC-SHA256(payload, AUTH_SECRET).
 * A token is accepted when the signature matches, it is younger than SESSION_TTL_MS, and it was issued after the
 * user's lastSignoutAt (so signing out ends every session of that user).
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';

export const COOKIE_NAME = 'lineiq_session';
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // one long shift

function loadSecret(): string {
  const s = process.env.AUTH_SECRET?.trim();
  if (s && s.length >= 32) return s;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('AUTH_SECRET must be set (at least 32 characters) in production');
  }
  console.warn('AUTH_SECRET is not set: using a random secret, so sessions end when the API restarts.');
  return randomBytes(32).toString('hex');
}
const SECRET = loadSecret();

const sign = (payload: string) => createHmac('sha256', SECRET).update(payload).digest('base64url');

export interface SessionClaims {
  uid: number;
  iat: number;
}

export function createToken(uid: number, now = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({ uid, iat: now } satisfies SessionClaims)).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

export function verifyToken(token: string, now = Date.now()): SessionClaims | null {
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString()) as SessionClaims;
    if (!Number.isInteger(claims.uid) || typeof claims.iat !== 'number') return null;
    if (claims.iat > now + 60_000 || now - claims.iat > SESSION_TTL_MS) return null;
    return claims;
  } catch {
    return null;
  }
}

/** The session token: the web app's cookie, or `Authorization: Bearer <token>` from the mobile app. */
export function readSessionToken(req: Request): string | undefined {
  const auth = req.headers.authorization;
  if (auth?.startsWith('Bearer ')) return auth.slice(7).trim() || undefined;
  return readSessionCookie(req);
}

export function readSessionCookie(req: Request): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === COOKIE_NAME) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return undefined;
}

const cookieOptions = (req: Request) => ({
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: req.secure,
  path: '/api',
});

export function setSessionCookie(req: Request, res: Response, token: string) {
  res.cookie(COOKIE_NAME, token, { ...cookieOptions(req), maxAge: SESSION_TTL_MS });
}

export function clearSessionCookie(req: Request, res: Response) {
  res.clearCookie(COOKIE_NAME, cookieOptions(req));
}
