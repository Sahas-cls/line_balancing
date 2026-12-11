/**
 * Sign-in and registration.
 *
 *   GET  /factories   active factories for the registration form (public)
 *   POST /register    { username, email, password, factoryId? }  creates the user and signs in
 *   POST /login       { email, password, client? }
 *                     An account made before email sign-in, with no email yet, may give its username instead.
 *                     client 'mobile': the token is also returned in the body, for `Authorization: Bearer <token>`.
 *   POST /logout      ends every session of the current user
 *   GET  /me          the signed-in user, or 401
 *
 * The first user ever registered becomes ADMIN; everyone after that is a USER.
 */
import { Router, type RequestHandler } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { HttpError, validationError } from '../lib/errors.js';
import { clearSessionCookie, createToken, readSessionToken, setSessionCookie, verifyToken } from './session.js';
import { toPermissionMap, type PermissionMap } from './permissions.js';

const BCRYPT_ROUNDS = 12;

const userSelect = {
  id: true,
  username: true,
  email: true,
  role: true,
  lastLoginAt: true,
  factory: { select: { id: true, code: true, name: true } },
  permissions: { select: { page: true, canView: true, canAdd: true, canEdit: true, canDelete: true } },
} satisfies Prisma.UserSelect;
type UserRow = Prisma.UserGetPayload<{ select: typeof userSelect }>;
export type AuthUser = Omit<UserRow, 'permissions'> & { permissions: PermissionMap };

/** ADMIN users get no map: they may do everything. */
const toAuthUser = ({ permissions, ...u }: UserRow): AuthUser => ({
  ...u,
  permissions: u.role === 'ADMIN' ? {} : toPermissionMap(permissions),
});

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

const username = z
  .string({ required_error: 'Enter a username' })
  .trim()
  .toLowerCase()
  .min(3, 'Use at least 3 characters')
  .max(40, 'Use at most 40 characters')
  .regex(/^[a-z0-9._-]+$/, 'Use letters, numbers, dots, dashes or underscores');

export const email = z
  .string({ required_error: 'Enter your email' })
  .trim()
  .toLowerCase()
  .min(1, 'Enter your email')
  .max(254, 'Use at most 254 characters')
  .email('Enter a valid email address');

const registerBody = z.object({
  username,
  email,
  password: z
    .string({ required_error: 'Enter a password' })
    .min(8, 'Use at least 8 characters')
    // bcrypt only reads the first 72 bytes.
    .refine((p) => Buffer.byteLength(p) <= 72, 'Use at most 72 characters'),
  factoryId: z.preprocess((v) => (v === '' || v == null ? undefined : v), z.coerce.number().int().positive().optional()),
});

const loginBody = z.object({
  email: z.string({ required_error: 'Enter your email' }).trim().toLowerCase().min(1, 'Enter your email').max(254),
  password: z.string({ required_error: 'Enter your password' }).min(1, 'Enter your password'),
  client: z.enum(['web', 'mobile']).default('web'),
});

/* ---------- brute-force guard: per IP + username, in memory ---------- */
const MAX_FAILURES = 8;
const LOCK_WINDOW_MS = 15 * 60 * 1000;
const failures = new Map<string, { count: number; first: number }>();

function checkLocked(key: string) {
  const f = failures.get(key);
  if (!f) return;
  if (Date.now() - f.first > LOCK_WINDOW_MS) return void failures.delete(key);
  if (f.count >= MAX_FAILURES) {
    throw new HttpError(429, 'Too many failed sign-in attempts. Try again in 15 minutes.', 'TOO_MANY_ATTEMPTS');
  }
}
function recordFailure(key: string) {
  const f = failures.get(key);
  if (!f || Date.now() - f.first > LOCK_WINDOW_MS) failures.set(key, { count: 1, first: Date.now() });
  else f.count++;
}

// Compared against when the username does not exist, so both paths take the same time.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', BCRYPT_ROUNDS);

/* ---------- middleware ---------- */
export const requireAuth: RequestHandler = async (req, _res, next) => {
  const claims = verifyToken(readSessionToken(req) ?? '');
  if (!claims) throw new HttpError(401, 'Please sign in to continue', 'UNAUTHENTICATED');
  const user = await prisma.user.findFirst({
    where: { id: claims.uid, deletedAt: null, isActive: true },
    select: { ...userSelect, lastSignoutAt: true },
  });
  if (!user || (user.lastSignoutAt && claims.iat <= user.lastSignoutAt.getTime())) {
    throw new HttpError(401, 'Your session has ended. Please sign in again.', 'UNAUTHENTICATED');
  }
  const { lastSignoutAt: _, ...row } = user;
  req.user = toAuthUser(row);
  next();
};

/* ---------- routes ---------- */
export const authRouter = Router();

authRouter.get('/factories', async (_req, res) => {
  const items = await prisma.factory.findMany({
    where: { deletedAt: null, isActive: true },
    orderBy: { code: 'asc' },
    select: { id: true, code: true, name: true },
  });
  res.json({ items });
});

authRouter.post('/register', async (req, res) => {
  const body = registerBody.parse(req.body);

  if (body.factoryId) {
    const factory = await prisma.factory.findFirst({ where: { id: body.factoryId, deletedAt: null, isActive: true } });
    if (!factory) throw validationError({ factoryId: 'Choose an active factory' });
  }
  if (await prisma.user.findUnique({ where: { username: body.username } })) {
    throw new HttpError(409, 'That username is already taken', 'DUPLICATE', { username: 'That username is already taken' });
  }
  if (await prisma.user.findUnique({ where: { email: body.email } })) {
    throw new HttpError(409, 'An account with that email already exists', 'DUPLICATE', { email: 'An account with that email already exists' });
  }

  const passwordHash = await bcrypt.hash(body.password, BCRYPT_ROUNDS);
  const now = new Date();
  const user = await prisma.$transaction(async (tx) => {
    const isFirst = (await tx.user.count()) === 0;
    return tx.user.create({
      data: {
        username: body.username,
        email: body.email,
        passwordHash,
        factoryId: body.factoryId ?? null,
        role: isFirst ? 'ADMIN' : 'USER',
        lastLoginAt: now,
      },
      select: userSelect,
    });
  });

  setSessionCookie(req, res, createToken(user.id, now.getTime()));
  res.status(201).json({ user: toAuthUser(user) });
});

authRouter.post('/login', async (req, res) => {
  const body = loginBody.parse(req.body);
  const key = `${req.ip}|${body.email}`;
  checkLocked(key);

  // Usernames cannot contain '@': without one, this is an older account that has no email yet.
  const found = await prisma.user.findFirst({
    where: body.email.includes('@') ? { email: body.email, deletedAt: null } : { username: body.email, email: null, deletedAt: null },
    select: { id: true, passwordHash: true, isActive: true },
  });
  const ok = await bcrypt.compare(body.password, found?.passwordHash ?? DUMMY_HASH);
  if (!found || !ok) {
    recordFailure(key);
    throw new HttpError(401, 'Incorrect email or password', 'BAD_CREDENTIALS');
  }
  if (!found.isActive) throw new HttpError(403, 'This account is disabled. Ask an administrator.', 'DISABLED');
  failures.delete(key);

  const now = new Date();
  const user = await prisma.user.update({ where: { id: found.id }, data: { lastLoginAt: now }, select: userSelect });
  const token = createToken(user.id, now.getTime());
  if (body.client === 'mobile') {
    res.json({ user: toAuthUser(user), token });
    return;
  }
  setSessionCookie(req, res, token);
  res.json({ user: toAuthUser(user) });
});

authRouter.post('/logout', async (req, res) => {
  const claims = verifyToken(readSessionToken(req) ?? '');
  if (claims) {
    await prisma.user.updateMany({ where: { id: claims.uid }, data: { lastSignoutAt: new Date() } });
  }
  clearSessionCookie(req, res);
  res.status(204).end();
});

authRouter.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

/** After requireAuth: only ADMIN users may continue. */
export const requireAdmin: RequestHandler = (req, _res, next) => {
  if (req.user?.role !== 'ADMIN') throw new HttpError(403, 'Only an administrator can change this', 'FORBIDDEN');
  next();
};
