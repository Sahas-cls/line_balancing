/**
 * User access administration (ADMIN only).
 *
 *   GET  /pages                  the pages and the actions each one offers
 *   GET  /                       every user with their role, status and page permissions
 *   PUT  /:id/permissions        { permissions: { [page]: { view, add, edit, delete } } }  replaces the user's grants
 *   PATCH /:id                   { role?, isActive?, email? }  role and status cannot be changed on your own account
 */
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { HttpError } from '../lib/errors.js';
import { PAGES, PAGE_KEYS, toPermissionMap } from '../auth/permissions.js';
import { email } from '../auth/index.js';

export const usersRouter = Router();

const parseId = (raw: string) => {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(404, 'User not found', 'NOT_FOUND');
  return id;
};

async function findUser(id: number) {
  const user = await prisma.user.findFirst({ where: { id, deletedAt: null }, select: { id: true, role: true } });
  if (!user) throw new HttpError(404, 'User not found', 'NOT_FOUND');
  return user;
}

const listSelect = {
  id: true,
  username: true,
  email: true,
  role: true,
  isActive: true,
  lastLoginAt: true,
  createdAt: true,
  factory: { select: { id: true, code: true, name: true } },
  permissions: { select: { page: true, canView: true, canAdd: true, canEdit: true, canDelete: true } },
} as const;

usersRouter.get('/pages', (_req, res) => {
  res.json({ items: PAGES });
});

usersRouter.get('/', async (_req, res) => {
  const users = await prisma.user.findMany({ where: { deletedAt: null }, orderBy: { username: 'asc' }, select: listSelect });
  res.json({ items: users.map((u) => ({ ...u, permissions: toPermissionMap(u.permissions) })) });
});

const permissionSet = z.object({
  view: z.boolean().default(false),
  add: z.boolean().default(false),
  edit: z.boolean().default(false),
  delete: z.boolean().default(false),
});
const permissionsBody = z.object({
  permissions: z.record(z.string(), permissionSet).refine((m) => Object.keys(m).every((k) => PAGE_KEYS.has(k)), 'Unknown page'),
});

usersRouter.put('/:id/permissions', async (req, res) => {
  const id = parseId(req.params.id);
  await findUser(id);
  const { permissions } = permissionsBody.parse(req.body);

  // Only actions the page offers are stored; any other action implies view; no view means no row.
  const rows = PAGES.flatMap((page) => {
    const p = permissions[page.key];
    if (!p) return [];
    const add = page.actions.includes('add') && p.add;
    const edit = page.actions.includes('edit') && p.edit;
    const del = page.actions.includes('delete') && p.delete;
    const view = p.view || add || edit || del;
    return view ? [{ userId: id, page: page.key, canView: true, canAdd: add, canEdit: edit, canDelete: del }] : [];
  });

  await prisma.$transaction([
    prisma.userPagePermission.deleteMany({ where: { userId: id } }),
    prisma.userPagePermission.createMany({ data: rows }),
  ]);
  const user = await prisma.user.findUniqueOrThrow({ where: { id }, select: listSelect });
  res.json({ data: { ...user, permissions: toPermissionMap(user.permissions) } });
});

const patchBody = z.object({
  role: z.enum(['ADMIN', 'USER']).optional(),
  isActive: z.boolean().optional(),
  email: email.optional(),
});

usersRouter.patch('/:id', async (req, res) => {
  const id = parseId(req.params.id);
  const body = patchBody.parse(req.body);
  if (id === req.user!.id && (body.role !== undefined || body.isActive !== undefined)) {
    throw new HttpError(409, 'You cannot change your own role or status', 'CONFLICT');
  }
  await findUser(id);
  if (body.email && (await prisma.user.findFirst({ where: { email: body.email, NOT: { id } }, select: { id: true } }))) {
    throw new HttpError(409, 'Another account already uses that email', 'DUPLICATE', { email: 'Another account already uses that email' });
  }

  const user = await prisma.user.update({
    where: { id },
    // A disabled user is signed out everywhere at once.
    data: { ...body, ...(body.isActive === false ? { lastSignoutAt: new Date() } : {}) },
    select: listSelect,
  });
  res.json({ data: { ...user, permissions: toPermissionMap(user.permissions) } });
});
