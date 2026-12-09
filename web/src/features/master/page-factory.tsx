/**
 * Page factory for Master setup.
 *
 *   const FactoriesPage = createMasterPage(factoriesConfig);
 *
 * One MasterConfig (see ./types.ts and ./configs) describes a master: its columns, form fields,
 * filters and messages. The factory turns it into a complete page:
 *
 *   header + Add · master tabs · filters · search · banner · sortable table · pagination
 *   add/edit modal · delete dialog with in-use checks · toasts with Undo
 *
 * List state lives in the URL (?q= &page= &size= &sort= &dir= + filters), so Back, refresh and shared links
 * keep the same view. Paging, search and sorting run on the server (/api/master/<resource>).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQueries, useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ArrowUpDown, Pencil, Plus, RotateCw, Search, Trash2 } from 'lucide-react';
import clsx from 'clsx';
import { EmptyState, PageHeader, Skeleton, Spinner } from '@/components/ui';
import { PAGE_SIZES, Pagination } from '@/components/Pagination';
import { errorMessage } from '@/lib/api';
import { plural } from '@/lib/format';
import { MasterTabs } from './MasterTabs';
import { MasterFormModal } from './MasterForm';
import { DeleteDialog } from './DeleteDialog';
import { InlineCell } from './InlineCell';
import { useCan } from '@/features/auth/auth-api';
import { masterApi, masterKeys } from './master-api';
import { masterPath } from './nav';
import type { FilterDef, MasterConfig, MasterRow, Option } from './types';

const DEFAULT_PAGE_SIZE = 25;

const positiveInt = (raw: string | null, fallback: number) => {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : fallback;
};

type Patch = Record<string, string | number | null | undefined>;

/** Reads and writes the list state in the URL. Any change other than the page itself returns to page 1. */
function useListState(filterDefs: FilterDef[]) {
  const [params, setParams] = useSearchParams();
  const size = positiveInt(params.get('size'), DEFAULT_PAGE_SIZE);
  const state = {
    q: params.get('q') ?? '',
    page: positiveInt(params.get('page'), 1),
    pageSize: (PAGE_SIZES as readonly number[]).includes(size) ? size : DEFAULT_PAGE_SIZE,
    sort: params.get('sort') ?? '',
    dir: params.get('dir') === 'desc' ? ('desc' as const) : ('asc' as const),
    filters: Object.fromEntries(filterDefs.map((f) => [f.param, params.get(f.param) ?? ''])) as Record<string, string>,
  };

  const patch = useCallback(
    (changes: Patch) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(changes)) {
            if (v == null || v === '') next.delete(k);
            else next.set(k, String(v));
          }
          if (!('page' in changes)) next.delete('page');
          if (next.get('page') === '1') next.delete('page');
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );

  return { ...state, patch };
}

export function createMasterPage<T extends MasterRow>(cfg: MasterConfig<T>): ComponentType {
  const filterDefs = cfg.filters ?? [];

  function MasterPage() {
    const list = useListState(filterDefs);
    const { q, page, pageSize, sort, dir, filters, patch } = list;

    /* ----- filters (options for each filter's select) ----- */
    const filterOptions = useQueries({
      queries: filterDefs.map((f) => ({
        queryKey: masterKeys.options(f.optionsFrom),
        queryFn: () => masterApi.options(f.optionsFrom),
        staleTime: 30_000,
      })),
    });
    const optionsOf = (i: number): Option[] | undefined => filterOptions[i]?.data;

    // A required filter (operations → style) always has a value: pick the first option, or replace a deleted one.
    useEffect(() => {
      filterDefs.forEach((f, i) => {
        const opts = optionsOf(i);
        if (!f.required || !opts?.length) return;
        if (!opts.some((o) => String(o.value) === filters[f.param])) patch({ [f.param]: opts[0]!.value });
      });
    });
    const missingRequired = filterDefs.some((f) => f.required && !filters[f.param]);
    const emptyRequired = filterDefs.find((f, i) => f.required && optionsOf(i)?.length === 0);

    /* ----- search box, debounced into ?q= ----- */
    const [search, setSearch] = useState(q);
    const pushed = useRef(q);
    useEffect(() => {
      if (q !== pushed.current) {
        pushed.current = q;
        setSearch(q); // URL changed from outside (Back button, link)
      }
    }, [q]);
    useEffect(() => {
      const next = search.trim();
      if (next === q) return;
      const t = setTimeout(() => {
        pushed.current = next;
        patch({ q: next });
      }, 250);
      return () => clearTimeout(t);
    }, [search, q, patch]);

    /* ----- the page of rows ----- */
    const params = { q, page, pageSize, sort: sort || undefined, dir: sort ? dir : undefined, ...filters };
    const rows = useQuery({
      queryKey: masterKeys.list(cfg.resource, params),
      queryFn: () => masterApi.list<T>(cfg.resource, params),
      placeholderData: keepPreviousData,
      enabled: !missingRequired,
    });
    const meta = rows.data?.meta;

    // After deletes or a smaller page size the current page can fall off the end.
    useEffect(() => {
      if (meta && page > meta.pageCount) patch({ page: meta.pageCount });
    }, [meta, page, patch]);

    const toggleSort = (key: string) =>
      patch(sort === key ? { sort: key, dir: dir === 'asc' ? 'desc' : 'asc' } : { sort: key, dir: null });

    /* ----- dialogs ----- */
    const [editing, setEditing] = useState<{ row: T | null } | null>(null);
    const [deleting, setDeleting] = useState<T | null>(null);

    const can = useCan();
    const mayAdd = can(cfg.resource, 'add');
    const mayEdit = can(cfg.resource, 'edit');
    const mayDelete = can(cfg.resource, 'delete');
    const canAdd = !missingRequired && !emptyRequired;
    const addButton = mayAdd && (
      <button className="btn-primary" onClick={() => setEditing({ row: null })} disabled={!canAdd}>
        <Plus className="h-4 w-4" /> {cfg.addLabel}
      </button>
    );

    const colSpan = cfg.columns.length + (mayEdit || mayDelete ? 1 : 0);
    const data = rows.data?.data ?? [];
    const firstLoad = rows.isLoading || (missingRequired && !emptyRequired);
    const Banner = cfg.Banner;

    const countText = useMemo(() => {
      if (!meta) return '';
      return q ? `${meta.total} matching “${q}”` : plural(meta.total, cfg.single, `${cfg.single}s`);
    }, [meta, q]);

    return (
      <>
        <PageHeader
          eyebrow="Master setup"
          title={cfg.title}
          description={cfg.description}
          actions={
            <>
              {cfg.headerActions?.(filters)}
              {addButton}
            </>
          }
        />
        <MasterTabs active={cfg.resource} />

        {/* Filters + search */}
        <div className="mb-4 flex flex-wrap items-end gap-3">
          {filterDefs.map((f, i) => (
            <div key={f.param} className="w-full sm:w-64">
              <label className="label" htmlFor={`filter-${f.param}`}>{f.label}</label>
              <select
                id={`filter-${f.param}`}
                className="input"
                value={filters[f.param]}
                onChange={(e) => patch({ [f.param]: e.target.value })}
                disabled={!optionsOf(i)?.length}
              >
                {!f.required && <option value="">{f.allLabel ?? 'All'}</option>}
                {f.required && !optionsOf(i)?.length && <option value="">{optionsOf(i) ? 'None yet' : 'Loading…'}</option>}
                {optionsOf(i)?.map((o) => (
                  <option key={o.value} value={String(o.value)}>
                    {o.label}{o.inactive ? ' (inactive)' : ''}
                  </option>
                ))}
              </select>
            </div>
          ))}
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
            <input
              className="input pl-9"
              type="search"
              placeholder={cfg.searchPlaceholder ?? `Search ${cfg.title.toLowerCase()}`}
              aria-label={`Search ${cfg.title.toLowerCase()}`}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              autoComplete="off"
            />
          </div>
          <span className="flex items-center gap-2 pb-2 text-sm text-slate-500">
            {countText}
            {rows.isFetching && !firstLoad && <Spinner className="h-3.5 w-3.5" />}
          </span>
        </div>

        {Banner && !emptyRequired && !missingRequired && <Banner summary={rows.data?.summary} filters={filters} />}

        <section className="card overflow-hidden">
          <div className="overflow-x-auto scroll-thin">
            <table className="w-full min-w-[760px]">
              <thead className="bg-slate-50">
                <tr>
                  {cfg.columns.map((c) => (
                    <th
                      key={c.header}
                      className={clsx('th', c.className)}
                      aria-sort={c.sortKey && sort === c.sortKey ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}
                    >
                      {c.sortKey ? (
                        <button className="group inline-flex items-center gap-1 uppercase transition-colors hover:text-slate-800" onClick={() => toggleSort(c.sortKey!)}>
                          {c.header}
                          {sort === c.sortKey ? (dir === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />) : <ArrowUpDown className="h-3 w-3 opacity-40 transition-opacity group-hover:opacity-100" />}
                        </button>
                      ) : (
                        c.header
                      )}
                    </th>
                  ))}
                  {(mayEdit || mayDelete) && <th className="th text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className={clsx('stagger transition-opacity duration-200', rows.isPlaceholderData && 'opacity-60')}>
                {emptyRequired ? (
                  <tr>
                    <td colSpan={colSpan}>
                      <EmptyState
                        title={`No ${emptyRequired.label.toLowerCase()} yet`}
                        body={emptyRequired.emptyHint ?? `Add a ${emptyRequired.label.toLowerCase()} first.`}
                        action={<Link className="btn-primary" to={masterPath(emptyRequired.optionsFrom)}>Go to {emptyRequired.label.toLowerCase()}s</Link>}
                      />
                    </td>
                  </tr>
                ) : firstLoad ? (
                  Array.from({ length: 6 }, (_, i) => (
                    <tr key={i} className="border-t border-slate-100" aria-hidden>
                      {Array.from({ length: colSpan }, (_, j) => (
                        <td key={j} className="td">
                          <Skeleton className={clsx('h-3.5', j === 0 ? 'w-12' : j % 3 === 1 ? 'w-40' : 'w-20')} />
                        </td>
                      ))}
                    </tr>
                  ))
                ) : rows.isError && !rows.data ? (
                  <tr>
                    <td colSpan={colSpan} className="p-8 text-center">
                      <p className="text-sm text-rose-700">{errorMessage(rows.error)}</p>
                      <button className="btn-secondary btn-sm mt-3" onClick={() => rows.refetch()}>
                        <RotateCw className="h-3.5 w-3.5" /> Try again
                      </button>
                    </td>
                  </tr>
                ) : data.length === 0 ? (
                  <tr>
                    <td colSpan={colSpan}>
                      {q ? (
                        <p className="p-6 text-center text-sm text-slate-500">No {cfg.title.toLowerCase()} match “{q}”.</p>
                      ) : (
                        <EmptyState
                          title={`No ${cfg.title.toLowerCase()} yet`}
                          body={mayAdd ? `Add the first ${cfg.single} to start.` : 'Nothing has been added yet.'}
                          action={addButton || undefined}
                        />
                      )}
                    </td>
                  </tr>
                ) : (
                  data.map((row) => (
                    <tr key={row.id} className="border-t border-slate-100 hover:bg-brand-50/40">
                      {cfg.columns.map((c) => (
                        <td key={c.header} className={clsx('td', c.className)}>
                          {c.inline && mayEdit ? <InlineCell cfg={cfg} row={row} edit={c.inline}>{c.cell(row)}</InlineCell> : c.cell(row)}
                        </td>
                      ))}
                      {(mayEdit || mayDelete) && (
                        <td className="td whitespace-nowrap text-right">
                          {mayEdit && (
                            <button className="btn-ghost btn-sm" onClick={() => setEditing({ row })} aria-label={`Edit ${cfg.label(row)}`}>
                              <Pencil className="h-3.5 w-3.5" /> Edit
                            </button>
                          )}
                          {mayDelete && (
                            <button className="btn-ghost btn-sm text-rose-600 hover:bg-rose-50" onClick={() => setDeleting(row)} aria-label={`Delete ${cfg.label(row)}`}>
                              <Trash2 className="h-3.5 w-3.5" /> Delete
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {meta && meta.total > 0 && (
            <Pagination
              page={meta.page}
              pageSize={meta.pageSize}
              total={meta.total}
              pageCount={meta.pageCount}
              onPage={(p) => patch({ page: p })}
              onPageSize={(s) => patch({ size: s === DEFAULT_PAGE_SIZE ? null : s })}
            />
          )}
        </section>

        <p className="mt-3 text-xs text-slate-500">
          Codes cannot be changed after they are created, because other records refer to them. A record that is still in
          use cannot be deleted; the app tells you what uses it. To stop using a record but keep its history, untick
          <b> Active</b> instead.
        </p>

        {editing && <MasterFormModal cfg={cfg} row={editing.row} filters={filters} onClose={() => setEditing(null)} />}
        {deleting && <DeleteDialog cfg={cfg} row={deleting} onClose={() => setDeleting(null)} />}
      </>
    );
  }

  MasterPage.displayName = `MasterPage(${cfg.resource})`;
  return MasterPage;
}
