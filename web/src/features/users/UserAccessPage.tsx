/**
 * User access (ADMIN only): choose a user, then tick what they may do on each page.
 *
 *   left   users with role, status and how many pages they can open
 *   right  role + active switch, and the page × action grid (View · Add · Edit · Delete)
 *
 * Ticking Add, Edit or Delete also ticks View; unticking View clears the row. Admins can do everything,
 * so their grid is not shown. Changes are kept as a draft until Save.
 */
import { Fragment, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, Copy, RotateCcw, Search, ShieldCheck } from 'lucide-react';
import clsx from 'clsx';
import { Badge, EmptyState, PageHeader, Spinner } from '@/components/ui';
import { useToast } from '@/components/toast';
import { ApiError, errorMessage } from '@/lib/api';
import { plural } from '@/lib/format';
import { useMe, type Action, type PermissionSet } from '@/features/auth/auth-api';
import { usePageDefs, useSavePermissions, useUpdateUser, useUsers, type ManagedUser, type PageDef } from './users-api';

type Grants = Record<string, PermissionSet>;

const ACTIONS: { key: Action; label: string }[] = [
  { key: 'view', label: 'View' },
  { key: 'add', label: 'Add' },
  { key: 'edit', label: 'Edit' },
  { key: 'delete', label: 'Delete' },
];

const NONE: PermissionSet = { view: false, add: false, edit: false, delete: false };

/** Keeps only granted pages, with View implied by any other action. */
function normalize(grants: Grants, pages: PageDef[]): Grants {
  const out: Grants = {};
  for (const p of pages) {
    const g = grants[p.key];
    if (!g) continue;
    const set = { ...NONE };
    for (const a of p.actions) set[a] = g[a];
    if (set.add || set.edit || set.delete) set.view = true;
    if (set.view) out[p.key] = set;
  }
  return out;
}

const sameGrants = (a: Grants, b: Grants) => JSON.stringify(a) === JSON.stringify(b);

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : 'Never signed in');

export function UserAccessPage() {
  const users = useUsers();
  const pages = usePageDefs();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');

  useEffect(() => {
    document.title = 'User access · LineIQ';
  }, []);

  const list = users.data ?? [];
  const selectedId = Number(params.get('user')) || list.find((u) => u.role === 'USER')?.id || list[0]?.id || null;
  const selected = list.find((u) => u.id === selectedId) ?? null;
  const needle = search.trim().toLowerCase();
  const shown = needle ? list.filter((u) => u.username.includes(needle) || u.email?.includes(needle) || u.factory?.name.toLowerCase().includes(needle)) : list;

  return (
    <>
      <PageHeader
        eyebrow="Admin"
        title="User access"
        description="Choose what each user can open and change, page by page. Administrators can do everything."
      />

      {users.isPending || pages.isPending ? (
        <div className="card grid place-items-center p-10"><Spinner /></div>
      ) : users.error || pages.error ? (
        <div className="card p-5"><p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{errorMessage(users.error ?? pages.error)}</p></div>
      ) : (
        <div className="grid gap-6 xl:grid-cols-[320px_1fr]">
          <section className="card self-start overflow-hidden">
            <div className="border-b border-slate-100 p-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
                <input
                  className="input pl-9"
                  type="search"
                  placeholder="Search users"
                  aria-label="Search users"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
            </div>
            {shown.length === 0 ? (
              <p className="p-5 text-center text-sm text-slate-500">No users match “{search}”.</p>
            ) : (
              <ul className="max-h-[70vh] divide-y divide-slate-100 overflow-y-auto scroll-thin">
                {shown.map((u) => {
                  const count = Object.keys(u.permissions).length;
                  return (
                    <li key={u.id}>
                      <button
                        onClick={() => setParams({ user: String(u.id) }, { replace: true })}
                        className={clsx('flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-slate-50', u.id === selectedId && 'bg-brand-50/60')}
                      >
                        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-slate-100 text-xs font-semibold uppercase text-slate-600">
                          {u.username.slice(0, 2)}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className={clsx('truncate text-sm font-medium', u.isActive ? 'text-slate-800' : 'text-slate-400 line-through')}>{u.username}</div>
                          <div className="truncate text-xs text-slate-500">{u.email ?? <span className="text-amber-700">No email yet</span>}</div>
                          <div className="truncate text-xs text-slate-500">
                            {u.role === 'ADMIN' ? 'All pages' : count ? plural(count, 'page') : 'No access'}
                            {u.factory ? ` · ${u.factory.name}` : ''}
                          </div>
                        </div>
                        {u.role === 'ADMIN' ? <Badge tone="violet">Admin</Badge> : !u.isActive ? <Badge>Disabled</Badge> : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {selected ? (
            <UserEditor key={selected.id} user={selected} users={list} pages={pages.data} />
          ) : (
            <div className="card"><EmptyState title="No users yet" body="Users appear here once they register." /></div>
          )}
        </div>
      )}
    </>
  );
}

function UserEditor({ user, users, pages }: { user: ManagedUser; users: ManagedUser[]; pages: PageDef[] }) {
  const toast = useToast();
  const me = useMe().data;
  const isSelf = me?.id === user.id;
  const savePerms = useSavePermissions(user.id);
  const update = useUpdateUser(user.id);

  const saved = useMemo(() => normalize(user.permissions, pages), [user.permissions, pages]);
  const [draft, setDraft] = useState<Grants>(saved);
  useEffect(() => setDraft(saved), [saved]);
  const dirty = !sameGrants(normalize(draft, pages), saved);

  const groups = useMemo(() => {
    const m = new Map<string, PageDef[]>();
    for (const p of pages) m.set(p.group, [...(m.get(p.group) ?? []), p]);
    return [...m];
  }, [pages]);

  const get = (page: string, a: Action) => draft[page]?.[a] ?? false;

  /** Sets one action, keeping View in step: other actions need it, and removing it removes them. */
  const setOne = (next: Grants, page: PageDef, a: Action, on: boolean) => {
    if (!page.actions.includes(a)) return;
    const cur = { ...NONE, ...next[page.key] };
    if (a === 'view' && !on) next[page.key] = { ...NONE };
    else next[page.key] = { ...cur, [a]: on, ...(on ? { view: true } : {}) };
  };
  const change = (fn: (next: Grants) => void) =>
    setDraft((d) => {
      const next = { ...d };
      fn(next);
      return next;
    });

  const toggle = (page: PageDef, a: Action) => change((n) => setOne(n, page, a, !get(page.key, a)));
  const rowAll = (page: PageDef) => page.actions.every((a) => get(page.key, a));
  const toggleRow = (page: PageDef) => {
    const on = !rowAll(page);
    change((n) => page.actions.forEach((a) => setOne(n, page, a, on)));
  };
  const applicable = (a: Action) => pages.filter((p) => p.actions.includes(a));
  const colAll = (a: Action) => applicable(a).every((p) => get(p.key, a));
  const toggleCol = (a: Action) => {
    const on = !colAll(a);
    change((n) => applicable(a).forEach((p) => setOne(n, p, a, on)));
  };
  const groupAll = (list: PageDef[]) => list.every(rowAll);
  const toggleGroup = (list: PageDef[]) => {
    const on = !groupAll(list);
    change((n) => list.forEach((p) => p.actions.forEach((a) => setOne(n, p, a, on))));
  };

  const preset = (kind: 'full' | 'view' | 'none') =>
    setDraft(
      Object.fromEntries(
        kind === 'none'
          ? []
          : pages.map((p) => [p.key, { ...NONE, view: true, ...(kind === 'full' ? Object.fromEntries(p.actions.map((a) => [a, true])) : {}) }]),
      ),
    );

  const copyFrom = users.filter((u) => u.id !== user.id && u.role === 'USER' && Object.keys(u.permissions).length);

  const save = () =>
    savePerms.mutate(normalize(draft, pages), {
      onSuccess: () => toast(`Access saved for ${user.username}`),
      onError: (e) => toast(errorMessage(e), { tone: 'error' }),
    });

  const patch = (body: { role?: ManagedUser['role']; isActive?: boolean }, message: string) =>
    update.mutate(body, {
      onSuccess: () => toast(message),
      onError: (e) => toast(errorMessage(e), { tone: 'error' }),
    });

  const isAdmin = user.role === 'ADMIN';

  return (
    <section className="card self-start">
      {/* who */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 p-5">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
            {user.username}
            {isSelf && <Badge tone="brand">You</Badge>}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            {user.factory ? `${user.factory.name} · ` : ''}Last sign-in: {when(user.lastLoginAt)}
          </p>
          <EmailEditor user={user} />
        </div>
        <div className="flex flex-wrap items-end gap-4">
          <div>
            <label className="label" htmlFor="user-role">Role</label>
            <select
              id="user-role"
              className="input w-36"
              value={user.role}
              disabled={isSelf || update.isPending}
              title={isSelf ? 'You cannot change your own role' : undefined}
              onChange={(e) => {
                const role = e.target.value as ManagedUser['role'];
                patch({ role }, role === 'ADMIN' ? `${user.username} is now an administrator` : `${user.username} is now a user`);
              }}
            >
              <option value="USER">User</option>
              <option value="ADMIN">Administrator</option>
            </select>
          </div>
          <label className={clsx('flex items-center gap-2 pb-2 text-sm', isSelf ? 'text-slate-400' : 'text-slate-700')} title={isSelf ? 'You cannot disable your own account' : undefined}>
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-slate-300 text-brand-600"
              checked={user.isActive}
              disabled={isSelf || update.isPending}
              onChange={(e) =>
                patch({ isActive: e.target.checked }, e.target.checked ? `${user.username} can sign in again` : `${user.username} is disabled and signed out`)
              }
            />
            Active
          </label>
        </div>
      </div>

      {isAdmin ? (
        <div className="p-5">
          <div className="flex items-start gap-3 rounded-lg bg-lavender-50 p-4 text-sm text-violet-800">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <p>
              Administrators can open every page and add, edit and delete everywhere, including this screen. To limit what{' '}
              {user.username} can do, change the role to <b>User</b> first.
            </p>
          </div>
        </div>
      ) : (
        <>
          {!user.isActive && (
            <p className="mx-5 mt-5 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
              This account is disabled, so it cannot sign in. The access below applies once it is active again.
            </p>
          )}

          {/* presets */}
          <div className="flex flex-wrap items-center gap-2 px-5 pt-5">
            <span className="mr-1 text-xs font-medium text-slate-500">Quick set:</span>
            <button className="btn-secondary btn-sm" onClick={() => preset('full')}>Full access</button>
            <button className="btn-secondary btn-sm" onClick={() => preset('view')}>View only</button>
            <button className="btn-secondary btn-sm" onClick={() => preset('none')}>No access</button>
            {copyFrom.length > 0 && (
              <label className="ml-auto flex items-center gap-2 text-xs text-slate-500">
                <Copy className="h-3.5 w-3.5" aria-hidden />
                <select
                  className="input h-8 w-48 py-1 text-xs"
                  value=""
                  aria-label="Copy access from another user"
                  onChange={(e) => {
                    const from = users.find((u) => u.id === Number(e.target.value));
                    if (from) setDraft(normalize(from.permissions, pages));
                  }}
                >
                  <option value="">Copy from user…</option>
                  {copyFrom.map((u) => (
                    <option key={u.id} value={u.id}>{u.username}</option>
                  ))}
                </select>
              </label>
            )}
          </div>

          {/* grid */}
          <div className="overflow-x-auto p-5 scroll-thin">
            <table className="w-full min-w-[560px] overflow-hidden rounded-lg border border-slate-200">
              <thead className="bg-slate-50">
                <tr>
                  <th className="th">Page</th>
                  {ACTIONS.map(({ key, label }) => (
                    <th key={key} className="th w-24 text-center">
                      <label className="inline-flex cursor-pointer flex-col items-center gap-1">
                        {label}
                        <input
                          type="checkbox"
                          className="h-3.5 w-3.5 rounded border-slate-300 text-brand-600"
                          checked={colAll(key)}
                          onChange={() => toggleCol(key)}
                          aria-label={`${label} on every page`}
                        />
                      </label>
                    </th>
                  ))}
                  <th className="th w-16 text-center">All</th>
                </tr>
              </thead>
              <tbody>
                {groups.map(([group, list]) => (
                  <Fragment key={group}>
                    <tr className="border-t border-slate-200 bg-slate-50/60">
                      <td className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500" colSpan={ACTIONS.length + 1}>
                        {group}
                      </td>
                      <td className="text-center">
                        <input
                          type="checkbox"
                          className="h-3.5 w-3.5 rounded border-slate-300 text-brand-600"
                          checked={groupAll(list)}
                          onChange={() => toggleGroup(list)}
                          aria-label={`Everything in ${group}`}
                        />
                      </td>
                    </tr>
                    {list.map((p) => (
                      <tr key={p.key} className={clsx('border-t border-slate-100', get(p.key, 'view') ? 'bg-surface' : 'bg-surface text-slate-400')}>
                        <td className="td font-medium">{p.label}</td>
                        {ACTIONS.map(({ key, label }) => (
                          <td key={key} className="td text-center">
                            {p.actions.includes(key) ? (
                              <input
                                type="checkbox"
                                className={clsx('h-4 w-4 rounded border-slate-300', key === 'delete' ? 'text-rose-600' : 'text-brand-600')}
                                checked={get(p.key, key)}
                                onChange={() => toggle(p, key)}
                                aria-label={`${label} ${p.label}`}
                              />
                            ) : (
                              <span className="text-slate-300" title={`${p.label} has no ${label.toLowerCase()} action`}>—</span>
                            )}
                          </td>
                        ))}
                        <td className="td text-center">
                          <input
                            type="checkbox"
                            className="h-4 w-4 rounded border-slate-300 text-brand-600"
                            checked={rowAll(p)}
                            onChange={() => toggleRow(p)}
                            aria-label={`Everything on ${p.label}`}
                          />
                        </td>
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-xs text-slate-500">
              Add, Edit or Delete also gives View. A dash means the page has no such action.
            </p>
          </div>

          {/* save */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3">
            <span className="text-xs text-slate-500">
              {dirty ? 'Unsaved changes' : `${plural(Object.keys(saved).length, 'page')} granted`}
            </span>
            <div className="flex gap-2">
              <button className="btn-ghost btn-sm" disabled={!dirty || savePerms.isPending} onClick={() => setDraft(saved)}>
                <RotateCcw className="h-4 w-4" aria-hidden /> Discard
              </button>
              <button className="btn-primary" disabled={!dirty || savePerms.isPending} onClick={save}>
                {savePerms.isPending ? <Spinner className="border-white/40 border-t-white" /> : <Check className="h-4 w-4" aria-hidden />}
                Save access
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

/** The user's sign-in email. Accounts made before email sign-in have none and sign in with their username until it is set. */
function EmailEditor({ user }: { user: ManagedUser }) {
  const toast = useToast();
  const update = useUpdateUser(user.id);
  const [value, setValue] = useState(user.email ?? '');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setValue(user.email ?? ''), [user.email]);

  const next = value.trim().toLowerCase();
  const changed = next !== (user.email ?? '');

  const save = () => {
    if (!next) return setError('Enter an email');
    setError(null);
    update.mutate(
      { email: next },
      {
        onSuccess: () => toast(`${user.username} now signs in with ${next}`),
        onError: (e) => setError(e instanceof ApiError && e.fields.email ? e.fields.email : errorMessage(e)),
      },
    );
  };

  return (
    <form
      className="mt-3"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      noValidate
    >
      <label className="label" htmlFor="user-email">Sign-in email</label>
      <div className="flex gap-2">
        <input
          id="user-email"
          type="email"
          className={clsx('input h-9 w-72 py-1', error && 'input-error')}
          placeholder="name@company.com"
          maxLength={254}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setError(null);
          }}
          aria-invalid={error ? true : undefined}
        />
        {changed && (
          <button type="submit" className="btn-secondary btn-sm" disabled={update.isPending}>
            {update.isPending ? <Spinner /> : <Check className="h-3.5 w-3.5" aria-hidden />} Save email
          </button>
        )}
      </div>
      {error ? (
        <p className="mt-1 text-xs text-rose-600">{error}</p>
      ) : (
        !user.email && <p className="mt-1 text-xs text-amber-700">No email yet: this user still signs in with their username until one is set.</p>
      )}
    </form>
  );
}
