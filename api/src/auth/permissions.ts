/**
 * Page-wise, action-wise access for USER accounts. ADMIN users can do everything.
 *
 * Each page lists the actions that mean something on it; the admin screen only offers those.
 * A user without a row for a page cannot open it. Enforced here on the API; the web app only hides what is refused.
 */
import type { RequestHandler } from 'express';
import { HttpError } from '../lib/errors.js';

export const ACTIONS = ['view', 'add', 'edit', 'delete'] as const;
export type Action = (typeof ACTIONS)[number];

export interface PageDef {
  key: string;
  label: string;
  group: string;
  actions: Action[];
}

const CRUD: Action[] = ['view', 'add', 'edit', 'delete'];

export const PAGES: PageDef[] = [
  { key: 'factories', label: 'Factories', group: 'Master setup', actions: CRUD },
  { key: 'lines', label: 'Lines', group: 'Master setup', actions: CRUD },
  { key: 'operators', label: 'Operators', group: 'Master setup', actions: CRUD },
  { key: 'styles', label: 'Styles', group: 'Master setup', actions: CRUD },
  { key: 'operations', label: 'Operations', group: 'Master setup', actions: CRUD },
  { key: 'machine-types', label: 'Machines', group: 'Master setup', actions: CRUD },
  { key: 'operation-grades', label: 'Operation grades', group: 'Master setup', actions: CRUD },
  { key: 'skill-operations', label: 'Skill operations', group: 'Master setup', actions: CRUD },
  { key: 'skill-matrix', label: 'Skill matrix', group: 'Master setup', actions: ['view', 'add', 'edit'] },
  { key: 'machine-capacity', label: 'Machine capacity', group: 'Data', actions: ['view', 'edit'] },
  { key: 'sequence', label: 'Operation sequence', group: 'Data', actions: ['view', 'edit'] },
  { key: 'imports', label: 'Excel imports', group: 'Data', actions: CRUD },
  { key: 'line-balancing', label: 'Line balancing', group: 'Plan', actions: CRUD },
  // add = record and submit time studies (mobile app), edit = approve or reject them.
  { key: 'skill-assessment', label: 'Skill assessment', group: 'Plan', actions: ['view', 'add', 'edit'] },
  { key: 'settings', label: 'Factory settings', group: 'Admin', actions: ['view', 'edit'] },
];

export const PAGE_KEYS = new Set(PAGES.map((p) => p.key));

export type PermissionSet = Record<Action, boolean>;
/** page key → what the user may do there. */
export type PermissionMap = Record<string, PermissionSet>;

export interface PermissionRow {
  page: string;
  canView: boolean;
  canAdd: boolean;
  canEdit: boolean;
  canDelete: boolean;
}

/** Rows from the database → map, dropping pages and actions that no longer exist. */
export function toPermissionMap(rows: PermissionRow[]): PermissionMap {
  const out: PermissionMap = {};
  for (const r of rows) {
    const page = PAGES.find((p) => p.key === r.page);
    if (!page || !r.canView) continue;
    const set = { view: true, add: r.canAdd, edit: r.canEdit, delete: r.canDelete };
    for (const a of ACTIONS) if (!page.actions.includes(a)) set[a] = false;
    out[r.page] = set;
  }
  return out;
}

const VERB: Record<Action, string> = { view: 'open', add: 'add to', edit: 'change', delete: 'delete from' };

export function can(user: Express.Request['user'], page: string, action: Action): boolean {
  if (!user) return false;
  if (user.role === 'ADMIN') return true;
  return user.permissions[page]?.[action] === true;
}

function assertCan(req: Express.Request, page: string, action: Action) {
  if (can(req.user, page, action)) return;
  const label = PAGES.find((p) => p.key === page)?.label ?? page;
  throw new HttpError(403, `You do not have access to ${VERB[action]} ${label}. Ask an administrator.`, 'FORBIDDEN');
}

/** After requireAuth: the user must have `action` on `page`. */
export const requirePermission =
  (page: string, action: Action): RequestHandler =>
  (req, _res, next) => {
    assertCan(req, page, action);
    next();
  };

/** Read-only requests need view; any other method needs `writeAction`. */
export const requirePageAccess =
  (page: string, writeAction: Action = 'edit'): RequestHandler =>
  (req, _res, next) => {
    assertCan(req, page, req.method === 'GET' || req.method === 'HEAD' ? 'view' : writeAction);
    next();
  };

/**
 * For a master resource router (see ../master/resource.ts):
 *   GET → view, POST / → add, PUT and PATCH → edit, DELETE and POST /:id/restore → delete.
 * GET /options stays open to every signed-in user: other pages fill their drop-downs from it.
 */
export const requireMasterAccess =
  (page: string): RequestHandler =>
  (req, _res, next) => {
    const path = req.path.replace(/\/+$/, '');
    let action: Action;
    if (req.method === 'GET' || req.method === 'HEAD') {
      if (path === '/options') return next();
      action = 'view';
    } else if (req.method === 'POST') action = /\/restore$/.test(path) ? 'delete' : 'add';
    else if (req.method === 'DELETE') action = 'delete';
    else action = 'edit';
    assertCan(req, page, action);
    next();
  };
